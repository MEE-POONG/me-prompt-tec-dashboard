import { randomUUID } from 'node:crypto'
import type { DatabaseClient, DatabaseTransaction, StoredPosition } from './database-types.ts'
import { validateGrants } from './permissions.ts'
import type { RecordData } from './ui/contracts.ts'
import type { PermissionResource } from './ui/management-contracts.ts'

const personIdPattern = /^[a-f0-9]{24}$/
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const fail = (status: number, message: string): never => { throw Object.assign(new Error(message), { status }) }
const revision = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 2147483647
  ? value : fail(422, 'รุ่นข้อมูลไม่ถูกต้อง')
const uuid = (value: unknown) => typeof value === 'string' && uuidPattern.test(value) ? value : fail(422, 'รหัสรายการไม่ถูกต้อง')
const names = { select: { id: true, name: true, revision: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }

export type PersonnelAccess = {
  stamp: string | null
  linked: boolean
  blocked: boolean
  position: StoredPosition | null
  department: string | null
}

export const unlinkedPersonnel: PersonnelAccess = { stamp: null, linked: false, blocked: false, position: null, department: null }

export async function personnelAccess(db: DatabaseClient, email: string): Promise<PersonnelAccess> {
  const link = await db.backofficePersonnelLink.findUnique({ where: { email } })
  if (!link) return unlinkedPersonnel
  if (!personIdPattern.test(link.assignmentKey)) return { ...unlinkedPersonnel, stamp: link.version }
  const person = await db.person.findUnique({ where: { id: link.assignmentKey }, select: {
    positionId: true, suspendedAt: true, dutyRevision: true,
  } })
  const position = person?.positionId
    ? await db.backofficePosition.findUnique({ where: { id: person.positionId } }) : null
  const department = position ? await db.backofficeDepartment.findUnique({ where: { id: position.departmentId }, select: { name: true } }) : null
  return {
    linked: true, blocked: !person || !!person.suspendedAt, stamp: link.version + ':' + (person?.dutyRevision ?? ''),
    position: department ? position : null, department: department?.name ?? null,
  }
}

export async function organization(db: DatabaseClient, resources: PermissionResource[]) {
  const [departments, positions] = await Promise.all([
    db.backofficeDepartment.findMany(names),
    db.backofficePosition.findMany({ ...names, select: { ...names.select, departmentId: true, grants: true } }),
  ])
  return { departments, positions, resources }
}

export async function writeOrganization(db: DatabaseClient, resources: PermissionResource[], kind: 'departments' | 'positions', method: 'POST' | 'PATCH' | 'DELETE', input: RecordData | null) {
  const position = kind === 'positions'
  const creating = method === 'POST'
  const id = creating ? randomUUID() : uuid(input?.id)
  const expected = creating ? 0 : revision(input?.revision)
  const where = { id, revision: expected }
  try {
    return await db.$transaction(async tx => {
      const store = position ? tx.backofficePosition : tx.backofficeDepartment
      const current = creating ? null : await store.findUnique({ where: { id } })
      if (!creating && (!current || current.revision !== expected)) return fail(409, 'ข้อมูลถูกเปลี่ยนแล้ว กรุณาโหลดรายการอีกครั้ง')
      if (method === 'DELETE') {
        const used = position ? await tx.person.count({ where: { positionId: id } })
          : await tx.backofficePosition.count({ where: { departmentId: id } })
        if (used) return fail(409, position ? 'มีบุคลากรใช้ตำแหน่งนี้อยู่' : 'แผนกนี้ยังมีตำแหน่งอยู่')
        if (!(await store.deleteMany({ where })).count) return fail(409, 'ข้อมูลถูกเปลี่ยนแล้ว กรุณาโหลดรายการอีกครั้ง')
        return { ok: true }
      }
      const raw = input?.name
      if (typeof raw !== 'string' || /[\p{Cc}\p{Cf}]/u.test(raw)) return fail(422, 'กรุณากรอกชื่อที่ถูกต้อง')
      const name = raw.normalize('NFKC').trim().replace(/\s+/gu, ' ')
      if (!name || name.length > 80) return fail(422, 'ชื่อควรยาว 1–80 ตัวอักษร')
      const data: RecordData = { name, nameKey: name.toLowerCase() }
      if (position) {
        const departmentId = uuid(input?.departmentId)
        const grants = validateGrants(input?.grants, resources, 'editor')
        if (!grants) return fail(422, 'ชุดสิทธิ์ของตำแหน่งไม่ถูกต้อง')
        // Updating the parent prevents a concurrent removal from leaving a dangling reference.
        if (!(await tx.backofficeDepartment.updateMany({ where: { id: departmentId }, data: { linkRevision: { increment: 1 } } })).count) {
          return fail(422, 'ไม่พบแผนกที่เลือก')
        }
        Object.assign(data, { departmentId, grants })
      }
      if (creating) return store.create({ data: { id, ...data }, select: { id: true } })
      if (!(await store.updateMany({ where, data: { ...data, revision: { increment: 1 } } })).count) {
        return fail(409, 'ข้อมูลถูกเปลี่ยนแล้ว กรุณาโหลดรายการอีกครั้ง')
      }
      return { id }
    })
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      return fail(409, position ? 'มีชื่อตำแหน่งนี้ในแผนกแล้ว' : 'มีชื่อแผนกนี้แล้ว')
    }
    throw error
  }
}

