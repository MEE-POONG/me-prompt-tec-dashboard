import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library'
import { createTransport } from 'nodemailer'
import { googleCallbackPath, type AuthOptions, type GoogleProvider, type MailProvider } from './auth.ts'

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
  const allowed = new Set((env.MEPT_MAIL_TEST_TO || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))
  const user = env.MEPT_SMTP_USER
  if (allowed.size && env.MEPT_SMTP_HOST && user && env.MEPT_SMTP_PASS) {
    const port = Number(env.MEPT_SMTP_PORT || 587)
    const transport = createTransport({
      host: env.MEPT_SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      auth: { user, pass: env.MEPT_SMTP_PASS },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 20000,
    })
    mail = {
      canSend: email => allowed.has(email),
      async send({ email, password, origin }) {
        const delivery = await transport.sendMail({
          from: { name: 'ME PROMPT TEC', address: env.MEPT_SMTP_FROM || user },
          to: email,
          subject: 'ME PROMPT TEC · คำขอเข้าหลังบ้านได้รับอนุมัติ',
          text: [
            'คำขอเข้าหลังบ้านของคุณได้รับอนุมัติแล้ว',
            'เข้าสู่ระบบด้วยอีเมลนี้และรหัสผ่านชั่วคราวด้านล่าง',
            password,
            'รหัสมีอายุ 24 ชั่วโมง กรุณาตั้งรหัสผ่านใหม่และกรอกชื่อ–นามสกุลเมื่อเข้าครั้งแรก',
            origin,
          ].join('\n\n'),
          disableFileAccess: true, disableUrlAccess: true,
        })
        if (!delivery.accepted.includes(email)) throw new Error('Recipient not accepted')
      },
    }
  }
  return { ownerEmail: env.ADMIN_EMAIL, ownerTemporaryPassword: env.MEPT_OWNER_TEMP_PASSWORD, google, mail }
}
