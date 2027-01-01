import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { AuthenticatedAccount, createAccountAuth } from './auth.ts'
import { audit } from './audit.ts'
import type { DatabaseClient } from './database-types.ts'
import { validateGrants, type permissionCheck } from './permissions.ts'
import { rasterMime, resourceImageMime } from './resource-images.ts'
import { fileLimitLabel, maxFileBase64Length, maxFileBytes, profileAvatarUrl, type RecordData } from './ui/contracts.ts'
import { defaultPreferences, preferenceOptions, profileSkillLimit, type GeneralSettings, type PermissionResource, type PersonalProfile, type Preferences } from './ui/management-contracts.ts'

const pageSize = 20
const statuses = ['pending', 'approved', 'suspended']
const sessionEvents = ['login', 'sessionRevoke']
type Auth = Awaited<ReturnType<typeof createAccountAuth>>
type Query = {
  auth: Auth; actor: AuthenticatedAccount; db: DatabaseClient; url: URL; origin: string
  method: string | undefined; body: () => Promise<RecordData | null>
  can: ReturnType<typeof permissionCheck>; resources: PermissionResource[]
}
const fail = (status: number, message: string): never => { throw Object.assign(new Error(message), { status }) }
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const clean = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const text = (value: unknown, limit: number) => {
  const result = clean(value)
  if (typeof value !== 'string' || result.length > limit || /[\p{Cc}\p{Cf}]/u.test(result)) fail(422, 'ข้อความไม่ถูกต้อง')
  return result
}
const readEmail = (value: unknown) => {
  const email = clean(value).toLowerCase()
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) fail(422, 'รูปแบบอีเมลไม่ถูกต้อง')
  return email
}
const roleFor = (value: unknown) => value === 'viewer' || value === 'editor' ? value : fail(422, 'บทบาทไม่ถูกต้อง')
const readRevision = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 2147483647 ? value : fail(422, 'รุ่นข้อมูลไม่ถูกต้อง')
const profileVersion = (value: number) => value ? { profileRevision: value }
  : { OR: [{ profileRevision: 0 }, { profileRevision: null }, { profileRevision: { isSet: false } }] }
function skillText(value: unknown) {
  const result = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : null
  if (result === null || result.length > profileSkillLimit || /[\p{Cc}\p{Cf}]/u.test(result.replaceAll('\n', ''))) {
    return fail(422, 'ข้อความทักษะไม่ถูกต้องหรือยาวเกินกำหนด')
  }
  return result
}

async function readProfileAvatar(value: unknown) {
  if (value === null) return null
  if (typeof value !== 'string' || !value.length) {
    return fail(422, 'อ่านไฟล์รูปโปรไฟล์ไม่ได้')
  }
  if (value.length > maxFileBase64Length) return fail(422, 'รูปโปรไฟล์ขนาดเกิน ' + fileLimitLabel)
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return fail(422, 'อ่านไฟล์รูปโปรไฟล์ไม่ได้')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > maxFileBytes) return fail(422, 'รูปโปรไฟล์ขนาดเกิน ' + fileLimitLabel)
  if (!resourceImageMime(rasterMime(bytes))) return fail(422, 'รูปโปรไฟล์รองรับ JPG, PNG, WebP และ GIF')
  try {
    return await sharp(bytes, { limitInputPixels: 40_000_000 }).autoOrient().resize(256, 256, { position: 'centre' }).webp({ quality: 84 }).toBuffer()
  } catch { return fail(422, 'อ่านรูปโปรไฟล์ไม่ได้ กรุณาเลือกไฟล์รูปอื่น') }
}
const object = (value: unknown): value is RecordData => !!value && typeof value === 'object' && !Array.isArray(value)
const readPage = (url: URL) => Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1))

async function auditPage(db: DatabaseClient, where: RecordData, page: number) {
  const [rows, total] = await Promise.all([
    db.backofficeAudit.findMany({ where, orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
    db.backofficeAudit.count({ where }),
  ])
  return { rows, total, page, size: pageSize }
}

function preferences(value: unknown): Preferences {
  if (!object(value) || Object.keys(value).some(key => !Object.hasOwn(defaultPreferences, key))) return fail(422, 'การตั้งค่าไม่ถูกต้อง')
  const result = { ...defaultPreferences, ...value }
  for (const [key, options] of Object.entries(preferenceOptions)) {
    if (!(options as readonly unknown[]).includes(result[key as keyof Preferences])) fail(422, 'ค่าที่เลือกไม่รองรับ')
  }
  for (const [key, fallback] of Object.entries(defaultPreferences)) {
    if (typeof fallback === 'boolean' && typeof result[key as keyof Preferences] !== 'boolean') fail(422, 'ค่าที่เลือกไม่ถูกต้อง')
  }
  const zone = text(result.timeZone, 80)
  if (zone) {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }) }
    catch { fail(422, 'เขตเวลาไม่ถูกต้อง') }
  }
  return { ...result, timeZone: zone }
}

