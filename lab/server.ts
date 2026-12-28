import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createCatalog, type Model } from './catalog.ts'
import { createAccountAuth, type AuthOptions } from './auth.ts'
import type { Database } from './database.ts'
import type { Collection, DatabaseTransaction } from './database-types.ts'
import type { CatalogField, RecordData, Role } from './ui/contracts.ts'

const assets: Record<string, [file: string, mime: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/account-ui.js': ['../../dist/ui/account-ui.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['../../dist/ui/app.js', 'text/javascript; charset=utf-8'],
  '/dom.js': ['../../dist/ui/dom.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
}
const categories = ['เว็บไซต์', 'ฝึกงาน', 'AI Express']
const dbNames = (name: string) => name[0].toLowerCase() + name.slice(1)
const isObject = (value: unknown): value is RecordData => value !== null && typeof value === 'object' && !Array.isArray(value)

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
  if (typeof value !== 'string') return invalid('ต้องเป็นข้อความ')
  if (field.type === 'Bytes') {
    if (value.length > 2796204 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) invalid('ต้องเป็น Base64 ขนาดไม่เกิน 2 MB')
    return Buffer.from(value, 'base64')
  }
  const text = value.trim()
  if ((field.required || field.id) && field.name !== 'reviewNote' && !text) invalid('ต้องกรอก')
  if (field.type === 'DateTime') {
    const date = new Date(text)
    if (!/^\d{4}-\d{2}-\d{2}T/.test(text) || !Number.isFinite(date.getTime())) invalid('ต้องเป็นวันที่และเวลารูปแบบ ISO')
    return date
  }
  if (field.objectId && !/^[a-f0-9]{24}$/i.test(text)) invalid('ต้องเป็น ObjectId 24 หลัก')
  if (field.email && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) invalid('รูปแบบอีเมลไม่ถูกต้อง')
  if (field.url && text) {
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
    data[name] = convert(field, value)
  }
  if (create) for (const field of model.fields) {
    if (field.required && !field.generated && !Object.hasOwn(data, field.name)) throw new HttpError(422, 'กรุณากรอก ' + field.label)
  }
  return data
}

function responseRow(model: Model, row: RecordData) {
  const data = { ...row }
  if (model.name === 'AdminSession') {
    delete data.tokenHash
    data.id = String(row.tokenHash).slice('fixture:'.length)
  }
  for (const field of model.fields) {
    const value = data[field.name]
    if (field.type === 'Bytes' && value instanceof Uint8Array) data[field.name] = { byteLength: value.byteLength }
  }
  return data
}

async function bodyOf(req: IncomingMessage): Promise<RecordData | null> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new HttpError(415, 'ส่งข้อมูลเป็น JSON')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 3_050_000) {
      req.resume()
      throw new HttpError(413, 'คำขอใหญ่เกินขนาดที่รับได้')
    }
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new HttpError(400, 'อ่าน JSON ไม่ได้') }
}

function allows(role: Role, model: Model, method?: string) {
  if (role === 'admin') return true
  if (role === 'editor') return categories.includes(model.group) && method !== 'DELETE'
  return role === 'viewer' && method === 'GET' &&
    (model.group === 'เว็บไซต์' || model.group === 'AI Express' && model.name !== 'AiExpressPrompt' && model.name !== 'AiExpressSoftware')
}

const sessionFixtureWhere = { tokenHash: { startsWith: 'fixture:' } }
const selectFor = (model: Model) => model.name === 'AdminSession' ? { ...model.safeSelect, tokenHash: true } : model.safeSelect
const idKey = (model: Model) => model.name === 'AdminSession' ? 'tokenHash' : model.identifier
const idValue = (model: Model, id: string) => model.name === 'AdminSession' ? 'fixture:' + id : model.objectId ? id.toLowerCase() : id
const idWhere = (model: Model, id: string) => ({ [idKey(model)]: idValue(model, id) })

