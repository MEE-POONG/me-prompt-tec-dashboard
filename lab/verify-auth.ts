import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { startDatabase } from './database.ts'
import { startApp } from './server.ts'
import { configuredAuth } from './auth-providers.ts'
import type { AuthOptions } from './auth.ts'
import type { RecordData } from './ui/contracts.ts'

test('Google URL uses the exact local callback, PKCE and OpenID scope', () => {
  const origin = 'http://127.0.0.1:4338'
  const config = configuredAuth({ MEPT_GOOGLE_ID: 'test-client', MEPT_GOOGLE_SECRET: 'test-secret' })
  assert.ok(config.google)
  const url = new URL(config.google(origin).start('test-state', 'test-nonce', 'test-verifier'))
  assert.equal(url.hostname, 'accounts.google.com')
  assert.equal(url.searchParams.get('redirect_uri'), origin + '/api/auth/google/callback')
  assert.equal(url.searchParams.get('state'), 'test-state')
  assert.equal(url.searchParams.get('nonce'), 'test-nonce')
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.ok((url.searchParams.get('scope') ?? '').split(' ').includes('openid'))
})

test('Google credentials support the existing AUTH names and prefer a complete pair', () => {
  const origin = 'http://127.0.0.1:4338'
  const auth = { AUTH_GOOGLE_ID: 'existing-client', AUTH_GOOGLE_SECRET: 'existing-secret' }
  const clientId = (env: NodeJS.ProcessEnv) => new URL(configuredAuth(env).google!(origin).start('state', 'nonce', 'verifier'))
    .searchParams.get('client_id')

  assert.equal(clientId(auth), 'existing-client')
  assert.equal(clientId({ ...auth, MEPT_GOOGLE_ID: 'partial-client' }), 'existing-client')
  assert.equal(clientId({ ...auth, MEPT_GOOGLE_ID: 'lab-client', MEPT_GOOGLE_SECRET: 'lab-secret' }), 'lab-client')
  assert.equal(configuredAuth({ AUTH_GOOGLE_ID: 'client', MEPT_GOOGLE_SECRET: 'unrelated-secret' }).google, null)
})

test('local .env supplies Google credentials without importing unrelated settings', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'mept-google-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const googleEnvFile = join(directory, '.env')
  const origin = 'http://127.0.0.1:4338'

  assert.equal(configuredAuth({}, { googleEnvFile }).google, null)
  await writeFile(googleEnvFile, 'AUTH_GOOGLE_ID="file-client"\nAUTH_GOOGLE_SECRET=file-secret\nADMIN_EMAIL=file@example.test\n')
  const config = configuredAuth({}, { googleEnvFile })
  const clientId = (provider: AuthOptions['google']) => {
    assert.ok(provider)
    return new URL(provider(origin).start('state', 'nonce', 'verifier')).searchParams.get('client_id')
  }
  assert.equal(clientId(config.google), 'file-client')
  assert.equal(config.ownerEmail, undefined)
  assert.equal(clientId(configuredAuth({ AUTH_GOOGLE_ID: 'shell-client', AUTH_GOOGLE_SECRET: 'shell-secret' }, { googleEnvFile }).google), 'shell-client')
  await writeFile(googleEnvFile, 'AUTH_GOOGLE_SECRET=file-secret\n')
  assert.equal(configuredAuth({ AUTH_GOOGLE_ID: 'shell-client' }, { googleEnvFile }).google, null)
})

