import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createCatalog, type Model } from './catalog.ts'
import { createAccountAuth, initializeDemoOwner, type AuthOptions } from './auth.ts'
import { demoOwner, seedExamples } from './demo-data.ts'
import { manage } from './management.ts'
import { applyPosition, describePersonnel, getPersonnel, linkPersonnel, organization, organizationOptions, personnelAccess,
  profilePhotoPath, savePersonnel, selectedAccount, setPersonnelDuty, writeOrganization } from './personnel.ts'
import { changesRestrictedField, permissionCheck, permissionResources, positionPermissionCheck, positionResources, recordPermission } from './permissions.ts'
import { analytics, reportFile } from './reports.ts'
import { albumRemovals, changeAlbum, prepareAlbumUploads } from './project-album.ts'
import type { Database } from './database.ts'
import type { Collection, DatabaseTransaction } from './database-types.ts'
import { companyLogoUrl, isResourceFileId, rasterMime, removeUnattachedImage, resourceImage, resourceImageMime, resourceImages, type ResourceImage, type ResourceImages } from './resource-images.ts'
import { fileLimitLabel, managedProjectImageId, maxAlbumUploads, maxFileBase64Length, maxFileBytes, maxRecordCodeLength, partnerOrganizationFields, profileAvatarPath, referencedProjectImages, type CatalogField, type RecordData, type Role } from './ui/contracts.ts'
import { PersonnelValidationError } from './ui/personnel-contracts.ts'

const assets: Record<string, [file: string, mime: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['../../dist/ui/app.js', 'text/javascript; charset=utf-8'],
  '/file-picker.css': ['../../dist/ui/file-picker.css', 'text/css; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/dm-sans-latin.woff2': ['../../dist/ui/dm-sans-latin.woff2', 'font/woff2'],
  '/noto-sans-thai.woff2': ['../../dist/ui/noto-sans-thai.woff2', 'font/woff2'],
}
const dbNames = (name: string) => name[0].toLowerCase() + name.slice(1)
const isObject = (value: unknown): value is RecordData => value !== null && typeof value === 'object' && !Array.isArray(value)
const defaultBodyLimit = 3_050_000
const fileBodyLimit = maxFileBase64Length + 256 * 1024
const imageModels = new Set(['CompanyProfile', 'ProjectImage', 'AiExpressPrompt'])
const imageFilename = /\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i
type BinaryInput = { bytes: Uint8Array; filename: string; mimeType: string }

class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

function convert(field: CatalogField, value: unknown) {
  const invalid = (cause: string): never => { throw new HttpError(422, field.label + ' ' + cause) }
  if (value === null) {
    if (field.nullable) return null
    invalid('ต้องมีค่า')
  }
  if (field.choices && (typeof value !== 'string' || !field.choices.includes(value))) invalid('เลือกค่าจากรายการ')
  if (field.type === 'Boolean') {
    if (typeof value !== 'boolean') invalid('ต้องเป็นค่าจริงหรือเท็จ')
    return value
  }
  if (field.type === 'Int') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < -2147483648 || value > 2147483647) return invalid('ต้องเป็นจำนวนเต็มในช่วง Int32')
    if (field.name === 'rank' && (value < 1 || value > 3)) invalid('ต้องอยู่ระหว่าง 1 ถึง 3')
    return value
  }
  if (field.type === 'Json') return value
  if (field.type === 'Bytes') {
    const file = isObject(value) ? value : undefined
    const base64 = file ? file.data : value
    if (typeof base64 !== 'string' || base64.length > maxFileBase64Length || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
      return invalid('ต้องเป็น Base64 ขนาดไม่เกิน ' + fileLimitLabel)
    }
    const bytes = Buffer.from(base64, 'base64')
    if (bytes.byteLength > maxFileBytes) invalid('ขนาดไฟล์เกิน ' + fileLimitLabel)
    return {
      bytes,
      filename: typeof file?.filename === 'string' ? file.filename.slice(0, 240) : '',
      mimeType: typeof file?.mimeType === 'string' ? file.mimeType.slice(0, 120).trim().toLowerCase() : '',
    } satisfies BinaryInput
  }
  if (typeof value !== 'string') return invalid('ต้องเป็นข้อความ')
  const text = value.trim()
  if (field.maxLength !== undefined && text.length > field.maxLength) {
    invalid('ยาวเกิน ' + field.maxLength + ' ตัวอักษร')
  }
  if (field.name === 'recordCode') {
    if (text.length > maxRecordCodeLength) invalid('ยาวเกิน ' + maxRecordCodeLength + ' ตัวอักษร')
    if (/[\u0000-\u001f\u007f]/.test(text)) invalid('ต้องเป็นข้อความบรรทัดเดียว')
    return text || null
  }
  if ((field.required || field.id) && field.name !== 'reviewNote' && !text) invalid('ต้องกรอก')
  if (field.type === 'DateTime') {
    const date = new Date(text)
    if (!/^\d{4}-\d{2}-\d{2}T/.test(text) || !Number.isFinite(date.getTime())) invalid('ต้องเป็นวันที่และเวลารูปแบบ ISO')
    return date
  }
  if (field.objectId && !/^[a-f0-9]{24}$/i.test(text)) invalid('ต้องเป็น ObjectId 24 หลัก')
  if (field.email && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) invalid('รูปแบบอีเมลไม่ถูกต้อง')
  if (field.url && text) {
    if (field.name === 'coverUrl' && managedProjectImageId(text)) return text
    try { if (!['http:', 'https:'].includes(new URL(text).protocol)) invalid('ต้องเป็น URL แบบ http หรือ https') }
    catch { invalid('ต้องเป็น URL แบบ http หรือ https') }
  }
  if (field.name === 'slug' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text)) invalid('ใช้ตัวอักษรอังกฤษตัวเล็ก ตัวเลข และขีดกลาง')
  if (field.id && (text.length > 120 || /[/\\\u0000-\u001f]/.test(text) || text === '.' || text === '..')) invalid('รูปแบบรหัสไม่ถูกต้อง')
  if (text.length > 100000) invalid('ยาวเกิน 100,000 ตัวอักษร')
  return field.email || field.objectId ? text.toLowerCase() : text
}