function socialLinks(value: unknown) {
  if (!Array.isArray(value) || value.length > 8) return fail(422, 'เพิ่มช่องทางได้สูงสุด 8 รายการ')
  return value.map(entry => {
    if (!object(entry)) return fail(422, 'ช่องทางติดต่อไม่ถูกต้อง')
    const label = text(entry.label, 48)
    const href = text(entry.href, 500)
    try {
      const parsed = new URL(href)
      if (!label || parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error()
      return { label, href: parsed.href }
    } catch { return fail(422, 'กรุณากรอกชื่อช่องทางและ URL แบบ HTTPS') }
  })
}

function generalSettings(value: unknown): GeneralSettings {
  if (!object(value)) return fail(422, 'การตั้งค่าบริษัทไม่ถูกต้อง')
  const { social, language, timeZone, dateStyle, timeStyle } = value
  const verified = preferences({ language, timeZone, dateStyle, timeStyle })
  return { social: socialLinks(social), language: verified.language, timeZone: verified.timeZone, dateStyle: verified.dateStyle, timeStyle: verified.timeStyle }
}

export async function manage({ auth, actor, db, url, origin, method, body, can, resources }: Query): Promise<unknown> {
  const endpoint = url.pathname.slice('/api/manage/'.length)
  const admin = actor.email === auth.owner && actor.role === 'admin'
  const page = readPage(url)
  const skip = (page - 1) * pageSize
  const isRead = method === 'GET'
  const requireOwner = () => { if (!admin) fail(403, 'เฉพาะผู้ดูแลสูงสุด') }
  const requireSettings = () => { if (!can('Settings', isRead ? 'view' : 'update')) fail(403, 'บัญชีนี้ไม่มีสิทธิ์ตั้งค่าระบบ') }

  if (endpoint === 'me') {
    const profile: PersonalProfile = {
      email: actor.email, firstName: actor.firstName, lastName: actor.lastName, codingSkills: actor.codingSkills ?? '', skills: actor.skills ?? '',
      revision: actor.profileRevision ?? 0, position: actor.personnel.position?.name ?? null, department: actor.personnel.department,
      avatarUrl: profileAvatarUrl(actor.avatarId), recoveryAllowed: auth.recoveryAllowed(actor.email),
    }
    if (isRead) return profile
    if (method !== 'PATCH') return fail(405, 'วิธีเรียกใช้ไม่รองรับ')
    const input = await body()
    const version = readRevision(input?.revision)
    if (!input || Object.keys(input).some(key => !['revision', 'firstName', 'lastName', 'codingSkills', 'skills', 'account', 'avatar'].includes(key))) {
      return fail(422, 'ช่องข้อมูลโปรไฟล์ไม่ถูกต้อง')
    }
    const changesAvatar = Object.hasOwn(input, 'avatar')
    if ((changesAvatar || Object.hasOwn(input, 'account')) && input.account !== actor.email) {
      return fail(409, 'บัญชีหลังบ้านเปลี่ยนแล้ว กรุณาเปิดหน้าโปรไฟล์อีกครั้ง')
    }
    if (version !== profile.revision) return fail(409, 'โปรไฟล์ถูกเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่')
    const firstName = text(input.firstName, 80)
    const lastName = text(input.lastName, 80)
    if (!firstName || !lastName) return fail(422, 'กรุณากรอกชื่อและนามสกุล')
    const fields = { firstName, lastName, codingSkills: skillText(input.codingSkills), skills: skillText(input.skills) }
    const avatar = changesAvatar ? await readProfileAvatar(input.avatar) : null
    const avatarId = changesAvatar ? (avatar ? randomUUID() : null) : actor.avatarId
    await db.$transaction(async tx => {
      const updated = await tx.backofficeAccount.updateMany({
        where: { email: actor.email, status: 'approved', revision: actor.revision, ...profileVersion(version) },
        data: { ...fields, profileRevision: version + 1, ...(changesAvatar && { avatarId }) },
      })
      if (!updated.count) fail(409, 'โปรไฟล์ถูกเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่')
      if (avatar && avatarId) await tx.backofficeProfileAvatar.create({ data: { id: avatarId, bytes: avatar } })
      if (changesAvatar && actor.avatarId) await tx.backofficeProfileAvatar.deleteMany({ where: { id: actor.avatarId } })
    })
    return { ...profile, ...fields, revision: version + 1, avatarUrl: profileAvatarUrl(avatarId) }
  }

  if (endpoint === 'preferences' || endpoint === 'general') {
    requireSettings()
    const general = endpoint === 'general'
    const id = general ? 'company:general' : 'user:' + actor.email
    if (isRead) {
      const current = await db.backofficePreference.findUnique({ where: { id } })
      if (current || general) return { values: current?.values ?? null, revision: current?.revision ?? 0 }
      const inherited = await db.backofficePreference.findUnique({ where: { id: 'company:general' } })
      if (!inherited) return { values: null, revision: 0 }
      const { language, timeZone, dateStyle, timeStyle } = generalSettings(inherited.values)
      return { values: { ...defaultPreferences, language, timeZone, dateStyle, timeStyle }, revision: 0 }
    }
    if (method !== 'PATCH') return fail(405, 'วิธีเรียกใช้ไม่รองรับ')
    if (general) requireOwner()
    const input = await body()
    const version = readRevision(input?.revision)
    const values = general ? generalSettings(input?.values) : preferences(input?.values)
    return db.$transaction(async tx => {
      const old = await tx.backofficePreference.findUnique({ where: { id } })
      if (old) {
        const write = await tx.backofficePreference.updateMany({ where: { id, revision: version }, data: { values, revision: { increment: 1 } } })
        if (!write.count) fail(409, 'การตั้งค่าถูกเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่')
      } else {
        if (version !== 0) fail(409, 'การตั้งค่าถูกเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่')
        await tx.backofficePreference.create({ data: { id, values, revision: 1 } })
      }
      await audit(tx, actor.email, general ? 'general' : 'preferences', general ? 'company' : actor.email)
      return { values, revision: version + 1 }
    })
  }

  if (endpoint === 'security' && isRead) {
    requireSettings()
    const sessions = await db.backofficeAccessSession.findMany({
      where: { email: actor.email, accountRevision: actor.revision, expiresAt: { gt: new Date() },
        ...(actor.personnel.stamp ? { personnelStamp: actor.personnel.stamp } : { OR: [{ personnelStamp: null }, { personnelStamp: { isSet: false } }] }),
      },
      select: { expiresAt: true }, orderBy: { expiresAt: 'desc' }, take: 100,
    })
    return { policy: auth.securityPolicy, lastLoginAt: actor.lastLoginAt, sessions }
  }

  if (endpoint === 'notices') {
    requireSettings()
    if (!isRead && method !== 'POST') return fail(405, 'วิธีเรียกใช้ไม่รองรับ')
    if (method === 'POST') {
      const value = clean((await body())?.seen)
      const seen = new Date(value)
      if (!Number.isFinite(+seen) || seen.toISOString() !== value || seen > new Date()) return fail(422, 'เวลาที่อ่านไม่ถูกต้อง')
      await db.backofficeAccount.updateMany({
        where: { email: actor.email, status: 'approved', revision: actor.revision,
          OR: [{ notificationsSeenAt: null }, { notificationsSeenAt: { isSet: false } }, { notificationsSeenAt: { lt: seen } }],
        },
        data: { notificationsSeenAt: seen },
      })
      return { ok: true }
    }
    const where = { target: actor.email, action: { in: ['approve', 'reset', 'passwordChanged', 'accountUpdate', 'sessionRevoke'] } }
    const rows = await db.backofficeAudit.findMany({
      where, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: 20,
      select: { id: true, action: true, occurredAt: true },
    })
    return { rows: rows.map(({ id, action, occurredAt }) => ({
      id, action, occurredAt, unread: !actor.notificationsSeenAt || occurredAt > actor.notificationsSeenAt,
    })) }
  }

  if (endpoint === 'audit' && isRead) {
    if (!admin) requireSettings()
    const target = url.searchParams.get('target')
    const where = {
      ...(!admin ? { target: actor.email } : target ? { target: readEmail(target) } : {}),
      ...(url.searchParams.get('scope') === 'account' && { action: { notIn: sessionEvents } }),
    }
    const result = await auditPage(db, where, page)
    return admin ? result : { ...result, rows: result.rows.map(row => ({ ...row, actor: row.actor === actor.email ? row.actor : '', detail: '' })) }
  }

  requireOwner()
  if (endpoint === 'user' && isRead) {
    const email = readEmail(url.searchParams.get('email'))
    const account = await db.backofficeAccount.findUnique({ where: { email }, select: {
      email: true, firstName: true, lastName: true, role: true, status: true, onboardingRequired: true,
      requestedAt: true, lastLoginAt: true, temporaryUntil: true, permissionProfile: true,
    } })
    if (!account) return fail(404, 'ไม่พบบัญชี')
    const personnel = await auth.personnelFor(email)
    const profile = account.permissionProfile && !personnel.linked ? await db.backofficePermissionProfile.findUnique({
      where: { id: account.permissionProfile }, select: { name: true },
    }) : null
    return {
      email, firstName: account.firstName, lastName: account.lastName, role: account.role, status: account.status,
      onboardingRequired: account.onboardingRequired, requestedAt: account.requestedAt, lastLoginAt: account.lastLoginAt,
      temporaryUntil: account.onboardingRequired ? account.temporaryUntil ?? null : null,
      permissionProfileName: profile?.name ?? null, personnelLinked: personnel.linked,
      personnelBlocked: personnel.blocked, department: personnel.department, position: personnel.position?.name ?? null,
    }
  }
  if (endpoint === 'sessions' && isRead) {
    const email = readEmail(url.searchParams.get('email'))
    const account = await db.backofficeAccount.findUnique({ where: { email }, select: { email: true, role: true, status: true, revision: true } })
    if (!account) return fail(404, 'ไม่พบบัญชี')
    const [history, active] = await Promise.all([
      auditPage(db, { target: email, action: { in: sessionEvents } }, page),
      auth.activeSessions(account),
    ])
    return { ...history, active }
  }
  if (endpoint === 'users' && isRead) {
    const q = escapeRegex(clean(url.searchParams.get('q')).slice(0, 100))
    const status = url.searchParams.get('status')
    const role = url.searchParams.get('role')
    if (status && !statuses.includes(status) || role && !['admin', 'editor', 'viewer'].includes(role)) fail(422, 'ตัวกรองไม่ถูกต้อง')
    const where = {
      ...(q && { OR: ['email', 'firstName', 'lastName'].map(field => ({ [field]: { contains: q, mode: 'insensitive' } })) }),
      ...(status && { status }), ...(role && { role }),
    }
    const select = {
      email: true, firstName: true, lastName: true, role: true, revision: true, status: true, lastLoginAt: true,
      requestedAt: true, permissionProfile: true, onboardingRequired: true, profileRevision: true,
    }
    const [accounts, total] = await Promise.all([
      db.backofficeAccount.findMany({ where, select, orderBy: { email: 'asc' }, skip, take: pageSize }),
      db.backofficeAccount.count({ where }),
    ])
    const rows = accounts.map(row => ({
      email: row.email, firstName: row.firstName, lastName: row.lastName, role: row.role, revision: row.revision, status: row.status,
      lastLoginAt: row.lastLoginAt, requestedAt: row.requestedAt, permissionProfile: row.permissionProfile,
      profileRevision: row.profileRevision ?? 0,
      onboardingRequired: row.onboardingRequired, protected: row.email === auth.owner || row.role === 'admin', mailAllowed: auth.mailAllowed(row.email),
    }))
    return { rows, total, page, size: pageSize }
  }
  if (endpoint === 'users' && method === 'POST') {
    const input = await body()
    const email = readEmail(input?.email)
    const firstName = text(input?.firstName ?? '', 80)
    const lastName = text(input?.lastName ?? '', 80)
    return db.$transaction(async tx => {
      await tx.backofficeAccount.create({ data: { email, firstName, lastName, googleSub: 'local:' + randomUUID() } })
      await audit(tx, actor.email, 'invite', email)
      return { ok: true }
    })
  }
  if (endpoint === 'users' && method === 'PATCH') {
    const input = await body()
    const email = readEmail(input?.email)
    const revision = readRevision(input?.revision)
    const editedProfile = input?.profileRevision === undefined ? undefined : readRevision(input.profileRevision)
    const role = roleFor(input?.role)
    const status = clean(input?.status)
    const firstName = text(input?.firstName ?? '', 80)
    const lastName = text(input?.lastName ?? '', 80)
    const permissionProfile = input?.permissionProfile === null ? null : text(input?.permissionProfile, 36)
    return db.$transaction(async tx => {
      const user = await tx.backofficeAccount.findUnique({ where: { email } })
      if (!user) return fail(404, 'ไม่พบบัญชี')
      if (email === auth.owner || user.role === 'admin') return fail(403, 'บัญชีผู้ดูแลสูงสุดได้รับการคุ้มครอง')
      if (user.revision !== revision) return fail(409, 'บัญชีถูกแก้ไขพร้อมกัน กรุณาโหลดข้อมูลใหม่')
      const profileRevision = user.profileRevision ?? 0
      if (editedProfile !== undefined && profileRevision !== editedProfile) return fail(409, 'โปรไฟล์บัญชีถูกแก้ไข กรุณาโหลดข้อมูลใหม่')
      if (!statuses.includes(status) || (user.status === 'pending') !== (status === 'pending') ||
        status === 'pending' && permissionProfile || status === 'approved' && user.status === 'suspended' && user.onboardingRequired && !user.passwordHash) {
        return fail(422, 'สถานะบัญชีต้องผ่านขั้นตอนอนุมัติเดิม')
      }
      if (permissionProfile) {
        const profile = await tx.backofficePermissionProfile.findUnique({ where: { id: permissionProfile } })
        if (profile?.baseRole !== role) fail(422, 'ชุดสิทธิ์ไม่ตรงกับบทบาท')
      }
      const accessChanged = user.role !== role || user.status !== status || user.permissionProfile !== permissionProfile
      const nameChanged = user.firstName !== firstName || user.lastName !== lastName
      if (!accessChanged && !nameChanged) return { ok: true }
      const updated = await tx.backofficeAccount.updateMany({
        where: { email, revision, mailLease: '', ...profileVersion(profileRevision) },
        data: { firstName, lastName, role, status, permissionProfile, revision: { increment: 1 },
          ...(nameChanged && { profileRevision: profileRevision + 1 }),
        },
      })
      if (!updated.count) fail(409, 'บัญชีถูกแก้ไขพร้อมกันหรือกำลังส่งอีเมล')
      await tx.backofficeAccessSession.deleteMany({ where: { email } })
      await audit(tx, actor.email, 'accountUpdate', email, [
        user.role + ' → ' + role, user.status + ' → ' + status,
        (user.permissionProfile ?? 'default') + ' → ' + (permissionProfile ?? 'default'),
      ].join(' / '))
      return { ok: true }
    })
  }
  if (endpoint === 'reset' && method === 'POST') {
    await auth.resetPassword(readEmail((await body())?.email), origin)
    return { ok: true }
  }
  if (endpoint === 'sessions' && method === 'POST') {
    const email = readEmail((await body())?.email)
    if (email === auth.owner) fail(403, 'บัญชีผู้ดูแลสูงสุดได้รับการคุ้มครอง')
    return db.$transaction(async tx => {
      const user = await tx.backofficeAccount.findUnique({ where: { email } })
      if (!user) return fail(404, 'ไม่พบบัญชี')
      if (user.role === 'admin') fail(403, 'บัญชีผู้ดูแลสูงสุดได้รับการคุ้มครอง')
      const updated = await tx.backofficeAccount.updateMany({
        where: { email, revision: user.revision, mailLease: '' }, data: { revision: { increment: 1 } },
      })
      if (!updated.count) fail(409, 'บัญชีถูกแก้ไขหรือกำลังส่งอีเมล')
      const result = await tx.backofficeAccessSession.deleteMany({ where: { email } })
      await audit(tx, actor.email, 'sessionRevoke', email, String(result.count))
      return result
    })
  }
  if (endpoint === 'profiles' && isRead) {
    return { resources, rows: await db.backofficePermissionProfile.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 200 }) }
  }
  if (endpoint === 'profiles' && (method === 'POST' || method === 'PATCH')) {
    const input = await body()
    const name = text(input?.name, 80)
    const role = roleFor(input?.baseRole)
    const grants = validateGrants(input?.grants, resources, role)
    if (!name || !grants) return fail(422, 'ชื่อหรือสิทธิ์ไม่ถูกต้อง')
    return db.$transaction(async tx => {
      if (method === 'POST') {
        if (await tx.backofficePermissionProfile.count({}) >= 200) fail(422, 'สร้างชุดสิทธิ์ได้สูงสุด 200 ชุด')
        const row = await tx.backofficePermissionProfile.create({ data: { id: randomUUID(), name, baseRole: role, grants } })
        await audit(tx, actor.email, 'profileCreate', row.id, name)
        return row
      }
      const id = text(input?.id, 36)
      const revision = readRevision(input?.revision)
      const updated = await tx.backofficePermissionProfile.updateMany({
        where: { id, revision, baseRole: role }, data: { name, grants, revision: { increment: 1 } },
      })
      if (!updated.count) fail(409, 'ชุดสิทธิ์ถูกเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่')
      await audit(tx, actor.email, 'profileUpdate', id, name)
      return { ok: true }
    })
  }
  return fail(404, 'ไม่พบรายการจัดการระบบ')
}
