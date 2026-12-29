import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library'
import { createTransport } from 'nodemailer'
import { googleCallbackPath, type AuthOptions, type GoogleProvider, type MailProvider } from './auth.ts'
import { accountEmail } from './account-email.ts'

function googleProvider(clientId: string, clientSecret: string, origin: string): GoogleProvider {
  const client = new OAuth2Client({ clientId, clientSecret, redirectUri: origin + googleCallbackPath })

  return {
    start(state, nonce, verifier) {
      return client.generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        state,
        nonce,
        prompt: 'select_account',
        code_challenge_method: CodeChallengeMethod.S256,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      })
    },
    async exchange(code, nonce, verifier) {
      const { tokens } = await client.getToken({ code, codeVerifier: verifier })
      if (!tokens.id_token) throw new Error('Missing Google identity')
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId })
      const claims = ticket.getPayload()
      if (!claims?.sub || !claims.email || claims.email_verified !== true || claims.nonce !== nonce) {
        throw new Error('Unverified Google identity')
      }
      const email = claims.email.toLowerCase()
      return {
        subject: claims.sub,
        email,
        name: claims.name ?? email,
        authoritative: email.endsWith('@gmail.com') || Boolean(claims.hd),
      }
    },
  }
}

function googleCredentials(env: NodeJS.ProcessEnv) {
  for (const prefix of ['MEPT_GOOGLE', 'AUTH_GOOGLE']) {
    const id = env[prefix + '_ID']?.trim()
    const secret = env[prefix + '_SECRET']?.trim()
    if (id && secret) return { id, secret }
  }
  return null
}

function googleFileCredentials(file?: string | URL) {
  if (!file) return null
  try {
    return googleCredentials(parseEnv(readFileSync(file, 'utf8')))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
}

export function configuredAuth(env = process.env, { googleEnvFile }: { googleEnvFile?: string | URL } = {}): AuthOptions {
  const credentials = googleCredentials(env) ?? googleFileCredentials(googleEnvFile)
  const google: AuthOptions['google'] = credentials
    ? origin => googleProvider(credentials.id, credentials.secret, origin)
    : null
  let mail: MailProvider | null = null
  const configuredOrigin = env.MEPT_PUBLIC_ORIGIN?.trim()
  let publicOrigin: string | undefined
  if (configuredOrigin) {
    const url = new URL(configuredOrigin)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('MEPT_PUBLIC_ORIGIN ต้องเป็น HTTPS origin ของหลังบ้าน')
    }
    publicOrigin = url.origin
  }
  const allowed = new Set((env.MEPT_MAIL_TEST_TO || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))
  const allAccounts = env.MEPT_MAIL_ALL_ACCOUNTS === '1'
  const user = env.MEPT_SMTP_USER
  if ((allowed.size || allAccounts) && env.MEPT_SMTP_HOST && user && env.MEPT_SMTP_PASS) {
    const port = Number(env.MEPT_SMTP_PORT || 587)
    const transport = createTransport({
      host: env.MEPT_SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      auth: { user, pass: env.MEPT_SMTP_PASS },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 20000,
    })
    const deliver = async (email: string, content: ReturnType<typeof accountEmail>) => {
      const delivery = await transport.sendMail({
        from: { name: 'ME PROMPT TEC', address: env.MEPT_SMTP_FROM || user }, to: email, ...content,
        disableFileAccess: true, disableUrlAccess: true,
      })
      if (!delivery.accepted.includes(email)) throw new Error('Recipient not accepted')
    }
    mail = {
      canSend: email => allAccounts || allowed.has(email),
      send({ email, password, origin, purpose }) {
        return deliver(email, accountEmail({
          title: purpose === 'approval' ? 'คำขอเข้าหลังบ้านได้รับอนุมัติ' : 'รหัสผ่านชั่วคราวสำหรับบัญชีของคุณ',
          message: 'ใช้กับอีเมลที่ได้รับข้อความนี้เพื่อเข้าสู่ระบบหลังบ้าน', secret: password,
          action: { label: 'เข้าสู่ระบบหลังบ้าน', href: origin + '/#login' },
          detail: 'รหัสผ่านชั่วคราวมีอายุ 24 ชั่วโมง ระบบจะให้ตั้งรหัสผ่านใหม่เมื่อเข้าสู่ระบบ',
        }))
      },
      sendRecovery({ email, link, minutes }) {
        return deliver(email, accountEmail({
          title: 'ตั้งรหัสผ่านใหม่', message: 'ใช้ลิงก์ด้านล่างเพื่อยืนยันอีเมลและตั้งรหัสผ่านใหม่สำหรับบัญชีหลังบ้านของคุณ',
          action: { label: 'ตั้งรหัสผ่านใหม่', href: link },
          detail: `ลิงก์ใช้ได้ครั้งเดียวและหมดอายุใน ${minutes} นาที หากคุณไม่ได้ขอเปลี่ยนรหัสผ่าน ให้ละเว้นอีเมลนี้`,
        }))
      },
      sendPasswordChanged(email) {
        return deliver(email, accountEmail({
          title: 'เปลี่ยนรหัสผ่านสำเร็จ', message: 'บัญชีหลังบ้านของคุณตั้งรหัสผ่านใหม่แล้ว ระบบได้ออกจากเซสชันเดิมทุกอุปกรณ์',
          detail: 'หากคุณไม่ได้ดำเนินการ โปรดติดต่อผู้ดูแลระบบ',
        }))
      },
    }
  }
  return { ownerEmail: env.ADMIN_EMAIL, ownerTemporaryPassword: env.MEPT_OWNER_TEMP_PASSWORD, publicOrigin, google, mail }
}