function readData(model: Model, body: unknown, create: boolean) {
  if (!isObject(body)) throw new HttpError(422, 'ข้อมูลต้องเป็นออบเจ็กต์ JSON')
  const data: RecordData = {}
  for (const [name, value] of Object.entries(body)) {
    const field = model.fields.find(field => field.name === name)
    if (!field || (field.id && (!create || field.generated))) throw new HttpError(422, 'ช่องนี้แก้ไขไม่ได้ ' + name)
    const converted = convert(field, value)
    data[name] = model.name === 'Partner' && Object.hasOwn(partnerOrganizationFields, name) && converted === '' ? null : converted
  }
  if (create) for (const field of model.fields) {
    if (field.required && !field.generated && !Object.hasOwn(data, field.name)) throw new HttpError(422, 'กรุณากรอก ' + field.label)
  }
  return data
}

function verifyPartnerDetails(model: Model, data: RecordData, current?: RecordData) {
  if (model.name !== 'Partner') return
  const kind = Object.hasOwn(data, 'kind') ? data.kind : current?.kind
  if (kind !== 'organization' && Object.keys(partnerOrganizationFields).some(field => data[field] != null)) {
    throw new HttpError(422, 'เลือกประเภทนิติบุคคลก่อนกรอกข้อมูลนิติบุคคล')
  }
}

function responseRow(model: Model, row: RecordData) {
  const data = { ...row }
  const uploaded = resourceImage(data.resourceImage)
  delete data.resourceImage
  if (model.name === 'Person') {
    const details = isObject(row.personnelDetails) && isObject(row.personnelDetails.details) ? row.personnelDetails.details : null
    if (details) data.personnelSummary = {
      department: typeof details.department === 'string' ? details.department : '',
      position: typeof details.position === 'string' ? details.position : '',
    }
    if (row.profilePhotoUpdatedAt) data.profileAvatarUrl = profilePhotoPath(String(row.id))
    delete data.profilePhotoUpdatedAt
    delete data.personnelDetails
  }
  if (model.name === 'AdminSession') {
    delete data.tokenHash
    data.id = String(row.tokenHash).slice('fixture:'.length)
  }
  for (const field of model.fields) {
    if (field.type !== 'Bytes') continue
    const value = data[field.name]
    if (uploaded) data[field.name] = { byteLength: uploaded.size, filename: uploaded.filename, imagePreview: true }
    else if (value instanceof Uint8Array) {
      data[field.name] = { byteLength: value.byteLength, ...(rasterMime(value) && { imagePreview: true }) }
    }
  }
  return data
}

async function bodyOf(req: IncomingMessage, limit = defaultBodyLimit): Promise<RecordData | null> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new HttpError(415, 'ส่งข้อมูลเป็น JSON')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) {
      req.resume()
      throw new HttpError(413, 'คำขอใหญ่เกินขนาดที่รับได้')
    }
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new HttpError(400, 'อ่าน JSON ไม่ได้') }
}

const sessionFixtureWhere = { tokenHash: { startsWith: 'fixture:' } }
const selectFor = (model: Model) => ({
  ...model.safeSelect,
  ...(model.name === 'AdminSession' && { tokenHash: true }),
  ...(model.name === 'Person' && { personnelDetails: true }),
})
const idKey = (model: Model) => model.name === 'AdminSession' ? 'tokenHash' : model.identifier
const idValue = (model: Model, id: string) => model.name === 'AdminSession' ? 'fixture:' + id : model.objectId ? id.toLowerCase() : id
const idWhere = (model: Model, id: string) => ({ [idKey(model)]: idValue(model, id) })
const parentFields: Record<string, string> = { ProjectContributor: 'projectId', InternshipCohortMember: 'cohortId' }

type AppOptions = { port?: number; host?: string; delay?: number; fixtureRoles?: boolean; authOptions?: AuthOptions; resource?: ResourceImages; demo?: boolean }