type AppOptions = { port?: number; host?: string; delay?: number; fixtureRoles?: boolean; authOptions?: AuthOptions }

export async function startApp(database: Database, { port = 0, host = '127.0.0.1', delay = 0, fixtureRoles = false, authOptions }: AppOptions = {}) {
  const { client } = database
  const auth = fixtureRoles ? null : await createAccountAuth(client, authOptions)
  const catalog = createCatalog(database.models, database.source).filter(model => fixtureRoles || model.group !== 'ผู้ใช้และสิทธิ์')
  const byName = new Map(catalog.map(model => [model.name, model]))
  const login = new Map<string, { role: Role; expires: number }>()
  const fixtures: Record<string, RecordData> = {
    WebsiteContent: { key: 'home.hero.title', th: 'เทคโนโลยีที่ออกแบบเพื่อคนทำงาน', en: 'Technology for real work' },
    Project: { slug: 'workspace-portal', title: 'พอร์ทัลทีมงาน', summary: 'ระบบรวบรวมงานและข้อมูลทีม' },
    InternshipApplication: { applicantName: 'ผู้สมัครตัวอย่าง', email: 'intern@example.test', school: 'สถาบันตัวอย่าง', interestArea: 'ออกแบบเว็บ', privacyNoticeVersion: 'demo-v1' },
    AiExpressSoftware: { title: 'ตัวอย่างเครื่องมือช่วยงาน', repo: 'example/demo-tools', sequence: 1 },
    AiExpressPrompt: { title: 'ตัวอย่างพรอมต์สรุปโครงการ', category: 'งานทีม', author: 'นักทดสอบ', email: 'writer@example.test', prompt: 'ช่วยสรุปเป้าหมาย', result: 'สรุปตัวอย่าง', status: 'pending', reviewNote: '', revision: randomUUID() },
  }
  let writes: Promise<void> = Promise.resolve()
  const serialize = <T>(action: () => Promise<T>) => {
    const task = writes.then(action)
    writes = task.then(() => {}, () => {})
    return task
  }
  const store = (name: string, db: DatabaseTransaction = client) =>
    (db as unknown as Record<string, Collection<RecordData>>)[dbNames(name)]

  async function verifyLinks(model: Model, body: RecordData, db: DatabaseTransaction) {
    for (const field of model.fields) {
      const value = body[field.name]
      if (field.relation && value != null) {
        const target = byName.get(field.relation)
        if (!target || typeof value !== 'string') throw new HttpError(422, field.label + ' ไม่ถูกต้อง')
        const found = await store(target.name, db).findUnique({ where: idWhere(target, value), select: { [idKey(target)]: true } })
        if (!found) throw new HttpError(422, field.label + ' ไม่มีในฐานทดสอบ')
      }
    }
    if (model.name === 'NetworkEdge' && body.sourceId === body.targetId) throw new HttpError(422, 'จุดต้นทางและปลายทางต้องต่างกัน')
    if (model.name === 'InternshipCohort' && body.endsOn instanceof Date && body.startsOn instanceof Date && body.endsOn < body.startsOn) throw new HttpError(422, 'วันสิ้นสุดต้องไม่น้อยกว่าวันเริ่ม')
    if (model.name === 'ProjectImage' && body.data == null && !body.resourceFileId) throw new HttpError(422, 'เลือกไฟล์ภาพหรือกรอกรหัสไฟล์ Resource')
  }

  async function mutate(model: Model, method: 'POST' | 'PATCH' | 'DELETE', id?: string, body?: RecordData | null) {
    return serialize(() => client.$transaction(async db => {
      const delegate = store(model.name, db)
      if (method === 'POST') {
        const data = readData(model, body, true)
        await verifyLinks(model, data, db)
        if (model.name === 'AdminSession') data.tokenHash = 'fixture:' + randomUUID()
        if (model.name === 'PasswordChallenge') data.tokenHash = 'fixture:' + randomUUID()
        if (model.name === 'AiExpressPrompt') data.revision = randomUUID()
        return responseRow(model, await delegate.create({ data, select: selectFor(model) }))
      }
      if (id === undefined) throw new HttpError(422, 'รหัสรายการไม่ถูกต้อง')
      const where = idWhere(model, id)
      const current = await delegate.findUnique({ where, select: selectFor(model) })
      if (!current) throw new HttpError(404, 'ไม่พบรายการ')
      if (method === 'DELETE') {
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
      const data = readData(model, body, false)
      if (!Object.keys(data).length) throw new HttpError(422, 'กรุณาระบุช่องที่ต้องการแก้ไข')
      await verifyLinks(model, { ...current, ...data }, db)
      if (model.name === 'AiExpressPrompt' || model.name === 'AiExpressSoftware') data.revision = randomUUID()
      if (model.name === 'InternshipApplication' && data.status && data.status !== current.status) data.statusChangedAt = new Date()
      return responseRow(model, await delegate.update({ where, data, select: selectFor(model) }))
    }))
  }

  let origin = ''
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    const send = (status: number, value: unknown) => {
      res.writeHead(status, value === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(value === null ? undefined : JSON.stringify(value))
    }
    try {
      const method = req.method
      if (req.headers.host !== new URL(origin).host || req.headers.origin && req.headers.origin !== origin) throw new HttpError(403, 'เปิดจากที่อยู่ทดสอบในเครื่อง')
      const url = new URL(req.url ?? '/', origin)
      if (method === 'GET' && Object.hasOwn(assets, url.pathname)) {
        const [file, type] = assets[url.pathname]
        res.writeHead(200, { 'Content-Type': type })
        return res.end(await readFile(new URL('./ui/' + file, import.meta.url)))
      }
      if (method === 'GET' && url.pathname === '/healthz') return send(200, { ok: true })
      if (method === 'GET' && url.pathname === '/readyz') {
        try { await client.$runCommandRaw({ ping: 1 }); return send(200, { ok: true }) }
        catch { return send(503, { ok: false }) }
      }
      if (method !== 'GET' && req.headers['x-mept-lab'] !== '1') throw new HttpError(403, 'คำขอเขียนข้อมูลไม่ได้เริ่มจากแอปทดสอบ')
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
      if (auth) {
        const account = await auth.current(req)
        if (account?.onboardingRequired) throw new HttpError(403, 'กรุณาตั้งค่าบัญชีครั้งแรกก่อน')
        role = account?.role ?? null
      }
      if (!role) throw new HttpError(401, 'กรุณาเข้าสู่ระบบก่อน')
      const visible = catalog.filter(model => allows(role, model, 'GET'))
      if (url.pathname === '/api/catalog' && method === 'GET') return send(200, { models: visible.map(model => ({
        ...model, safeSelect: undefined, canCreate: allows(role, model, 'POST'), canEdit: allows(role, model, 'PATCH'), canDelete: allows(role, model, 'DELETE'),
      })) })
      if (url.pathname === '/api/overview' && method === 'GET') {
        const count = (name: string, where: RecordData) => visible.some(model => model.name === name) ? store(name).count({ where }) : null
        const [projects, applications, software, prompts] = await Promise.all([
          count('Project', { publishedAt: { lte: new Date() } }), count('InternshipApplication', { status: 'received' }),
          count('AiExpressSoftware', { status: 'reviewing' }), count('AiExpressPrompt', { status: 'pending' }),
        ])
        return send(200, { projects, applications, software, prompts })
      }
      if (url.pathname === '/api/examples' && method === 'POST') {
        if (role !== 'admin') throw new HttpError(403, 'ต้องใช้ผู้ดูแลทดสอบ')
        await serialize(async () => {
          for (const [name, data] of Object.entries(fixtures)) {
            const delegate = store(name)
            const keys: Record<string, string> = {
              WebsiteContent: 'key', Project: 'slug', InternshipApplication: 'email', AiExpressSoftware: 'repo', AiExpressPrompt: 'email',
            }
            const key = keys[name]
            if (!await delegate.findFirst({ where: { [key]: data[key] } })) await delegate.create({ data })
          }
        })
        return send(200, { ok: true })
      }
      const match = url.pathname.match(/^\/api\/records\/([A-Za-z]+)(?:\/([^/]+))?$/)
      const model = match && byName.get(match[1])
      if (!match || !model) throw new HttpError(404, 'ไม่พบเส้นทาง')
      if (!allows(role, model, method)) throw new HttpError(403, 'บทบาทนี้ไม่มีสิทธิ์ทำรายการ')
      let id
      try { id = match[2] && decodeURIComponent(match[2]) }
      catch { throw new HttpError(422, 'รหัสรายการไม่ถูกต้อง') }
      if (id && (model.objectId && !/^[a-f0-9]{24}$/i.test(id) || /[/\\\u0000-\u001f]/.test(id) || model.name === 'AdminSession' && !/^[a-f0-9-]{36}$/.test(id))) throw new HttpError(422, 'รหัสรายการไม่ถูกต้อง')
      if (method === 'POST' && !id) return send(201, await mutate(model, method, undefined, await bodyOf(req)))
      if (method === 'PATCH' && id) return send(200, await mutate(model, method, id, await bodyOf(req)))
      if (method === 'DELETE' && id) return send(204, await mutate(model, method, id))
      if (method !== 'GET') throw new HttpError(405, 'วิธีเรียกใช้ไม่รองรับ')
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      const delegate = store(model.name)
      if (id) {
        const row = await delegate.findUnique({ where: idWhere(model, id), select: selectFor(model) })
        if (!row) throw new HttpError(404, 'ไม่พบรายการ')
        return send(200, responseRow(model, row))
      }
      const q = (url.searchParams.get('q') || '').trim().slice(0, 100)
      const search = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const filter = url.searchParams.get('filter')
      const status = model.fields.find(field => field.name === 'status')
      if (filter && !status?.choices?.includes(filter)) throw new HttpError(422, 'ตัวกรองสถานะไม่ถูกต้อง')
      const page = Math.max(1, Math.min(100000, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1))
      const size = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('size') ?? '', 10) || 20))
      const searchFields = model.fields.filter(field => field.type === 'String' && !field.objectId && !field.choices && (model.columns.includes(field.name) || field.name === model.title))
      const where = {
        ...(model.name === 'AdminSession' && sessionFixtureWhere), ...(filter && { status: filter }),
        ...(q && searchFields.length ? { OR: searchFields.map(field => ({ [field.name]: { contains: search, mode: 'insensitive' } })) } : {}),
      }
      const orderBy = { [idKey(model)]: 'asc' }
      const [rows, total] = await Promise.all([delegate.findMany({ where, select: selectFor(model), orderBy, skip: (page - 1) * size, take: size }), delegate.count({ where })])
      return send(200, { rows: rows.map(row => responseRow(model, row)), total, page, size, searchable: searchFields.length > 0 })
    } catch (error) {
      if (res.headersSent) return res.end()
      if (error instanceof Error && 'status' in error && typeof error.status === 'number') return send(error.status, { error: error.message })
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      if (code === 'P2002') return send(409, { error: 'รหัสหรือคู่ความสัมพันธ์ซ้ำกับรายการเดิม' })
      if (code === 'P2025') return send(404, { error: 'ไม่พบรายการ' })
      if (code === 'P2034') return send(409, { error: 'ข้อมูลถูกเปลี่ยนพร้อมกัน กรุณาลองอีกครั้ง' })
      console.error(error instanceof Error ? error.name : 'Error', code ?? '')
      return send(500, { error: 'บันทึกหรืออ่านข้อมูลทดสอบไม่สำเร็จ' })
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('ไม่พบพอร์ตของเซิร์ฟเวอร์')
  origin = 'http://127.0.0.1:' + address.port
  return { url: origin, stop: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
}



