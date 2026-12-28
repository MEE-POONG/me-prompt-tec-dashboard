import { createHash } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { createTransport } from 'nodemailer'

function googleProvider(clientId, clientSecret, origin) {
  const redirectUri = new URL('/api/admin/auth/google/callback', origin).href
  const client = new OAuth2Client(clientId, clientSecret, redirectUri)
  return {
    start(state, nonce, verifier) {
      return client.generateAuthUrl({
        scope: ['openid', 'email'], state, nonce,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      })
    },
    async exchange(code, nonce, verifier) {
      const { tokens } = await client.getToken({ code, codeVerifier: verifier })
      if (!tokens.id_token) throw new Error('Google did not return an ID token')
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId })
      const claims = ticket.getPayload()
      if (!claims || claims.nonce !== nonce || claims.email_verified !== true || !claims.email || !claims.sub) {
        throw new Error('Invalid Google identity')
      }
      return {
        email: claims.email,
        subject: claims.sub,
        authoritative: claims.email.toLowerCase().endsWith('@gmail.com') || Boolean(claims.hd),
      }
    },
  }
}

export function configuredAuth(env = process.env) {
  const google = env.MEPT_GOOGLE_ID && env.MEPT_GOOGLE_SECRET
    ? origin => googleProvider(env.MEPT_GOOGLE_ID, env.MEPT_GOOGLE_SECRET, origin)
    : null
  let mail = null
  const allowed = new Set((env.MEPT_MAIL_TEST_TO || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))
  if (allowed.size && env.MEPT_SMTP_HOST && env.MEPT_SMTP_USER && env.MEPT_SMTP_PASS) {
    const port = Number(env.MEPT_SMTP_PORT || 587)
    const transport = createTransport({
      host: env.MEPT_SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      auth: { user: env.MEPT_SMTP_USER, pass: env.MEPT_SMTP_PASS },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 20000,
    })
    mail = {
      canSend: email => allowed.has(email),
      async send({ email, password, origin }) {
        const delivery = await transport.sendMail({
          from: { name: 'ME PROMPT TEC', address: env.MEPT_SMTP_FROM || env.MEPT_SMTP_USER },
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