export async function startApp(database: Database, {
  port = 0, host = '127.0.0.1', delay = 0, fixtureRoles = false, authOptions, resource = resourceImages(process.env), demo = false,
}: AppOptions = {}) {
  const { client, authClient, aiExpressClient, websiteMode, sharedAccounts } = database
  if (fixtureRoles && websiteMode) throw new Error('ต้องใช้บัญชีหลังบ้านกับฐานข้อมูลเว็บไซต์')
  if (demo && (host !== '127.0.0.1' || !database.ephemeral || fixtureRoles)) throw new Error('เดโมใช้ MongoDB ชั่วคราวบนเครื่องนี้เท่านั้น')
  const auth = fixtureRoles ? null : await createAccountAuth(authClient, {
    ...(demo ? { ownerEmail: demoOwner.email } : authOptions), dataSource: websiteMode ? 'website' : 'test', accountSource: sharedAccounts ? 'shared' : 'local',
  }, email => personnelAccess(client, email))
  const catalog = createCatalog(database.models, database.source).filter(model => fixtureRoles || model.group !== 'ผู้ใช้และสิทธิ์')
  const resources = permissionResources(catalog)
  const delegable = positionResources(resources)
  const byName = new Map(catalog.map(model => [model.name, model]))
  const login = new Map<string, { role: Role; expires: number }>()
  let writes: Promise<void> = Promise.resolve()
  const serialize = <T>(action: () => Promise<T>) => {
    const task = writes.then(action)
    writes = task.then(() => {}, () => {})
    return task
  }
  const clientFor = (name: string) => name.startsWith('AiExpress') ? aiExpressClient : client
  const store = (name: string, db: DatabaseTransaction = clientFor(name)) =>
    (db as unknown as Record<string, Collection<RecordData>>)[dbNames(name)]
  if (demo) {
    await initializeDemoOwner(authClient, demoOwner)
    await seedExamples(client, store)
  }

  async function browseRows(model: Model, rows: RecordData[], can: ReturnType<typeof permissionCheck>, managePersonnel: boolean) {
    const result = rows.map(row => responseRow(model, row))
    if (model.name === 'Person') return describePersonnel(client, result, managePersonnel)
    if (model.name === 'Project' && can('ProjectImage', 'view') && rows.length) {
      const images = await store('ProjectImage').findMany({
        where: { projectId: { in: rows.map(row => row.id) } }, select: { id: true, projectId: true }, orderBy: { id: 'asc' },
      })
      const byProject = new Map<string, string[]>()
      for (const image of images) {
        const projectId = String(image.projectId)
        const ids = byProject.get(projectId) ?? []
        ids.push(String(image.id))
        byProject.set(projectId, ids)
      }
      return result.map(row => ({ ...row, projectImageIds: byProject.get(String(row.id)) ?? [] }))
    }
    if (model.name === 'NetworkEdge' && can('NetworkNode', 'view') && rows.length) {
      const ids = [...new Set(rows.flatMap(row => [row.sourceId, row.targetId]))]
      const nodes = await store('NetworkNode').findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      const names = new Map(nodes.map(node => [node.id, node.name]))
      return result.map(row => ({ ...row, sourceName: names.get(row.sourceId), targetName: names.get(row.targetId) }))
    }
    if ((model.name === 'ProjectContributor' || model.name === 'InternshipCohortMember') && can('Person', 'view') && rows.length) {
      const ids = [...new Set(rows.map(row => row.personId))]
      const people = await store('Person').findMany({ where: { id: { in: ids } }, select: {
        id: true, displayName: true, title: true, photoUrl: true, profilePhotoUpdatedAt: true,
      } })
      const summaries = new Map(people.map(({ id, displayName, title, photoUrl, profilePhotoUpdatedAt }) => [
        id, { displayName, title, photoUrl, profileAvatarUrl: profilePhotoUpdatedAt ? profilePhotoPath(String(id)) : null },
      ]))
      return result.map(row => ({ ...row, person: summaries.get(row.personId) }))
    }
    return result
  }

  async function personnelAccount(data: RecordData, managePersonnel: boolean) {
    const hasEmail = Object.hasOwn(data, 'accountEmail')
    if (!managePersonnel && (hasEmail || Object.hasOwn(data, 'positionId'))) throw new HttpError(403, 'เฉพาะผู้ดูแลสูงสุดกำหนดตำแหน่งและผูกบัญชีได้')
    if (!hasEmail) return undefined
    if (!auth) throw new HttpError(422, 'ต้องใช้บัญชีหลังบ้านเพื่อผูกบุคลากร')
    return selectedAccount(authClient, auth.owner, data.accountEmail)
  }

  async function verifyLinks(model: Model, body: RecordData, db: DatabaseTransaction) {
    for (const field of model.fields) {
      const value = body[field.name]
      if (field.relation && value != null) {
        const target = byName.get(field.relation)
        if (!target || typeof value !== 'string') throw new HttpError(422, field.label + ' ไม่ถูกต้อง')
        const found = await store(target.name, db).findUnique({ where: idWhere(target, value), select: { [idKey(target)]: true } })
        if (!found) throw new HttpError(422, field.label + ' ไม่มีในฐานข้อมูล')
      }
    }
    if (model.name === 'NetworkEdge' && body.sourceId === body.targetId) throw new HttpError(422, 'จุดต้นทางและปลายทางต้องต่างกัน')
    if (model.name === 'InternshipCohort' && body.endsOn instanceof Date && body.startsOn instanceof Date && body.endsOn < body.startsOn) throw new HttpError(422, 'วันสิ้นสุดต้องไม่น้อยกว่าวันเริ่ม')
    if (model.name === 'ProjectImage' && body.data == null && !body.resourceFileId) throw new HttpError(422, 'เลือกไฟล์ภาพหรือกรอกรหัสไฟล์ Resource')
  }

  async function mutate(model: Model, method: 'POST' | 'PATCH' | 'DELETE', id?: string, body?: RecordData | null, accountEmail?: string | null) {
    return serialize(async () => {
      const client = clientFor(model.name)
      const create = method === 'POST'
      const company = create && model.name === 'CompanyProfile'
      const { albumFiles, removeAlbumImages, ...fields } = model.name === 'Project' && body ? body : {}
      const data = method === 'DELETE' ? {} : readData(model, model.name === 'Project' && body ? fields : company && isObject(body) ? { ...body, id: 'company' } : body, create)
      const album = albumFiles === undefined ? [] : await prepareAlbumUploads(albumFiles)
      const removals = removeAlbumImages === undefined ? [] : albumRemovals(removeAlbumImages)
      const editsAlbum = album.length || removals.length
      const field = model.fields.find(field => field.type === 'Bytes')
      const file = field && data[field.name] as BinaryInput | null | undefined
      const where = id === undefined ? undefined : idWhere(model, id)
      let uploaded: ResourceImage | undefined
      let recordId = id

      async function checkCompany(db: DatabaseTransaction) {
        if (company && await store(model.name, db).findFirst({ select: { id: true } })) {
          throw new HttpError(409, 'มีข้อมูลบริษัทแล้ว กรุณาแก้ไขโปรไฟล์เดิม')
        }
      }

      if (file && field) {
        const filename = file.filename || String(data.filename ?? '')
        const mime = rasterMime(file.bytes)
        const image = mime || imageModels.has(model.name) || imageFilename.test(filename) ||
          (file.mimeType || String(data.mime ?? '')).toLowerCase().startsWith('image/')
        if (image && demo) {
          if (!resourceImageMime(mime)) throw new HttpError(422, field.label + ' รองรับรูป PNG, JPG, WebP และ GIF')
          data[field.name] = file.bytes
          if (model.name === 'WebsiteContent') { data.filename = filename; data.mime = mime }
        } else if (image) {
          if (!resourceImageMime(mime)) throw new HttpError(422, field.label + ' รองรับรูป PNG, JPG, WebP และ GIF')
          await checkCompany(client)
          const current = where && await store(model.name).findUnique({ where, select: selectFor(model) })
          if (!create && !current) throw new HttpError(404, 'ไม่พบรายการ')
          await verifyLinks(model, { ...current, ...data }, client)
          // Give the upload the same record ID that MongoDB will receive, including for new prompts.
          recordId = id ?? String(data[model.identifier] ?? randomUUID())
          if (create) data[model.identifier] = recordId
          uploaded = await resource.upload({ bytes: file.bytes, mimeType: mime, filename, modelName: model.name, recordId, fieldName: field.name })
          data[field.name] = null
          data.resourceImage = uploaded
          if (model.name === 'CompanyProfile' && uploaded.imageId) data.logoUrl = companyLogoUrl(uploaded.imageId)
          if (model.name === 'ProjectImage') data.resourceFileId = uploaded.id
          if (model.name === 'WebsiteContent') { data.filename = uploaded.filename; data.mime = uploaded.mimeType }
        } else data[field.name] = file.bytes
      }

      try {
        return await client.$transaction(async db => {
          const delegate = store(model.name, db)
          async function updateAlbumFiles(projectId: unknown) {
            if (removals.length) await store('ProjectImage', db).deleteMany({ where: { projectId, id: { in: removals } } })
            for (const image of album) await store('ProjectImage', db).create({ data: { ...image, projectId } })
          }
          if (create) {
            await checkCompany(db)
            verifyPartnerDetails(model, data)
            await verifyLinks(model, data, db)
            if (model.name === 'AdminSession') data.tokenHash = 'fixture:' + randomUUID()
            if (model.name === 'PasswordChallenge') data.tokenHash = 'fixture:' + randomUUID()
            if (model.name === 'AiExpressPrompt') data.revision = randomUUID()
            if (model.name === 'Person') await applyPosition(db, data)
            if (model.name === 'Project' && typeof data.coverUrl === 'string' && managedProjectImageId(data.coverUrl)) throw new HttpError(422, 'เลือกรูปปกที่เป็นของผลงานนี้')
            if (editsAlbum) data.contentBlocks = changeAlbum(data, album, removals)
            const row = await delegate.create({ data, select: selectFor(model) })
            if (editsAlbum) await updateAlbumFiles(row.id)
            if (model.name === 'Person' && accountEmail) await linkPersonnel(db, String(row.id), accountEmail)
            return row
          }
          if (!where || id === undefined) throw new HttpError(422, 'รหัสรายการไม่ถูกต้อง')
          const current = await delegate.findUnique({ where, select: selectFor(model) })
          if (!current) throw new HttpError(404, 'ไม่พบรายการ')
          if (method === 'DELETE') {
            if (model.name === 'Person' && await db.backofficePersonnelLink.findUnique({ where: { assignmentKey: idValue(model, id) } })) {
              throw new HttpError(409, 'กรุณายกเลิกการผูกบัญชีหลังบ้านก่อนลบบุคลากร')
            }
            if (model.name === 'ProjectImage') {
              const project = await store('Project', db).findUnique({ where: { id: current.projectId }, select: { coverUrl: true, contentBlocks: true } })
              if (project && referencedProjectImages(project).has(id)) throw new HttpError(409, 'กรุณานำรูปออกจากภาพปกหรือเนื้อหาผลงานก่อนลบไฟล์')
            }
            for (const child of catalog) {
              for (const field of child.fields.filter(field => field.relation === model.name)) {
                if (await store(child.name, db).count({ where: { [field.name]: idValue(model, id) } })) {
                  throw new HttpError(409, 'รายการนี้ถูกใช้งานใน ' + child.label + ' กรุณาตรวจรายการที่เชื่อมก่อน')
                }
              }
            }
            await delegate.delete({ where, select: { [idKey(model)]: true } })
            return null
          }
          if (!Object.keys(data).length && accountEmail === undefined && !editsAlbum) throw new HttpError(422, 'กรุณาระบุช่องที่ต้องการแก้ไข')
          verifyPartnerDetails(model, data, current)
          if (!uploaded && field && Object.hasOwn(data, field.name)) {
            data.resourceImage = null
            const previousImage = resourceImage(current.resourceImage)
            if (model.name === 'ProjectImage' && previousImage && !Object.hasOwn(data, 'resourceFileId')) data.resourceFileId = null
            if (model.name === 'CompanyProfile' && previousImage?.imageId) {
              const previousUrl = companyLogoUrl(previousImage.imageId)
              if (current.logoUrl === previousUrl && (!Object.hasOwn(data, 'logoUrl') || data.logoUrl === previousUrl)) data.logoUrl = null
            }
          }
          if (!uploaded && model.name === 'ProjectImage' && Object.hasOwn(data, 'resourceFileId') && data.resourceFileId !== current.resourceFileId) {
            data.resourceImage = null
          }
          await verifyLinks(model, { ...current, ...data }, db)
          if (model.name === 'AiExpressPrompt' || model.name === 'AiExpressSoftware') data.revision = randomUUID()
          if (model.name === 'InternshipApplication' && data.status && data.status !== current.status) data.statusChangedAt = new Date()
          if (model.name === 'Person') {
            await applyPosition(db, data, current)
            if (accountEmail !== undefined) {
              data.relationRevision = { increment: 1 }
              await linkPersonnel(db, String(current.id), accountEmail)
            }
          }
          if (editsAlbum) {
            data.contentBlocks = changeAlbum({ ...current, ...data }, album, removals)
            await updateAlbumFiles(current.id)
          }
          if (model.name === 'Project' && typeof data.coverUrl === 'string') {
            const cover = managedProjectImageId(data.coverUrl)
            if (cover && !await store('ProjectImage', db).findFirst({ where: { id: cover, projectId: current.id }, select: { id: true } })) {
              throw new HttpError(422, 'เลือกรูปปกที่เป็นของผลงานนี้')
            }
          }
          return delegate.update({ where, data, select: selectFor(model) })
        })
      } catch (error) {
        if (uploaded && recordId) {
          const where = idWhere(model, recordId)
          await removeUnattachedImage(resource, uploaded, async () =>
            (await store(model.name).findUnique({ where, select: { resourceImage: true } }))?.resourceImage)
        }
        throw error
      }
    })
  }

  const localOrigins = new Map<string, string>()
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: http:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    const send = (status: number, value: unknown) => {
      res.writeHead(status, value === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(value === null ? undefined : JSON.stringify(value))
    }
    try {
      const method = req.method
      const origin = localOrigins.get(req.headers.host ?? '')
      if (!origin || req.headers.origin && req.headers.origin !== origin) throw new HttpError(403, 'เปิดจากที่อยู่ทดสอบในเครื่อง')
      const url = new URL(req.url ?? '/', origin)
      if (method === 'GET' && Object.hasOwn(assets, url.pathname)) {
        const [file, type] = assets[url.pathname]
        res.writeHead(200, { 'Content-Type': type })
        return res.end(await readFile(new URL('./ui/' + file, import.meta.url)))
      }
      if (method === 'GET' && url.pathname === '/healthz') return send(200, { ok: true })
      if (method === 'GET' && url.pathname === '/readyz') {
        try {
          const clients = new Set([client, authClient, aiExpressClient])
          await Promise.all([...clients].map(db => db.$runCommandRaw({ ping: 1 })))
          return send(200, { ok: true })
        }
        catch { return send(503, { ok: false }) }
      }
      if (method !== 'GET' && req.headers['x-mept-lab'] !== '1') throw new HttpError(403, 'กรุณาส่งคำขอจากหน้าหลังบ้าน')
      const cookie = req.headers.cookie?.match(/(?:^|; )meptLab=([a-f0-9-]+)/)?.[1]
      if (auth && await auth.handle({ req, res, url, origin, send, bodyOf })) return
      const user = fixtureRoles && cookie ? login.get(cookie) : null
      let role = user && user.expires > Date.now() ? user.role : null
      if (user && !role && cookie) login.delete(cookie)
      if (fixtureRoles && url.pathname === '/api/session' && method === 'POST') {
        const next = (await bodyOf(req))?.role
        if (next !== 'admin' && next !== 'editor' && next !== 'viewer') throw new HttpError(422, 'เลือกบทบาททดสอบ')
        if (cookie) login.delete(cookie)
        for (const [id, session] of login) if (session.expires <= Date.now()) login.delete(id)
        const id = randomUUID()
        login.set(id, { role: next, expires: Date.now() + 8 * 3600_000 })
        res.setHeader('Set-Cookie', 'meptLab=' + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800')
        return send(200, { role: next })
      }
      if (fixtureRoles && url.pathname === '/api/session' && method === 'GET') return send(200, { role })
      const account = auth ? await auth.current(req) : null
      if (auth) {
        if (account?.onboardingRequired) throw new HttpError(403, 'กรุณาตั้งค่าบัญชีครั้งแรกก่อน')
        role = account?.role ?? null
      }
      if (!role) throw new HttpError(401, 'กรุณาเข้าสู่ระบบก่อน')
      if (url.pathname === profileAvatarPath && method === 'GET' && account) {
        const id = account.avatarId
        if (!id || url.searchParams.get('v') !== id) throw new HttpError(404, 'ไม่พบรูปโปรไฟล์')
        const avatar = await authClient.backofficeProfileAvatar.findUnique({ where: { id }, select: { bytes: true } })
        if (!avatar) throw new HttpError(404, 'ไม่พบรูปโปรไฟล์')
        res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': avatar.bytes.byteLength, 'Cross-Origin-Resource-Policy': 'same-origin' })
        return res.end(avatar.bytes)
      }
      const profileId = role === 'admin' ? null : account?.permissionProfile
      const positioned = account?.personnel.linked === true
      const profile = profileId && !positioned ? await authClient.backofficePermissionProfile.findUnique({ where: { id: profileId } }) : null
      const can = positioned ? positionPermissionCheck(delegable, account.personnel.position?.grants) : permissionCheck(resources, role, profileId, profile)
      const restricted = positioned || !!profileId
      const visible = catalog.filter(model => can(model.name, 'view'))
      const admin = !!auth && account?.email === auth.owner && role === 'admin'
      const managePersonnel = admin || fixtureRoles && role === 'admin'
      if (url.pathname === '/api/catalog' && method === 'GET') return send(200, {
        management: auth ? { reports: can('Reports', 'view'), users: admin, settings: can('Settings', 'view'), settingsWrite: can('Settings', 'update') } : undefined,
        models: visible.map(model => ({
          ...model, safeSelect: undefined, canCreate: can(model.name, 'create'), canEdit: can(model.name, 'update'),
          canDelete: can(model.name, 'delete'), canPublish: can(model.name, 'publish'), canApprove: can(model.name, 'approve'),
          ...(model.name === 'Person' && { personnelForm: true, canManagePersonnel: managePersonnel }),
        })),
      })
      if (url.pathname === '/api/manage/reports' && method === 'GET' && auth && account) {
        const format = url.searchParams.get('format')
        if (!can('Reports', 'view') || format && !can('Reports', 'export')) throw new HttpError(403, 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงรายงาน')
        if (format && !['csv', 'xlsx', 'print'].includes(format)) throw new HttpError(422, 'รูปแบบรายงานไม่ถูกต้อง')
        const report = await analytics(url, authClient, can, store, admin)
        if (format !== 'csv' && format !== 'xlsx') return send(200, report)
        const { bytes, type } = reportFile(report, format)
        res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="me-report.' + format + '"' })
        return res.end(bytes)
      }
      const body = () => bodyOf(req, url.pathname === '/api/manage/me' && method === 'PATCH' ? fileBodyLimit : 64 * 1024)
      const endpoint = url.pathname.slice('/api/manage/'.length)
      if (url.pathname.startsWith('/api/manage/') && ['organization', 'departments', 'positions', 'personnel-duty'].includes(endpoint)) {
        if (!managePersonnel) throw new HttpError(403, 'เฉพาะผู้ดูแลสูงสุดจัดการตำแหน่งและหน้าที่บุคลากรได้')
        if (endpoint === 'organization' && method === 'GET') return send(200, await organization(client, delegable))
        if (endpoint === 'personnel-duty' && method === 'PATCH') return send(200, await setPersonnelDuty(client, await body()))
        if ((endpoint === 'departments' || endpoint === 'positions') && (method === 'POST' || method === 'PATCH' || method === 'DELETE')) {
          return send(200, await writeOrganization(client, delegable, endpoint, method, await body()))
        }
        throw new HttpError(405, 'วิธีเรียกใช้ไม่รองรับ')
      }
      if (url.pathname.startsWith('/api/manage/') && auth && account) return send(200, await manage({
        auth, actor: account, method, db: authClient, url, origin, body, can, resources,
      }))
      if (url.pathname === '/api/overview' && method === 'GET') {
        const count = (name: string, where: RecordData) => visible.some(model => model.name === name) ? store(name).count({ where }) : null
        const [projects, applications, software, prompts] = await Promise.all([
          count('Project', { publishedAt: { lte: new Date() } }), count('InternshipApplication', { status: 'received' }),
          count('AiExpressSoftware', { status: 'reviewing' }), count('AiExpressPrompt', { status: 'pending' }),
        ])
        return send(200, { projects, applications, software, prompts })
      }
      if (url.pathname === '/api/examples' && method === 'POST') {
        if (websiteMode) throw new HttpError(404, 'ไม่พบเส้นทาง')
        if (role !== 'admin') throw new HttpError(403, 'ต้องใช้ผู้ดูแลทดสอบ')
        await serialize(() => seedExamples(client, store))
        return send(200, { ok: true })
      }
      const match = url.pathname.match(/^\/api\/records\/([A-Za-z]+)(?:\/([^/]+)(?:\/files\/([A-Za-z][A-Za-z0-9]*))?)?$/)
      const model = match && byName.get(match[1])
      if (!match || !model) throw new HttpError(404, 'ไม่พบเส้นทาง')
      const permission = recordPermission(method)
      if (!permission) throw new HttpError(405, 'วิธีเรียกใช้ไม่รองรับ')
      if (!can(model.name, permission)) throw new HttpError(403, 'บทบาทนี้ไม่มีสิทธิ์ทำรายการ')
      let id
      try { id = match[2] && decodeURIComponent(match[2]) }
      catch { throw new HttpError(422, 'รหัสรายการไม่ถูกต้อง') }
      if (id && (model.objectId && !/^[a-f0-9]{24}$/i.test(id) || /[/\\\u0000-\u001f]/.test(id) || model.name === 'AdminSession' && !/^[a-f0-9-]{36}$/.test(id))) throw new HttpError(422, 'รหัสรายการไม่ถูกต้อง')
      const fileKey = match[3]
      if (model.name === 'Person' && !fileKey) {
        const personnel = url.searchParams.get('personnel')
        if (personnel === 'options' && method === 'GET' && !id) {
          if (!can('Person', 'create') && !can('Person', 'update')) throw new HttpError(403, 'บทบาทนี้ไม่มีสิทธิ์จัดการบุคลากร')
          return send(200, await organizationOptions(store('Person'), store('AdminRole')))
        }
        if (personnel === '1') {
          if (!can('Person', 'view')) throw new HttpError(403, 'บทบาทนี้ไม่มีสิทธิ์จัดการบุคลากร')
          if (method === 'GET' && id) {
            if (!can('Person', 'update')) throw new HttpError(403, 'บทบาทนี้ไม่มีสิทธิ์ดูข้อมูลส่วนบุคคล')
            return send(200, await getPersonnel(store('Person'), id.toLowerCase()))
          }
          if (method === 'POST' && !id || method === 'PATCH' && id) {
            const input = await bodyOf(req, fileBodyLimit)
            let accountEmail: string | null | undefined
            if (input) {
              if (id && (Object.hasOwn(input, 'positionId') || Object.hasOwn(input, 'accountEmail'))) {
                throw new HttpError(422, 'กำหนดตำแหน่งและบัญชีหลังบ้านในฟอร์มแก้ไขโปรไฟล์และสิทธิ์')
              }
              accountEmail = await personnelAccount(input, managePersonnel)
            }
            const row = await serialize(() => savePersonnel({ db: client, people: db => store('Person', db),
              actor: account?.email ?? role, id: id?.toLowerCase(), input, accountEmail, resource: demo ? undefined : resource }))
            return send(method === 'POST' ? 201 : 200, row)
          }
          throw new HttpError(405, 'วิธีเรียกใช้ข้อมูลบุคลากรไม่รองรับ')
        }
      }
      if (fileKey) {
        if (method !== 'GET') throw new HttpError(405, 'วิธีเรียกใช้ไม่รองรับ')
        if (model.name === 'Person' && fileKey === 'profilePhoto' && id) {
          const person = await store('Person').findUnique({ where: idWhere(model, id), select: { profilePhoto: true, resourceImage: true } })
          const uploaded = resourceImage(person?.resourceImage)
          const image = uploaded ? await resource.read(uploaded) : person?.profilePhoto
          if (!(image instanceof Uint8Array)) throw new HttpError(404, 'ไม่พบรูปโปรไฟล์')
          res.writeHead(200, { 'Content-Type': uploaded?.mimeType ?? 'image/webp', 'Content-Length': image.byteLength })
          return res.end(image)
        }
        if (!id || !model.fields.some(field => field.name === fileKey && field.type === 'Bytes')) throw new HttpError(404, 'ไม่พบรูปภาพ')
        const record = await store(model.name).findUnique({ where: idWhere(model, id), select: {
          [fileKey]: true, resourceImage: true, ...(model.name === 'ProjectImage' && { resourceFileId: true }),
        } })
        const uploaded = resourceImage(record?.resourceImage)
        if (model.name === 'CompanyProfile' && fileKey === 'logoData' && uploaded?.imageId) {
          res.writeHead(302, { Location: companyLogoUrl(uploaded.imageId) })
          return res.end()
        }
        const legacy = record?.[fileKey]
        const bytes = uploaded ? await resource.read(uploaded) : legacy instanceof Uint8Array ? legacy :
          isResourceFileId(record?.resourceFileId) ? await resource.readLegacy(record.resourceFileId) : null
        if (!(bytes instanceof Uint8Array)) throw new HttpError(404, 'ไม่พบรูปภาพ')
        const mime = uploaded?.mimeType ?? rasterMime(bytes)
        if (!mime) throw new HttpError(404, 'ไม่พบรูปภาพ')
        res.writeHead(200, { 'Content-Type': mime, 'Content-Length': bytes.byteLength })
        return res.end(bytes)
      }
      if (method === 'POST' && !id || method === 'PATCH' && id) {
        const limit = model.name === 'Project' ? maxAlbumUploads * maxFileBase64Length + 512 * 1024 :
          model.fields.some(field => field.type === 'Bytes') ? fileBodyLimit : defaultBodyLimit
        let data = await bodyOf(req, limit)
        if (model.name === 'Project' && data &&
          (Object.hasOwn(data, 'albumFiles') && (!can('ProjectImage', 'view') || !can('ProjectImage', 'create')) ||
           Object.hasOwn(data, 'removeAlbumImages') && (!can('ProjectImage', 'view') || !can('ProjectImage', 'delete')))) {
          throw new HttpError(403, 'บัญชีนี้ไม่มีสิทธิ์แก้ไขอัลบั้ม')
        }
        if (restricted && changesRestrictedField(model.name, data, can)) throw new HttpError(403, 'บัญชีนี้ไม่มีสิทธิ์เผยแพร่หรืออนุมัติรายการ')
        if (restricted && data && model.fields.some(field => field.relation && data?.[field.name] != null && !can(field.relation, 'view'))) {
          throw new HttpError(403, 'บัญชีนี้ไม่มีสิทธิ์ใช้ข้อมูลที่เชื่อมโยง')
        }
        if (restricted && method === 'POST' && model.name === 'AiExpressPrompt' && data && !can(model.name, 'approve')) {
          data = { ...data, status: 'pending', reviewNote: '' }
        }
        let accountEmail: string | null | undefined
        if (model.name === 'Person' && isObject(data)) {
          accountEmail = await personnelAccount(data, managePersonnel)
          const { accountEmail: _link, ...fields } = data
          data = fields
        }
        const row = await mutate(model, method, id || undefined, data, accountEmail)
        const withRelations = model.name === 'Person' || model.name === 'Project' && data &&
          (Object.hasOwn(data, 'albumFiles') || Object.hasOwn(data, 'removeAlbumImages'))
        const result = row && (withRelations ? (await browseRows(model, [row], can, managePersonnel))[0] : responseRow(model, row))
        return send(method === 'POST' ? 201 : 200, result)
      }
      if (method === 'DELETE' && id) return send(204, await mutate(model, method, id))
      if (method !== 'GET') throw new HttpError(405, 'วิธีเรียกใช้ไม่รองรับ')
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      const delegate = store(model.name)
      if (id) {
        const row = await delegate.findUnique({ where: idWhere(model, id), select: selectFor(model) })
        if (!row) throw new HttpError(404, 'ไม่พบรายการ')
        return send(200, (await browseRows(model, [row], can, managePersonnel))[0])
      }
      const q = (url.searchParams.get('q') || '').trim().slice(0, 100)
      const search = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const filter = url.searchParams.get('filter')
      const status = model.fields.find(field => field.name === 'status')
      if (filter && !status?.choices?.includes(filter)) throw new HttpError(422, 'ตัวกรองสถานะไม่ถูกต้อง')
      const page = Math.max(1, Math.min(100000, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1))
      const size = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('size') ?? '', 10) || 20))
      const searchFields = model.fields.filter(field => field.type === 'String' && !field.objectId && !field.choices && field.name !== 'positionId' &&
        (model.columns.includes(field.name) || field.name === model.title || model.name === 'Person' && ['title', 'slug'].includes(field.name) ||
         model.name === 'NetworkEdge' && field.name === 'labelEn'))
      const parent = url.searchParams.get('parent')
      const parentField = parentFields[model.name]
      const parentModel = parentField && model.fields.find(field => field.name === parentField)?.relation
      if (parent !== null) {
        if (!parentModel || !/^[a-f0-9]{24}$/i.test(parent)) throw new HttpError(422, 'รหัสรายการหลักไม่ถูกต้อง')
        if (!can(parentModel, 'view')) throw new HttpError(403, 'บัญชีนี้ไม่มีสิทธิ์ดูรายการหลัก')
      }
      const scope = { ...(model.name === 'AdminSession' && sessionFixtureWhere), ...(parent && { [parentField]: parent.toLowerCase() }) }
      const matches: RecordData[] = q ? searchFields.map(field => ({ [field.name]: { contains: search, mode: 'insensitive' } })) : []
      if (q && model.name === 'Person') {
        const name = { contains: search, mode: 'insensitive' }
        const departments = await client.backofficeDepartment.findMany({ where: { name }, select: { id: true } })
        const positions = await client.backofficePosition.findMany({
          where: { OR: [{ name }, { departmentId: { in: departments.map(row => row.id) } }] }, select: { id: true },
        })
        if (positions.length) matches.push({ positionId: { in: positions.map(row => row.id) } })
      }
      if (q && model.name === 'NetworkEdge' && can('NetworkNode', 'view')) {
        const nodes = await store('NetworkNode').findMany({ where: { name: { contains: search, mode: 'insensitive' } }, select: { id: true } })
        const ids = nodes.map(node => node.id)
        if (ids.length) matches.push({ sourceId: { in: ids } }, { targetId: { in: ids } })
      }
      const where = {
        ...scope, ...(filter && { status: filter }),
        ...(matches.length ? { OR: matches } : {}),
      }
      const orderBy = { [idKey(model)]: 'asc' }
      const [rows, total, unfilteredTotal] = await Promise.all([
        delegate.findMany({ where, select: selectFor(model), orderBy, skip: (page - 1) * size, take: size }), delegate.count({ where }),
        matches.length || filter ? delegate.count({ where: scope }) : undefined,
      ])
      return send(200, { rows: await browseRows(model, rows, can, managePersonnel), total, unfilteredTotal, parent: parent?.toLowerCase(), page, size, searchable: searchFields.length > 0 })
    } catch (error) {
      if (res.headersSent) return res.end()
      if (error instanceof PersonnelValidationError) return send(422, { error: error.message, field: error.field })
      if (error instanceof Error && 'status' in error && typeof error.status === 'number') return send(error.status, { error: error.message })
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      if (code === 'P2002') return send(409, { error: 'รหัสหรือคู่ความสัมพันธ์ซ้ำกับรายการเดิม' })
      if (code === 'P2025') return send(404, { error: 'ไม่พบรายการ' })
      if (code === 'P2034') return send(409, { error: 'ข้อมูลถูกเปลี่ยนพร้อมกัน กรุณาลองอีกครั้ง' })
      console.error(error instanceof Error ? error.name : 'Error', code ?? '')
      return send(500, { error: 'บันทึกหรืออ่านข้อมูลไม่สำเร็จ' })
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('ไม่พบพอร์ตของเซิร์ฟเวอร์')
  const origin = 'http://localhost:' + address.port
  localOrigins.set('localhost:' + address.port, origin)
  localOrigins.set('127.0.0.1:' + address.port, 'http://127.0.0.1:' + address.port)
  if (authOptions?.publicOrigin) localOrigins.set(new URL(authOptions.publicOrigin).host, authOptions.publicOrigin)
  return { url: origin, stop: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
}