test('account lifecycle uses MongoDB and blocks data until first-time setup completes', async t => {
  const database = await startDatabase()
  let app: Awaited<ReturnType<typeof startApp>> | undefined
  t.after(async () => { try { if (app) await app.stop() } finally { await database.stop() } })
  const owner = 'owner@example.test'
  const applicant = 'member@example.test'
  const googleApplicant = 'google-user@example.test'
  const expiredApplicant = 'expired@example.test'
  const mailFailure = 'retry@example.test'
  const blockedMail = 'blocked@example.test'
  const password = 'Example-test-long-password'
  const ownerTemp = 'Example-bootstrap-password'
  const deliveries = new Map<string, string>()
  let rejects = true
  let inFlight: Promise<void> | undefined
  let release!: () => void
  let observeSend!: () => void
  const codes = new Map([
    ['owner', { email: owner, subject: 'owner-1', authoritative: true }],
    ['owner-other-sub', { email: owner, subject: 'owner-2', authoritative: true }],
    ['member', { email: googleApplicant, subject: 'member-1', authoritative: true }],
    ['third-party', { email: googleApplicant, subject: 'member-1', authoritative: false }],
    ['outsider', { email: 'outside@example.test', subject: 'none-1', authoritative: true }],
  ])
  const server = app = await startApp(database, { authOptions: {
    ownerEmail: owner, ownerTemporaryPassword: ownerTemp,
    mail: {
      canSend: email => email.endsWith('@example.test') && email !== blockedMail,
      async send({ email, password }) {
        if (email === mailFailure && rejects) throw Error('simulated failure')
        if (email === applicant && inFlight) { observeSend(); await inFlight }
        deliveries.set(email, password)
      },
    },
    google(origin) {
      const provider = configuredAuth({ AUTH_GOOGLE_ID: 'test-client', AUTH_GOOGLE_SECRET: 'test-secret' }).google!(origin)
      return {
        start(state, nonce, verifier) {
          assert.match(nonce, /^[\w-]{43}$/)
          assert.match(verifier, /^[\w-]{43}$/)
          return provider.start(state, nonce, verifier)
        },
        async exchange(code) {
          const identity = codes.get(code)
          if (!identity) throw Error('simulated invalid token')
          return identity
        },
      }
    },
  } })

  function client() {
    const jar = new Map<string, string>()
    async function call(path: string, method = 'GET', data?: unknown, expected = 200, headers: Record<string, string> = {}) {
      const response = await fetch(server.url + path, { redirect: 'manual', method, headers: {
        Cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
        ...(method !== 'GET' && { 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' }), ...headers,
      }, body: data === undefined ? undefined : JSON.stringify(data) })
      for (const part of response.headers.getSetCookie()) {
        const [name, value] = part.split(';')[0].split('=')
        if (value) jar.set(name, value)
        else jar.delete(name)
      }
      assert.equal(response.status, expected, method + ' ' + path)
      if ([302, 303].includes(response.status)) return response.headers.get('location')
      if (response.status !== 204) return response.json()
    }
    return { call, jar }
  }
  async function callback(browser: ReturnType<typeof client>, ticket: string, code: string) {
    return browser.call('/api/auth/google/callback?code=' + code + '&state=' + ticket, 'GET', undefined, 303)
  }
  async function begin(browser: ReturnType<typeof client>) {
    const url = new URL(await browser.call('/api/admin/auth/google', 'GET', undefined, 302))
    assert.equal(url.hostname, 'accounts.google.com')
    assert.equal(url.searchParams.get('redirect_uri'), server.url + '/api/auth/google/callback')
    const state = url.searchParams.get('state')
    assert.ok(state)
    return state
  }
  async function google(browser: ReturnType<typeof client>, code: string) { return callback(browser, await begin(browser), code) }
  const signup = (browser: ReturnType<typeof client>, email: string) => browser.call('/api/account/request', 'POST', { email }, 202)
  const onboard = (browser: ReturnType<typeof client>, firstName = 'ทีม', lastName = 'ทดสอบ') => browser.call('/api/account/setup', 'POST', { firstName, lastName, password })
  const admin = client()
  const pending = client()
  const emailMember = client()
  const googleMember = client()

  await t.test('anonymous requests cannot select a role or read the catalog', async () => {
    await pending.call('/api/catalog', 'GET', undefined, 401)
    await pending.call('/api/session', 'POST', { role: 'admin' }, 401)
    await pending.call('/api/account/request', 'POST', { email: applicant }, 403, { Origin: 'https://other.example.test' })
    await signup(pending, applicant.toUpperCase())
    await signup(pending, applicant)
    await signup(pending, owner)
    assert.equal(deliveries.size, 0)
    assert.equal(await database.client.backofficeAccount.count({ where: { email: applicant } }), 1)
    await pending.call('/api/account/login', 'POST', { email: applicant, password }, 401)
    await pending.call('/api/account/requests', 'GET', undefined, 401)
  })
  await t.test('administrator Google and temporary password both require setup and cannot be forged or replayed', async () => {
    const byPassword = client()
    assert.equal((await byPassword.call('/api/account/login', 'POST', { email: owner, password: ownerTemp })).onboarding, true)
    await byPassword.call('/api/overview', 'GET', undefined, 403)
    const ticket = await begin(admin)
    assert.equal(await callback(pending, ticket, 'owner'), '/?auth=google')
    assert.equal(await callback(admin, ticket, 'owner'), '/')
    assert.equal(await callback(admin, ticket, 'owner'), '/?auth=google')
    await admin.call('/api/account/requests', 'GET', undefined, 403)
    await admin.call('/api/account/setup', 'POST', { firstName: 'a', lastName: '', password }, 422)
    await admin.call('/api/account/setup', 'POST', { firstName: 'a', lastName: 'b', password: ownerTemp }, 422)
    assert.equal((await onboard(admin, 'ผู้ดูแล', 'ทดสอบ')).role, 'admin')
    await byPassword.call('/api/catalog', 'GET', undefined, 401)
    await byPassword.call('/api/account/login', 'POST', { email: owner, password: ownerTemp }, 401)
    assert.equal(await google(client(), 'owner-other-sub'), '/?auth=google')
    await admin.call('/api/records/AdminSession', 'GET', undefined, 404)
  })
  await t.test('approval only sends to allowed recipients and supports retry without premature access', async () => {
    const approve = (email: string, expected = 200, role = 'viewer') => admin.call('/api/account/requests', 'POST', { email, role }, expected)
    await signup(pending, blockedMail)
    await signup(pending, mailFailure)
    await approve(applicant, 422, 'admin')
    await approve(blockedMail, 503)
    await approve(mailFailure, 502)
    assert.equal((await database.client.backofficeAccount.findUnique({ where: { email: mailFailure } }))?.status, 'pending')
    rejects = false
    await approve(mailFailure)
    const waiting = new Promise<void>(resolve => { observeSend = resolve })
    inFlight = new Promise<void>(resolve => { release = resolve })
    const first = approve(applicant)
    await waiting
    try {
      await approve(applicant, 409)
      assert.equal((await database.client.backofficeAccount.findUnique({ where: { email: applicant } }))?.status, 'pending')
    } finally { release() }
    await first
    await approve(applicant, 409)
    assert.equal(deliveries.has(blockedMail), false)
    assert.equal(deliveries.has(applicant), true)
    const list = await admin.call('/api/account/requests')
    assert.ok(list.rows.every((row: RecordData) => !row.passwordHash && !row.googleSub))
  })
  await t.test('member password first login, account setup, stale session and logout', async () => {
    const temporary = deliveries.get(applicant)
    assert.equal((await emailMember.call('/api/account/login', 'POST', { email: applicant, password: temporary })).onboarding, true)
    const old = emailMember.jar.get('meptAccount')
    await emailMember.call('/api/catalog', 'GET', undefined, 403)
    assert.equal((await onboard(emailMember)).role, 'viewer')
    assert.notEqual(emailMember.jar.get('meptAccount'), old)
    await emailMember.call('/api/account/requests', 'GET', undefined, 403)
    await emailMember.call('/api/records/Project')
    await emailMember.call('/api/records/Project', 'POST', { title: 'unauthorized', slug: 'x' }, 403)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password: temporary }, 401)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password })
    const current = emailMember.jar.get('meptAccount')
    await emailMember.call('/api/account/logout', 'POST', undefined, 204)
    await emailMember.call('/api/overview', 'GET', undefined, 401, { Cookie: 'meptAccount=' + current })
  })
  await t.test('Google works for approved members only and respects first-login and permissions', async () => {
    await signup(pending, googleApplicant)
    assert.equal(await google(googleMember, 'member'), '/?auth=google')
    assert.equal(await google(googleMember, 'outsider'), '/?auth=google')
    await googleMember.call('/api/catalog', 'GET', undefined, 401)
    await admin.call('/api/account/requests', 'POST', { email: googleApplicant, role: 'editor' })
    assert.equal(await google(googleMember, 'third-party'), '/?auth=google')
    assert.equal(await google(googleMember, 'member'), '/')
    assert.equal((await googleMember.call('/api/session')).onboarding, true)
    await googleMember.call('/api/overview', 'GET', undefined, 403)
    assert.equal((await onboard(googleMember)).role, 'editor')
    const nextVisit = client()
    assert.equal(await google(nextVisit, 'member'), '/')
    assert.equal((await nextVisit.call('/api/session')).onboarding, false)
    await nextVisit.call('/api/records/Project', 'POST', { slug: 'editor-test', title: 'จัดการเนื้อหา' }, 201)
  })
  await t.test('expired temporary password is rejected and resend rotates it', async () => {
    await signup(pending, expiredApplicant)
    const input = { email: expiredApplicant, role: 'viewer' }
    await admin.call('/api/account/requests', 'POST', input)
    const prior = deliveries.get(expiredApplicant)
    await database.client.backofficeAccount.update({ where: { email: expiredApplicant }, data: { temporaryUntil: new Date(0) } })
    await pending.call('/api/account/login', 'POST', { email: expiredApplicant, password: prior }, 401)
    await admin.call('/api/account/requests', 'POST', input)
    assert.notEqual(deliveries.get(expiredApplicant), prior)
    assert.equal((await pending.call('/api/account/login', 'POST', { email: expiredApplicant, password: deliveries.get(expiredApplicant) })).onboarding, true)
  })
})
