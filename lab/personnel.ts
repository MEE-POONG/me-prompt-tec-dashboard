import { createHash } from 'node:crypto'
import sharp from 'sharp'
import type { Collection, DatabaseClient, DatabaseTransaction } from './database-types.ts'
import { rasterMime } from './resource-images.ts'
import { maxFileBytes, type RecordData } from './ui/contracts.ts'
import { validatePersonnel, type PersonnelDetails, type PersonnelOptions, type PersonnelRecord } from './ui/personnel-contracts.ts'

const object = (value: unknown): RecordData | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : undefined
const staffSelect = { id: true, displayName: true, title: true, personnelDetails: true, profilePhotoUpdatedAt: true }
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

class PersonnelError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export const profilePhotoPath = (id: string) => '/api/records/Person/' + encodeURIComponent(id) + '/files/profilePhoto'
export const personnelCode = (id: string) => 'ME-' + id.toUpperCase()

const personnelRecord = (row: RecordData): PersonnelRecord => ({
  code: personnelCode(String(row.id)),
  details: (object(row.personnelDetails)?.details as PersonnelDetails | undefined) ?? null,
  photoUrl: row.profilePhotoUpdatedAt ? profilePhotoPath(String(row.id)) : null,
})

async function preparePortrait(value: unknown) {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string' || value.length % 4 || value.length > Math.ceil(maxFileBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new PersonnelError(422, 'รูปโปรไฟล์ต้องเป็นไฟล์ภาพขนาดไม่เกิน 5 MB')
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > maxFileBytes || !['image/jpeg', 'image/png', 'image/webp'].includes(rasterMime(bytes) ?? '')) {
    throw new PersonnelError(422, 'รูปโปรไฟล์รองรับ JPG, PNG และ WebP ขนาดไม่เกิน 5 MB')
  }
  try {
    return await sharp(bytes, { limitInputPixels: 20_000_000 }).autoOrient()
      .resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).webp({ quality: 87 }).toBuffer()
  } catch { throw new PersonnelError(422, 'อ่านรูปโปรไฟล์ไม่ได้ กรุณาเลือกไฟล์ภาพที่เปิดได้') }
}

export async function organizationOptions(people: Collection<RecordData>, roles: Collection<RecordData>): Promise<PersonnelOptions> {
  const [positions, existing] = await Promise.all([
    roles.aggregateRaw({ pipeline: [{ $group: { _id: { department: '$department', position: '$position' } } }] }),
    people.aggregateRaw({ pipeline: [{ $group: { _id: {
      department: '$personnelDetails.details.department', position: { $ifNull: ['$personnelDetails.details.position', '$title'] },
    } } }] }),
  ])
  const pairs = [positions, existing].flatMap(value => Array.isArray(value) ? value.map(row => object(object(row)?._id)) : [])
  const collator = new Intl.Collator('th', { numeric: true })
  const values = (key: string) => [...new Set(pairs.flatMap(row => {
    const value = row?.[key]
    return typeof value === 'string' && value.trim() ? [value.trim()] : []
  }))].sort(collator.compare)
  return { departments: values('department'), positions: values('position') }
}

export async function getPersonnel(people: Collection<RecordData>, id: string) {
  const row = await people.findUnique({ where: { id }, select: staffSelect })
  if (!row) throw new PersonnelError(404, 'ไม่พบบุคลากร')
  return personnelRecord(row)
}

export async function savePersonnel({ db, people, actor, id, input }: {
  db: DatabaseClient; people: (db: DatabaseTransaction) => Collection<RecordData>; actor: string; id?: string; input: unknown
}) {
  const body = object(input)
  const details = validatePersonnel(body?.details)
  const submission = body?.submissionId
  if (!id && (typeof submission !== 'string' || !requestId.test(submission))) throw new PersonnelError(422, 'กรุณาเปิดฟอร์มใหม่ก่อนบันทึก')
  const recordId = id ?? createHash('sha256').update('me-personnel:' + submission).digest('hex').slice(0, 24)
  const where = { id: recordId }
  const retry = (row: RecordData) => {
    const previous = object(row.personnelDetails)
    if (previous && previous.submission === submission && previous.actor === actor) return personnelRecord(row)
    throw new PersonnelError(409, 'รหัสบุคลากรซ้ำ กรุณาเปิดฟอร์มใหม่และลองอีกครั้ง')
  }
  if (!id) {
    const saved = await people(db).findUnique({ where, select: staffSelect })
    if (saved) return retry(saved)
  }
  const portrait = await preparePortrait(body?.profilePhoto)
  const photo = portrait === undefined ? {} : { profilePhoto: portrait, profilePhotoUpdatedAt: portrait ? new Date() : null }
  const profileName = (value: PersonnelDetails) => value.firstName + ' ' + value.lastName
  if (!id) {
    try {
      const row = await people(db).create({ select: staffSelect, data: {
        id: recordId, slug: 'person-' + recordId, displayName: profileName(details), title: details.position,
        personnelDetails: { details, submission, actor }, ...photo,
      } })
      return personnelRecord(row)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2002') {
        const saved = await people(db).findUnique({ where, select: staffSelect })
        if (saved) return retry(saved)
      }
      throw error
    }
  }
  return db.$transaction(async tx => {
    const delegate = people(tx)
    const previous = await delegate.findUnique({ where, select: staffSelect })
    if (!previous) throw new PersonnelError(404, 'ไม่พบบุคลากร')
    const saved = object(previous.personnelDetails)
    const priorDetails = saved?.details as PersonnelDetails | undefined
    const row = await delegate.update({ where, select: staffSelect, data: {
      ...(priorDetails && previous.displayName === profileName(priorDetails) && { displayName: profileName(details) }),
      ...(priorDetails && previous.title === priorDetails.position && { title: details.position }),
      personnelDetails: { ...saved, details }, ...photo,
    } })
    return personnelRecord(row)
  })
}
