import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { BackofficeAccount, DatabaseClient } from './database-types.ts'
import { unlinkedPersonnel, type PersonnelAccess } from './personnel.ts'
import { audit } from './audit.ts'
import { accountPasswordMax, accountPasswordMin, googleNotices, googleRequestPath, profileAvatarUrl, type GoogleNotice, type RecordData, type Session } from './ui/contracts.ts'

export const googleCallbackPath = '/api/auth/google/callback'

const DEFAULT_OWNER = 'humansaees0@gmail.com'
const sessionCookie = 'meptAccount'
const oauthCookie = 'meptGoogle'
const HOUR = 3600_000
const maxAge = 8 * HOUR
const setupAge = 15 * 60_000
const tempAge = 24 * HOUR
const recoveryMinutes = 30
const recoveryAge = recoveryMinutes * 60_000
const mailLeaseAge = 5 * 60_000
const minimumOwnerTemporaryPasswordLength = 15
const token = () => randomBytes(32).toString('base64url')
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const dateAfter = (delay: number) => new Date(Date.now() + delay)
const createHold = () => 'local:' + randomUUID()
const invalid = (status: number) => Object.assign(new Error(status === 401 ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชียังเข้าใช้งานไม่ได้' : 'บัญชีนี้ยังเข้าใช้งานไม่ได้'), { status })
const failure = (status: number, message: string) => Object.assign(new Error(message), { status })
const emailText = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : ''
const validEmail = (value: string) => value.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value)
const cleanName = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const validName = (value: string) => value.length >= 1 && value.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(value)
const validPassword = (value: unknown, minimumLength: number): value is string =>
  typeof value === 'string' && value.length >= minimumLength && value.length <= accountPasswordMax && !!value.trim()
const scryptOptions = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 ** 2 }

const derive = promisify((password: string, salt: string, callback: (error: Error | null, key: Buffer) => void) =>
  scrypt(password, salt, 64, scryptOptions, callback))

export type GoogleProvider = {
  start(state: string, nonce: string, verifier: string): string
  exchange(code: string, nonce: string, verifier: string): Promise<{
    subject: string; email: string; name?: string; authoritative: boolean
  }>
}
export type MailProvider = {
  canSend(email: string): boolean
  send(message: { email: string; password: string; origin: string; purpose: 'approval' | 'adminReset' }): Promise<void>
  sendRecovery?(message: { email: string; link: string; minutes: number }): Promise<void>
  sendPasswordChanged?(email: string): Promise<void>
}
export type AuthOptions = {
  dataSource?: Session['dataSource']
  accountSource?: Session['accountSource']
  ownerEmail?: string
  ownerTemporaryPassword?: string
  publicOrigin?: string
  google?: ((origin: string) => GoogleProvider) | null
  mail?: MailProvider | null
}
export type AuthenticatedAccount = BackofficeAccount & { personnel: PersonnelAccess }
type AccountAccessBasis = Pick<BackofficeAccount, 'email' | 'status' | 'role' | 'revision'>
type AuthRequest = {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  origin: string
  send: (status: number, value: unknown) => void
  bodyOf: (req: IncomingMessage) => Promise<RecordData | null>
}

async function passwordHash(password: string, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await derive(password, salt)).toString('hex')
}

export async function initializeDemoOwner(db: DatabaseClient, { email, password }: { email: string; password: string }) {
  await db.backofficeAccount.update({ where: { email }, data: {
    firstName: 'ผู้ดูแล', lastName: 'ตัวอย่าง', passwordHash: await passwordHash(password), onboardingRequired: false,
  } })
}
async function matches(password: string, saved: string | null | undefined) {
  const [salt] = (saved || '').split(':')
  const computed = await passwordHash(password, salt || '00000000000000000000000000000000')
  return typeof saved === 'string' && saved.length === computed.length &&
    timingSafeEqual(Buffer.from(computed), Buffer.from(saved))
}
function cookie(req: IncomingMessage, key: string) {
  return req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + key + '=([A-Za-z0-9_-]{43})(?:;|$)'))?.[1]
}
function sendCookie(res: ServerResponse, key: string, data: string, lifetime: number, origin: string) {
  res.appendHeader('Set-Cookie', key + '=' + data + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + Math.floor(lifetime / 1000) +
    (origin.startsWith('https:') ? '; Secure' : ''))
}