export async function selectedAccount(auth: DatabaseClient, owner: string, value: unknown) {
  if (value === null || value === '') return null
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!email || email.length > 254) return fail(422, 'กรุณากรอกอีเมลบัญชีหลังบ้าน')
  const account = await auth.backofficeAccount.findUnique({ where: { email }, select: { role: true } })
  if (!account || account.role === 'admin' || email === owner) return fail(422, 'เลือกอีเมลบัญชีหลังบ้านของบุคลากร')
  return email
}

export async function linkPersonnel(tx: DatabaseTransaction, id: string, email: string | null) {
  const previous = await tx.backofficePersonnelLink.findUnique({ where: { assignmentKey: id } })
  if (previous?.email === email) return
  if (email) {
    const other = await tx.backofficePersonnelLink.findUnique({ where: { email } })
    if (other && personIdPattern.test(other.assignmentKey)) fail(409, 'บัญชีนี้ผูกกับบุคลากรคนอื่นแล้ว')
  }
  // Keep a new version for an unlinked account so older sessions cannot revive.
  if (previous) await tx.backofficePersonnelLink.update({
    where: { email: previous.email }, data: { assignmentKey: 'unlinked:' + previous.email, version: randomUUID() },
  })
  if (email) {
    const data = { assignmentKey: id, version: randomUUID() }
    await tx.backofficePersonnelLink.upsert({ where: { email }, create: { email, ...data }, update: data })
  }
}

export async function applyPosition(tx: DatabaseTransaction, data: RecordData, current?: RecordData) {
  if (!Object.hasOwn(data, 'positionId')) return
  const id = data.positionId === null ? null : uuid(data.positionId)
  if (id) {
    const position = await tx.backofficePosition.findUnique({ where: { id }, select: { name: true } })
    if (!position || !(await tx.backofficePosition.updateMany({ where: { id }, data: { linkRevision: { increment: 1 } } })).count) {
      return fail(422, 'ไม่พบตำแหน่งที่เลือก')
    }
    if (!Object.hasOwn(data, 'title') && !current?.title) data.title = position.name
  }
  data.isStaff = Boolean(id) && !current?.suspendedAt
  if (current?.suspendedAt) data.staffBeforeSuspension = Boolean(id)
}

export async function setPersonnelDuty(db: DatabaseClient, input: RecordData | null) {
  const id = input?.id
  const suspended = input?.suspended
  const expected = input?.revision
  if (typeof id !== 'string' || !personIdPattern.test(id) || typeof suspended !== 'boolean' ||
      (expected !== null && (typeof expected !== 'string' || !uuidPattern.test(expected)))) return fail(422, 'สถานะหรือรหัสบุคลากรไม่ถูกต้อง')
  return db.$transaction(async tx => {
    const person = await tx.person.findUnique({ where: { id } })
    if (!person) return fail(404, 'ไม่พบบุคลากร')
    if ((person.dutyRevision ?? null) !== expected) return fail(409, 'สถานะถูกเปลี่ยนแล้ว กรุณาเปิดรายการอีกครั้ง')
    if (Boolean(person.suspendedAt) === suspended) return { ok: true }
    await tx.person.update({ where: { id }, data: {
      suspendedAt: suspended ? new Date() : null, dutyRevision: randomUUID(),
      staffBeforeSuspension: suspended ? person.isStaff : null,
      isStaff: suspended ? false : Boolean(person.positionId || person.staffBeforeSuspension),
    } })
    return { ok: true }
  })
}

export async function describePersonnel(db: DatabaseClient, rows: RecordData[], showEmail: boolean) {
  const ids = rows.flatMap(row => typeof row.positionId === 'string' ? [row.positionId] : [])
  const [positions, links] = await Promise.all([
    ids.length ? db.backofficePosition.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, departmentId: true } }) : [],
    showEmail && rows.length ? db.backofficePersonnelLink.findMany({ where: { assignmentKey: { in: rows.map(row => row.id) } } }) : [],
  ])
  const departmentIds = [...new Set(positions.map(row => row.departmentId))]
  const departments = departmentIds.length ? await db.backofficeDepartment.findMany({
    where: { id: { in: departmentIds } }, select: { id: true, name: true },
  }) : []
  const positionNames = new Map(positions.map(row => [row.id, row]))
  const departmentNames = new Map(departments.map(row => [row.id, row.name]))
  const accounts = new Map(links.map(row => [row.assignmentKey, row.email]))
  return rows.map(({ staffBeforeSuspension, ...row }) => {
    const position = positionNames.get(String(row.positionId))
    const department = position && departmentNames.get(position.departmentId)
    return {
      ...row, positionLabel: position && department ? department + ' / ' + position.name : null,
      legacyStaff: !row.positionId && Boolean(row.isStaff || staffBeforeSuspension),
      ...(showEmail ? { accountEmail: accounts.get(String(row.id)) ?? null } : {}),
    }
  })
}