export async function createAccountAuth(client: DatabaseClient, options: AuthOptions = {}, resolvePersonnel = (_email: string) => Promise.resolve(unlinkedPersonnel)) {
  const shared = options.accountSource === 'shared'
  const owner = emailText(options.ownerEmail ?? (shared ? '' : DEFAULT_OWNER))
  if (!validEmail(owner)) throw new Error('ADMIN_EMAIL ไม่ถูกต้อง')
  const { google, mail, ownerTemporaryPassword } = options
  const accounts = client.backofficeAccount
  const sessions = client.backofficeAccessSession
  const resets = client.backofficePasswordReset
  const state = new Map<string, { browser: string; nonce: string; verifier: string; until: number; requestAccess: boolean }>()
  const limits = new Map<string, { count: number; until: number }>()
  let passwordTasks = 0
  async function limitedHash<T>(work: () => Promise<T>) {
    if (passwordTasks >= 2) throw failure(429, 'ระบบกำลังตรวจรหัสผ่าน กรุณาลองใหม่')
    passwordTasks++
    try { return await work() } finally { passwordTasks-- }
  }
  function throttle(key: string, max: number, window = 10 * 60_000) {
    const now = Date.now()
    for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id)
    if (!limits.has(key)) {
      if (limits.size >= 8000) throw failure(429, 'กรุณารอสักครู่แล้วลองใหม่')
      limits.set(key, { count: 0, until: now + window })
    }
    if (++limits.get(key)!.count > max) throw failure(429, 'มีคำขอมากเกินไป กรุณาลองใหม่ในอีกสักครู่')
  }
  if (shared) {
    const admins = await accounts.findMany({ where: { status: 'approved', role: 'admin' }, select: { email: true }, take: 2 })
    if (admins.length !== 1 || admins[0].email !== owner) {
      throw new Error('ฐานบัญชีกลางต้องมีผู้ดูแลสูงสุดที่อนุมัติแล้วตรงกับ ADMIN_EMAIL หนึ่งบัญชี')
    }
  } else {
    await accounts.upsert({
      where: { email: owner }, update: {},
      create: { email: owner, googleSub: createHold(), status: 'approved', role: 'admin' },
    })
  }
  if (ownerTemporaryPassword) {
    if (!validPassword(ownerTemporaryPassword, minimumOwnerTemporaryPasswordLength)) {
      throw new Error(`MEPT_OWNER_TEMP_PASSWORD ต้องยาว ${minimumOwnerTemporaryPasswordLength}–${accountPasswordMax} ตัวอักษร`)
    }
    const existing = await accounts.findUnique({ where: { email: owner } })
    if (existing?.onboardingRequired && !existing.passwordHash && existing.role === 'admin' && existing.status === 'approved') {
      await accounts.updateMany({
        where: { email: owner, revision: existing.revision, onboardingRequired: true },
        data: { passwordHash: await passwordHash(ownerTemporaryPassword), temporaryUntil: dateAfter(tempAge), revision: { increment: 1 } },
      })
    }
  }

  function hasAccess<T extends AccountAccessBasis>(account: T | null): account is T {
    return account?.status === 'approved' &&
      (account.email === owner ? account.role === 'admin' : ['viewer', 'editor'].includes(account.role))
  }
  const personnelFor = (email: string) => email === owner ? Promise.resolve(unlinkedPersonnel) : resolvePersonnel(email)
  async function active<T extends AccountAccessBasis>(account: T | null): Promise<(T & { personnel: PersonnelAccess }) | null> {
    if (!hasAccess(account)) return null
    const personnel = await personnelFor(account.email)
    return personnel.blocked ? null : { ...account, personnel }
  }
  async function activeSessions(account: AccountAccessBasis) {
    const eligible = await active(account)
    if (!eligible) return { count: 0, nextExpiry: null }
    const stamp = eligible.personnel.stamp
    const where = {
      email: eligible.email, accountRevision: eligible.revision, expiresAt: { gt: new Date() },
      ...(stamp === null ? { OR: [{ personnelStamp: null }, { personnelStamp: { isSet: false } }] } : { personnelStamp: stamp }),
    }
    const [count, earliest] = await Promise.all([
      sessions.count({ where }),
      sessions.findFirst({ where, orderBy: { expiresAt: 'asc' }, select: { expiresAt: true } }),
    ])
    return { count, nextExpiry: earliest?.expiresAt.toISOString() ?? null }
  }
  async function current(req: IncomingMessage) {
    const raw = cookie(req, sessionCookie)
    if (!raw) return null
    const session = await sessions.findUnique({ where: { digest: hash(raw) } })
    if (!session || session.expiresAt <= new Date()) return null
    const account = await active(await accounts.findUnique({ where: { email: session.email } }))
    return account && account.revision === session.accountRevision && account.personnel.stamp === (session.personnelStamp ?? null)
      ? account : null
  }
  let lastCleanup = 0
  async function issue(req: IncomingMessage, res: ServerResponse, account: AuthenticatedAccount, origin: string) {
    const oldToken = cookie(req, sessionCookie)
    const raw = token()
    const lifetime = account.onboardingRequired ? setupAge : maxAge
    const now = Date.now()
    if (lastCleanup + HOUR < now) {
      await sessions.deleteMany({ where: { expiresAt: { lte: new Date(now) } } })
      lastCleanup = now
    }
    await client.$transaction(async db => {
      const current = await db.backofficeAccount.updateMany({
        where: { email: account.email, status: 'approved', revision: account.revision },
        data: { lastLoginAt: new Date(now) },
      })
      if (!current.count) throw invalid(403)
      if (oldToken) await db.backofficeAccessSession.deleteMany({ where: { digest: hash(oldToken) } })
      await db.backofficeAccessSession.create({
        data: { digest: hash(raw), email: account.email, accountRevision: account.revision,
          personnelStamp: account.personnel.stamp, expiresAt: dateAfter(lifetime) },
      })
      await audit(db, account.email, 'login', account.email)
    })
    sendCookie(res, sessionCookie, raw, lifetime, origin)
  }

  async function signInWithGoogle(req: IncomingMessage, res: ServerResponse, email: string, googleSub: string, origin: string): Promise<GoogleNotice | undefined> {
    const stored = await accounts.findUnique({ where: { email } })
    if (!stored) return googleNotices.requestNeeded
    const account = await active(stored)
    if (!account) return googleNotices.loginFailed
    const subject = 'google:' + googleSub
    if (account.googleSub !== subject) {
      if (!account.googleSub.startsWith('local:')) throw invalid(403)
      const linked = await accounts.updateMany({
        where: { email, googleSub: account.googleSub, revision: account.revision, status: 'approved' },
        data: { googleSub: subject },
      })
      if (!linked.count) throw invalid(403)
    }
    await issue(req, res, account, origin)
    return undefined
  }

  async function requestAccount(email: string) {
    if (email === owner) return
    try {
      await accounts.upsert({ where: { email }, update: {}, create: { email, googleSub: createHold() } })
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'P2002') throw error
    }
  }

  const sessionInfo = (account: AuthenticatedAccount | null): Session => ({
    role: account && !account.onboardingRequired ? account.role : null,
    onboarding: !!account?.onboardingRequired,
    account: account ? {
      email: account.email, firstName: account.firstName, lastName: account.lastName, linked: account.personnel.linked,
      avatarUrl: profileAvatarUrl(account.avatarId),
      positionLabel: account.personnel.position ? account.personnel.department + ' / ' + account.personnel.position.name : undefined,
    } : null,
    googleEnabled: !!google,
    dataSource: options.dataSource,
    accountSource: options.accountSource,
  })

  function readyForRecovery(account: BackofficeAccount) {
    return !account.onboardingRequired || validName(account.firstName) && validName(account.lastName)
  }

  let lastResetCleanup = 0
  let recoveryTasks = 0
  async function sendRecovery(email: string, origin: string) {
    if (!mail?.sendRecovery || !mail.canSend(email)) return
    const account = await active(await accounts.findUnique({ where: { email } }))
    if (!account || !readyForRecovery(account)) return
    if (lastResetCleanup + HOUR < Date.now()) {
      await resets.deleteMany({ where: { expiresAt: { lte: new Date() } } })
      lastResetCleanup = Date.now()
    }
    const raw = token()
    const digest = hash(raw)
    await resets.create({ data: { digest, email, accountRevision: account.revision, personnelStamp: account.personnel.stamp, expiresAt: dateAfter(recoveryAge) } })
    try {
      await mail.sendRecovery({ email, link: (options.publicOrigin ?? origin) + '/#reset-password/' + raw, minutes: recoveryMinutes })
    } catch (error) {
      await resets.deleteMany({ where: { digest } })
      throw error
    }
  }

  function queueRecovery(email: string, origin: string) {
    if (recoveryTasks >= 24) throw failure(429, 'มีคำขอมากเกินไป กรุณาลองใหม่ในอีกสักครู่')
    try { throttle('recovery-email:' + email, 3, recoveryAge) } catch { return }
    recoveryTasks++
    void sendRecovery(email, origin).catch(() => console.warn('MEPT_PASSWORD_RECOVERY_DELIVERY_FAILED'))
      .finally(() => { recoveryTasks-- })
  }

  async function completeRecovery(body: RecordData | null) {
    const raw = body?.token
    const password = body?.password
    const expired = () => failure(422, 'ลิงก์ไม่ถูกต้องหรือหมดอายุ กรุณาขอลิงก์ใหม่')
    if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(raw)) throw expired()
    if (!validPassword(password, accountPasswordMin)) throw failure(422, `ตั้งรหัสผ่านใหม่ความยาว ${accountPasswordMin}–${accountPasswordMax} ตัวอักษร`)
    const reset = await resets.findUnique({ where: { digest: hash(raw) } })
    if (!reset || reset.expiresAt <= new Date()) throw expired()
    const account = await active(await accounts.findUnique({ where: { email: reset.email } }))
    if (!account || !readyForRecovery(account) || account.revision !== reset.accountRevision ||
        account.personnel.stamp !== (reset.personnelStamp ?? null)) throw expired()
    const nextHash = await limitedHash(() => passwordHash(password))
    await client.$transaction(async db => {
      const consumed = await db.backofficePasswordReset.deleteMany({ where: { digest: reset.digest, expiresAt: { gt: new Date() } } })
      if (!consumed.count) throw expired()
      const updated = await db.backofficeAccount.updateMany({
        where: { email: reset.email, revision: reset.accountRevision, status: 'approved',
          OR: [{ mailLease: '' }, { mailClaimedAt: { lte: dateAfter(-mailLeaseAge) } }],
        },
        data: { passwordHash: nextHash, onboardingRequired: false, temporaryUntil: null, mailLease: '', mailClaimedAt: null, revision: { increment: 1 } },
      })
      if (!updated.count) throw failure(409, 'บัญชีถูกเปลี่ยนแล้วหรือกำลังส่งอีเมล กรุณาลองอีกครั้ง')
      await db.backofficePasswordReset.deleteMany({ where: { email: reset.email } })
      await db.backofficeAccessSession.deleteMany({ where: { email: reset.email } })
      await audit(db, reset.email, 'passwordChanged', reset.email)
    })
    if (mail?.sendPasswordChanged && mail.canSend(reset.email)) {
      void mail.sendPasswordChanged(reset.email).catch(() => console.warn('MEPT_PASSWORD_CHANGED_DELIVERY_FAILED'))
    }
  }

  async function approve(email: string, role: unknown, origin: string, reset = false) {
    if (!validEmail(email) || email === owner) throw failure(404, 'ไม่พบคำขอ')
    if (role !== 'viewer' && role !== 'editor') throw failure(422, 'กรุณาเลือกสิทธิ์')
    const record = await accounts.findUnique({ where: { email } })
    if (!record) throw failure(404, 'ไม่พบคำขอ')
    const expired = record.status === 'approved' && record.onboardingRequired && (!record.temporaryUntil || record.temporaryUntil <= new Date())
    if (reset ? record.status !== 'approved' : record.status !== 'pending' && !expired) throw failure(409, 'สถานะบัญชีไม่รองรับการดำเนินการนี้')
    if (!mail?.canSend(email)) throw failure(503, 'ยังไม่ได้เปิดการส่งอีเมลให้ผู้รับทดสอบรายนี้')
    const lease = randomUUID()
    const claimed = await accounts.updateMany({
      where: {
        email, status: record.status, revision: record.revision, onboardingRequired: record.onboardingRequired,
        OR: [{ mailLease: '' }, { mailClaimedAt: { lte: dateAfter(-mailLeaseAge) } }],
      },
      data: { mailLease: lease, mailClaimedAt: new Date(), approvalMail: 'sending' },
    })
    if (!claimed.count) throw failure(409, 'กำลังจัดการคำขอนี้อยู่')
    try {
      const temporary = randomBytes(24).toString('base64url')
      const encrypted = await limitedHash(() => passwordHash(temporary))
      await mail.send({ email, password: temporary, origin: options.publicOrigin ?? origin, purpose: reset ? 'adminReset' : 'approval' })
      await client.$transaction(async db => {
        const updated = await db.backofficeAccount.updateMany({
          where: { email, mailLease: lease, revision: record.revision, onboardingRequired: record.onboardingRequired },
          data: {
            status: 'approved', role: expired || reset ? record.role : role, passwordHash: encrypted, onboardingRequired: true,
            temporaryUntil: dateAfter(tempAge), approvalMail: 'sent', mailLease: '', mailClaimedAt: null, revision: { increment: 1 },
          },
        })
        if (!updated.count) throw failure(409, 'คำขอถูกเปลี่ยนแล้ว กรุณาเปิดรายการอีกครั้ง')
        await db.backofficeAccessSession.deleteMany({ where: { email } })
        await audit(db, owner, reset ? 'reset' : 'approve', email)
      })
    } catch (error) {
      await accounts.updateMany({
        where: { email, mailLease: lease },
        data: { approvalMail: 'failed', mailLease: '', mailClaimedAt: null },
      })
      if (error instanceof Error && 'status' in error && typeof error.status === 'number') throw error
      throw failure(502, 'ส่งอีเมลไม่สำเร็จ กรุณาลองอีกครั้ง')
    }
  }

  async function handle({ req, res, url, origin, send, bodyOf }: AuthRequest) {
    const method = req.method
    const path = url.pathname
    const ip = req.socket.remoteAddress || 'loopback'
    if (path === '/api/session' && method === 'GET') {
      send(200, sessionInfo(await current(req)))
      return true
    }
    if (method === 'GET' && (path === '/api/admin/auth/google' || path === googleRequestPath)) {
      throttle('google:' + ip, 40)
      if (!google) throw failure(503, 'Google ยังไม่ได้ตั้งค่าสำหรับการทดสอบ')
      for (const [key, entry] of state) if (entry.until <= Date.now()) state.delete(key)
      if (state.size >= 1000) throw failure(429, 'กรุณารอสักครู่แล้วลองใหม่')
      const ticket = token()
      const flow = {
        browser: token(), nonce: token(), verifier: token(), until: Date.now() + 10 * 60_000,
        requestAccess: path === googleRequestPath,
      }
      state.set(ticket, flow)
      sendCookie(res, oauthCookie, flow.browser, 10 * 60_000, origin)
      res.writeHead(302, { Location: google(origin).start(ticket, flow.nonce, flow.verifier) })
      res.end()
      return true
    }
    if (path === googleCallbackPath && method === 'GET') {
      const ticket = url.searchParams.get('state')
      const flow = ticket && state.get(ticket)
      const code = url.searchParams.get('code')
      let notice: GoogleNotice | undefined = googleNotices.loginFailed
      if (flow && cookie(req, oauthCookie) === flow.browser) {
        state.delete(ticket)
        sendCookie(res, oauthCookie, '', 0, origin)
        if (flow.requestAccess) notice = googleNotices.requestFailed
        if (google && code && flow.until > Date.now() && !url.searchParams.has('error')) {
          try {
            const identity = await google(origin).exchange(code, flow.nonce, flow.verifier)
            const email = emailText(identity.email)
            if (!identity.subject || !identity.authoritative || !validEmail(email)) throw invalid(403)
            if (flow.requestAccess) {
              throttle('request:' + ip, 35)
              await requestAccount(email)
              notice = googleNotices.requestSent
            } else {
              notice = await signInWithGoogle(req, res, email, identity.subject, origin)
            }
          } catch {
            // Show the message for this flow without exposing provider or database errors.
          }
        }
      }
      const destination = notice ? '/?auth=' + notice + (notice === googleNotices.loginFailed ? '' : '#request') : '/'
      res.writeHead(303, { Location: destination })
      res.end()
      return true
    }
    if (path === '/api/account/request' && method === 'POST') {
      throttle('request:' + ip, 35)
      const email = emailText((await bodyOf(req))?.email)
      if (!validEmail(email)) throw failure(422, 'กรุณากรอกอีเมลให้ถูกต้อง')
      await requestAccount(email)
      send(202, { accepted: true })
      return true
    }
    if (path === '/api/account/login' && method === 'POST') {
      throttle('login:' + ip, 60)
      const body = await bodyOf(req)
      const email = emailText(body?.email)
      const password = body?.password
      if (!validEmail(email) || typeof password !== 'string' || !password.length || password.length > accountPasswordMax) throw invalid(401)
      throttle('login-email:' + email, 10)
      const stored = await accounts.findUnique({ where: { email } })
      const ok = await limitedHash(() => matches(password, stored?.passwordHash))
      const account = ok ? await active(stored) : null
      if (!account || (account.onboardingRequired && (!account.temporaryUntil || account.temporaryUntil <= new Date()))) throw invalid(401)
      await issue(req, res, account, origin)
      send(200, sessionInfo(account))
      return true
    }
    if (path === '/api/account/logout' && method === 'POST') {
      const raw = cookie(req, sessionCookie)
      if (raw) await sessions.deleteMany({ where: { digest: hash(raw) } })
      sendCookie(res, sessionCookie, '', 0, origin)
      send(204, null)
      return true
    }
    if (path === '/api/account/forgot-password' && method === 'POST') {
      throttle('recovery:' + ip, 40, recoveryAge)
      const email = emailText((await bodyOf(req))?.email)
      if (!validEmail(email)) throw failure(422, 'กรุณากรอกอีเมลให้ถูกต้อง')
      queueRecovery(email, origin)
      send(202, { accepted: true })
      return true
    }
    if (path === '/api/account/reset-password' && method === 'POST') {
      throttle('recovery-confirm:' + ip, 40)
      await completeRecovery(await bodyOf(req))
      sendCookie(res, sessionCookie, '', 0, origin)
      send(200, { ok: true })
      return true
    }
    if (path === '/api/account/setup' && method === 'POST') {
      throttle('setup:' + ip, 45)
      const account = await current(req)
      if (!account) throw invalid(401)
      if (!account.onboardingRequired) throw failure(409, 'บัญชีตั้งค่าเรียบร้อยแล้ว')
      const body = await bodyOf(req)
      const firstName = cleanName(body?.firstName)
      const lastName = cleanName(body?.lastName)
      const password = body?.password
      if (!validName(firstName) || !validName(lastName)) throw failure(422, 'กรุณากรอกชื่อและนามสกุล ช่องละไม่เกิน 80 ตัวอักษร')
      if (!validPassword(password, accountPasswordMin)) {
        throw failure(422, `ตั้งรหัสผ่านใหม่ความยาว ${accountPasswordMin}–${accountPasswordMax} ตัวอักษร`)
      }
      const nextHash = await limitedHash(async () => {
        if (await matches(password, account.passwordHash)) throw failure(422, 'รหัสผ่านใหม่ต้องต่างจากรหัสผ่านชั่วคราว')
        return passwordHash(password)
      })
      const updated = await accounts.updateMany({
        where: { email: account.email, revision: account.revision, onboardingRequired: true, status: 'approved' },
        data: {
          firstName, lastName, passwordHash: nextHash, temporaryUntil: null,
          onboardingRequired: false, mailLease: '', mailClaimedAt: null, revision: { increment: 1 },
        },
      })
      if (!updated.count) throw failure(409, 'บัญชีถูกเปลี่ยนแล้ว กรุณาเข้าสู่ระบบอีกครั้ง')
      const ready = { ...account, firstName, lastName, onboardingRequired: false, revision: account.revision + 1 }
      await issue(req, res, ready, origin)
      send(200, sessionInfo(ready))
      return true
    }
    if (path === '/api/account/requests' && (method === 'GET' || method === 'POST')) {
      const account = await current(req)
      if (!account) throw invalid(401)
      if (account.onboardingRequired || account.email !== owner || account.role !== 'admin') throw invalid(403)
      if (method === 'POST') {
        const body = await bodyOf(req)
        await approve(emailText(body?.email), body?.role, origin)
        send(200, { approved: true })
      } else {
        const page = Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1))
        const where = { email: { not: owner }, ...(url.searchParams.get('status') === 'pending' && { status: 'pending' }) }
        const [rows, total] = await Promise.all([
          accounts.findMany({ where, orderBy: [{ requestedAt: 'desc' }, { email: 'asc' }], skip: (page - 1) * 30, take: 30, select: {
            email: true, status: true, role: true, requestedAt: true, firstName: true, lastName: true, approvalMail: true,
            onboardingRequired: true, temporaryUntil: true, mailClaimedAt: true,
          } }),
          accounts.count({ where }),
        ])
        send(200, { page, total, rows: rows.map(({ temporaryUntil, mailClaimedAt, ...row }) => ({
          ...row, mailAllowed: !!mail?.canSend(row.email),
          canRetry: row.approvalMail !== 'sending' || !mailClaimedAt || mailClaimedAt <= dateAfter(-mailLeaseAge),
          expired: row.onboardingRequired && row.status === 'approved' && (!temporaryUntil || temporaryUntil <= new Date()),
        })) })
      }
      return true
    }
    return false
  }
  return {
    current, handle, owner, personnelFor, activeSessions, mailAllowed: (email: string) => !!mail?.canSend(email),
    recoveryAllowed: (email: string) => !!mail?.sendRecovery && mail.canSend(email),
    resetPassword: (email: string, origin: string) => {
      throttle('reset:' + email, 5)
      return approve(email, 'viewer', origin, true)
    },
    securityPolicy: { passwordMin: accountPasswordMin, passwordMax: accountPasswordMax, sessionHours: maxAge / HOUR, temporaryHours: tempAge / HOUR, mailConfigured: !!mail, googleConfigured: !!google },
  }
}

