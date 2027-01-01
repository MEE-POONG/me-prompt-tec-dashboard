import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import sharp from 'sharp'
import { defaultGeneral } from './ui/management-contracts.ts'
import { sampleRecords } from './ui/sample-records.ts'
import { test } from 'node:test'
import { startDatabase } from './database.ts'
import { startApp } from './server.ts'
import { configuredAuth } from './auth-providers.ts'
import { accountEmail } from './account-email.ts'
import type { AuthOptions } from './auth.ts'
import { maxFileBytes, type RecordData } from './ui/contracts.ts'

const pngAvatar = (background: string) => sharp({ create: { width: 480, height: 320, channels: 3, background } }).png().toBuffer()

test('Google URL uses the exact local callback, PKCE and OpenID scope', () => {
  const origin = 'http://127.0.0.1:10003'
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
  const origin = 'http://127.0.0.1:10003'
  const auth = { AUTH_GOOGLE_ID: 'existing-client', AUTH_GOOGLE_SECRET: 'existing-secret' }
  const clientId = (env: NodeJS.ProcessEnv) => new URL(configuredAuth(env).google!(origin).start('state', 'nonce', 'verifier'))
    .searchParams.get('client_id')

  assert.equal(clientId(auth), 'existing-client')
  assert.equal(clientId({ ...auth, MEPT_GOOGLE_ID: 'partial-client' }), 'existing-client')
  assert.equal(clientId({ ...auth, MEPT_GOOGLE_ID: 'lab-client', MEPT_GOOGLE_SECRET: 'lab-secret' }), 'lab-client')
  assert.equal(configuredAuth({ AUTH_GOOGLE_ID: 'client', MEPT_GOOGLE_SECRET: 'unrelated-secret' }).google, null)
})

test('backoffice mail contains a themed HTML and plain text version and accepts a canonical public origin', () => {
  const link = 'https://backoffice.example.test/#reset-password/dummy'
  const mail = accountEmail({ title: 'ตั้งรหัสผ่านใหม่', message: '<ตัวอย่าง>', detail: 'ใช้ได้ครั้งเดียว', action: { label: 'ตั้งรหัสผ่าน', href: link } })
  assert.match(mail.html, /href="https:\/\/backoffice.example.test\/#reset-password\/dummy"/)
  assert.match(mail.html, /&lt;ตัวอย่าง&gt;/)
  assert.match(mail.html, /bgcolor="#161c2f"/)
  assert.ok(mail.text.includes(link))
  assert.equal(configuredAuth({ MEPT_PUBLIC_ORIGIN: 'https://backoffice.example.test/' }).publicOrigin, 'https://backoffice.example.test')
  assert.throws(() => configuredAuth({ MEPT_PUBLIC_ORIGIN: 'https://backoffice.example.test/untrusted' }), /HTTPS origin/)
})

test('website edits and AI Express edits use their configured MongoDB databases', async t => {
  const temporary = await startDatabase()
  let database: Awaited<ReturnType<typeof startDatabase>> | undefined
  let app: Awaited<ReturnType<typeof startApp>> | undefined
  t.after(async () => {
    try { await app?.stop() }
    finally {
      try { await database?.stop() }
      finally { await temporary.stop() }
    }
  })
  const websiteUrl = temporary.url.replace('/mongoDBTEST', '/website_sync')
  const aiExpressUrl = temporary.url.replace('/mongoDBTEST', '/ai_express_sync')
  database = await startDatabase({ connectionUrl: temporary.url, websiteUrl, aiExpressUrl })
  await assert.rejects(startApp(database, { fixtureRoles: true }), /ต้องใช้บัญชีหลังบ้าน/)
  const email = 'website-sync@example.test'
  const password = 'Website-test-bootstrap'
  const server = app = await startApp(database, { authOptions: { ownerEmail: email, ownerTemporaryPassword: password } })
  let cookie = ''
  async function post(path: string, data: unknown, status: number) {
    const response = await fetch(server.url + path, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' },
      body: JSON.stringify(data),
    })
    const next = response.headers.getSetCookie().at(-1)?.split(';')[0]
    if (next) cookie = next
    assert.equal(response.status, status, path)
    return response.json()
  }
  await post('/api/account/login', { email, password }, 200)
  const session = await post('/api/account/setup', { firstName: 'Web', lastName: 'Editor', password: 'Editor-sync-2026' }, 200)
  assert.equal(session.dataSource, 'website')
  await post('/api/examples', {}, 404)
  await t.test('local examples cover every dashboard page and leave the website partner list empty', async () => {
    const get = async (path: string) => {
      const response = await fetch(server.url + path, { headers: { Cookie: cookie } })
      assert.equal(response.status, 200, path)
      return response.json()
    }
    const children = new Set(['ProjectImage', 'ProjectContributor', 'InternshipCohortMember'])
    const { models } = await get('/api/catalog') as { models: { name: string }[] }
    const pages = ['overview', 'website-settings', 'organization', 'profile', 'management-reports', 'management-users',
      'requests', 'management-settings', ...models.map(model => model.name).filter(name => !children.has(name))]
    assert.deepEqual(Object.keys(sampleRecords).sort(), pages.sort())
    for (const entries of Object.values(sampleRecords)) {
      assert.equal(new Set(entries.map(entry => entry.title)).size, 2)
      assert.ok(entries.every(entry => !('id' in entry) && entry.description && entry.detail))
    }
    assert.equal((await get('/api/records/Partner')).total, 0)
  })
  await post('/api/records/WebsiteContent', { key: 'story.start', th: 'ข้อมูลเว็บไซต์' }, 201)
  await post('/api/records/AiExpressSoftware', { title: 'Sync tool', repo: 'test/sync-tool', sequence: 1 }, 201)
  const dept = await post('/api/manage/departments', { name: 'Design' }, 200)
  await post('/api/manage/departments', { name: ' design ' }, 409)
  const pos = await post('/api/manage/positions', { departmentId: dept.id, name: 'Lead', grants: [] }, 200)
  await post('/api/manage/positions', { departmentId: dept.id, name: 'lead', grants: [] }, 409)
  await post('/api/records/Person', { slug: 'web-lead', displayName: 'Lead', positionId: pos.id }, 201)

  assert.equal(await database.authClient.backofficeAccount.count({ where: { email } }), 1)
  assert.equal(await database.client.backofficeAccount.count({ where: { email } }), 0)
  assert.equal(await database.authClient.backofficeDepartment.count({}), 0)
  assert.equal(await database.client.person.count({ where: { positionId: pos.id, isStaff: true } }), 1)
  assert.match(JSON.stringify(await database.client.$runCommandRaw({ count: 'website_content' })), /"n":1/)
  assert.match(JSON.stringify(await database.authClient.$runCommandRaw({ count: 'website_content' })), /"n":0/)
  assert.match(JSON.stringify(await database.aiExpressClient.$runCommandRaw({ count: 'ai_express_software' })), /"n":1/)
  assert.match(JSON.stringify(await database.client.$runCommandRaw({ count: 'ai_express_software' })), /"n":0/)
})

test('two backoffices share an existing owner and both content sources', async t => {
  const temporary = await startDatabase()
  const connections: Awaited<ReturnType<typeof startDatabase>>[] = []
  const apps: Awaited<ReturnType<typeof startApp>>[] = []
  t.after(async () => {
    try { await Promise.all(apps.map(app => app.stop())) }
    finally {
      try { await Promise.all(connections.map(connection => connection.stop())) }
      finally { await temporary.stop() }
    }
  })
  const websiteUrl = temporary.url.replace('/mongoDBTEST', '/shared_website')
  const aiExpressUrl = temporary.url.replace('/mongoDBTEST', '/shared_ai')
  await assert.rejects(startDatabase({ sharedAccounts: true }), /ต้องระบุ DATABASE_URL/)
  const first = await startDatabase({ sharedAccounts: true, websiteUrl, aiExpressUrl })
  connections.push(first)
  await first.client.$runCommandRaw({ createIndexes: 'website_content', indexes: [{ key: { th: 1 }, name: 'custom_website_index' }] })
  const owner = 'shared-owner@example.test'
  await assert.rejects(startApp(first, { authOptions: { ownerEmail: owner } }), /ฐานบัญชีกลางต้องมีผู้ดูแลสูงสุด/)
  assert.equal(await first.authClient.backofficeAccount.count({}), 0)
  await first.authClient.backofficeAccount.create({ data: {
    email: owner, role: 'admin', status: 'approved', googleSub: 'google:shared-subject',
    firstName: 'Shared', lastName: 'Owner', onboardingRequired: false,
  } })

  const second = await startDatabase({ sharedAccounts: true, websiteUrl, aiExpressUrl })
  connections.push(second)
  const websiteIndexes = await second.client.$runCommandRaw({ listIndexes: 'website_content' })
  assert.match(JSON.stringify(websiteIndexes), /custom_website_index/)
  await assert.rejects(startApp(second, { authOptions: { ownerEmail: 'other-owner@example.test' } }), /ตรงกับ ADMIN_EMAIL/)
  const authOptions: AuthOptions = {
    ownerEmail: owner,
    google: origin => ({
      ...configuredAuth({ MEPT_GOOGLE_ID: 'fixture-client', MEPT_GOOGLE_SECRET: 'fixture-secret' }).google!(origin),
      async exchange() { return { email: owner, subject: 'shared-subject', authoritative: true } },
    }),
  }
  const primary = await startApp(first, { authOptions })
  apps.push(primary)
  const colleague = await startApp(second, { authOptions })
  apps.push(colleague)

  async function signIn(app: typeof primary) {
    const begin = await fetch(app.url + '/api/admin/auth/google', { redirect: 'manual' })
    assert.equal(begin.status, 302)
    const state = new URL(begin.headers.get('location')!).searchParams.get('state')!
    const callback = await fetch(app.url + '/api/auth/google/callback?' + new URLSearchParams({ code: 'fixture', state }), {
      redirect: 'manual', headers: { Cookie: begin.headers.getSetCookie()[0].split(';')[0] },
    })
    assert.equal(callback.headers.get('location'), '/')
    const Cookie = callback.headers.getSetCookie().find(value => value.startsWith('meptAccount='))!.split(';')[0]
    const response = await fetch(app.url + '/api/session', { headers: { Cookie } })
    const session = await response.json()
    assert.equal(session.role, 'admin')
    assert.equal(session.onboarding, false)
    assert.equal(session.account.firstName, 'Shared')
    assert.equal(session.accountSource, 'shared')
    assert.equal(session.dataSource, 'website')
    return { Cookie }
  }
  const primarySession = await signIn(primary)
  const colleagueSession = await signIn(colleague)
  assert.notEqual(primarySession.Cookie, colleagueSession.Cookie)
  for (const [model, data, field, expected] of [
    ['WebsiteContent', { key: 'story.start', th: 'เว็บไซต์กลาง' }, 'th', 'เว็บไซต์กลาง'],
    ['AiExpressSoftware', { title: 'Shared tool', repo: 'test/shared-tool', sequence: 1 }, 'title', 'Shared tool'],
  ] as const) {
    const path = '/api/records/' + model
    const created = await fetch(primary.url + path, {
      method: 'POST', body: JSON.stringify(data),
      headers: { ...primarySession, 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' },
    })
    assert.equal(created.status, 201, model)
    const read = await fetch(colleague.url + path, { headers: colleagueSession })
    assert.equal(read.status, 200, model)
    const { rows } = await read.json()
    assert.deepEqual(rows.map((row: RecordData) => row[field]), [expected])
  }
  const profile = await fetch(primary.url + '/api/manage/me', { headers: primarySession }).then(response => response.json())
  assert.equal(profile.avatarUrl, null)
  const avatar = await pngAvatar('#6040af')
  const saved = await fetch(primary.url + '/api/manage/me', {
    method: 'PATCH', headers: { ...primarySession, 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' },
    body: JSON.stringify({ account: owner, revision: profile.revision, firstName: profile.firstName, lastName: profile.lastName,
      codingSkills: '', skills: '', avatar: avatar.toString('base64') }),
  })
  assert.equal(saved.status, 200)
  const avatarUrl = (await saved.json()).avatarUrl
  const sharedPhoto = await fetch(colleague.url + avatarUrl, { headers: colleagueSession })
  assert.equal(sharedPhoto.status, 200)
  assert.equal(sharedPhoto.headers.get('Content-Type'), 'image/webp')
  await sharedPhoto.arrayBuffer()
  assert.equal(await temporary.authClient.backofficeAccount.count({}), 0)
  assert.equal(await second.authClient.backofficeAccount.count({}), 1)
  assert.equal(await second.authClient.backofficeAccessSession.count({}), 2)
})

test('local .env supplies Google credentials without importing unrelated settings', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'mept-google-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const googleEnvFile = join(directory, '.env')
  const origin = 'http://127.0.0.1:10003'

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
  const outsideEmail = 'outside@example.test'
  const expiredApplicant = 'expired@example.test'
  const mailFailure = 'retry@example.test'
  const blockedMail = 'blocked@example.test'
  const password = 'Setup-Q8'
  const ownerTemp = 'Example-bootstrap-password'
  const deliveries = new Map<string, string>()
  const recoveryLinks = new Map<string, string[]>()
  const changed = new Set<string>()
  let rejects = true
  let inFlight: Promise<void> | undefined
  let release!: () => void
  let observeSend!: () => void
  const codes = new Map([
    ['owner', { email: owner, subject: 'owner-1', authoritative: true }],
    ['owner-other-sub', { email: owner, subject: 'owner-2', authoritative: true }],
    ['member', { email: googleApplicant, subject: 'member-1', authoritative: true }],
    ['third-party', { email: googleApplicant, subject: 'member-1', authoritative: false }],
    ['outsider', { email: outsideEmail, subject: 'none-1', authoritative: true }],
  ])
  const server: Awaited<ReturnType<typeof startApp>> = app = await startApp(database, { authOptions: {
    ownerEmail: owner, ownerTemporaryPassword: ownerTemp,
    mail: {
      canSend: email => email.endsWith('@example.test') && email !== blockedMail,
      async send({ email, password }) {
        if (email === mailFailure && rejects) throw Error('simulated failure')
        if (email === applicant && inFlight) { observeSend(); await inFlight }
        deliveries.set(email, password)
      },
      async sendRecovery({ email, link, minutes }) {
        assert.equal(minutes, 30)
        assert.equal(new URL(link).origin, server.url)
        recoveryLinks.set(email, [...(recoveryLinks.get(email) ?? []), link])
      },
      async sendPasswordChanged(email) { changed.add(email) },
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
  async function begin(browser: ReturnType<typeof client>, path = '/api/admin/auth/google') {
    const url = new URL(await browser.call(path, 'GET', undefined, 302))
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
    await admin.call('/api/account/setup', 'POST', { firstName: 'a', lastName: 'b', password: password.slice(1) }, 422)
    await admin.call('/api/account/setup', 'POST', { firstName: 'a', lastName: 'b', password: 'a'.repeat(129) }, 422)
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
    const outsider = client()
    assert.equal(await google(outsider, 'outsider'), '/?auth=google-request#request')
    await outsider.call('/api/catalog', 'GET', undefined, 401)
    assert.equal(await database.client.backofficeAccount.findUnique({ where: { email: outsideEmail } }), null)
    assert.equal(await google(outsider, 'invalid-token'), '/?auth=google')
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

  await t.test('an explicit Google access request creates one pending account without starting a session', async () => {
    const requester = client()
    const startRequest = () => begin(requester, '/api/account/request/google')
    const ticket = await startRequest()
    assert.equal(await callback(pending, ticket, 'outsider'), '/?auth=google')
    assert.equal(await callback(requester, ticket, 'invalid-token'), '/?auth=google-request-failed#request')
    assert.equal(await database.client.backofficeAccount.findUnique({ where: { email: outsideEmail } }), null)

    const applicationTicket = await startRequest()
    assert.equal(await callback(requester, applicationTicket, 'outsider'), '/?auth=google-request-sent#request')
    assert.equal(await callback(requester, applicationTicket, 'outsider'), '/?auth=google')
    await requester.call('/api/catalog', 'GET', undefined, 401)
    assert.equal(await google(requester, 'outsider'), '/?auth=google')
    assert.equal(await callback(requester, await startRequest(), 'outsider'), '/?auth=google-request-sent#request')
    assert.equal(await database.client.backofficeAccount.count({ where: { email: outsideEmail, status: 'pending' } }), 1)
    assert.equal(deliveries.has(outsideEmail), false)

    const queue = await admin.call('/api/account/requests?status=pending')
    assert.ok(queue.rows.some((row: RecordData) => row.email === outsideEmail && row.status === 'pending'))
    await admin.call('/api/account/requests', 'POST', { email: outsideEmail, role: 'viewer' })
    assert.equal(await google(requester, 'outsider'), '/')
    assert.equal((await requester.call('/api/session')).onboarding, true)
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

  await t.test('management restricts account controls and enforces custom permission profiles on direct requests', async () => {
    const staff = 'managed@example.test'
    await pending.call('/api/manage/users', 'GET', undefined, 403)
    await client().call('/api/manage/users', 'GET', undefined, 401)
    await googleMember.call('/api/manage/users', 'GET', undefined, 403)
    await admin.call('/api/manage/users', 'POST', { email: staff, firstName: 'Manage', lastName: 'Test' })
    await admin.call('/api/manage/users', 'POST', { email: staff }, 409)
    const invited = await admin.call('/api/manage/users?q=managed&status=pending')
    assert.equal(invited.rows.length, 1)
    assert.equal(invited.rows[0].email, staff)
    for (const secret of ['passwordHash', 'googleSub', 'mailLease']) assert.ok(!Object.hasOwn(invited.rows[0], secret))
    await admin.call('/api/account/requests', 'POST', { email: staff, role: 'editor' })
    const member = client()
    await member.call('/api/account/login', 'POST', { email: staff, password: deliveries.get(staff) })
    await onboard(member)
    assert.equal((await member.call('/api/catalog')).management.users, false)
    const forbidden = { name: 'Invalid', baseRole: 'viewer', grants: [{ resource: 'Project', actions: ['view', 'delete'] }] }
    await admin.call('/api/manage/profiles', 'POST', forbidden, 422)
    const profile = await admin.call('/api/manage/profiles', 'POST', {
      name: 'Project writer', baseRole: 'editor', grants: [
        { resource: 'Project', actions: ['view', 'create'] },
        { resource: 'Reports', actions: ['view'] },
      ],
    })
    const user = (await admin.call('/api/manage/users?q=managed')).rows[0]
    assert.ok(user.lastLoginAt)
    const input = { email: staff, revision: user.revision, role: 'editor', status: 'approved', permissionProfile: profile.id }
    await admin.call('/api/manage/users', 'PATCH', { ...input, role: 'admin' }, 422)
    await admin.call('/api/manage/users', 'PATCH', { ...input, email: owner }, 403)
    await admin.call('/api/manage/users', 'PATCH', input)
    await admin.call('/api/manage/users', 'PATCH', input, 409)
    await member.call('/api/catalog', 'GET', undefined, 401)
    await member.call('/api/account/login', 'POST', { email: staff, password })
    const catalog = await member.call('/api/catalog')
    assert.deepEqual(catalog.models.map((model: RecordData) => model.name), ['Project'])
    const emailQuery = '?email=' + encodeURIComponent(staff)
    await member.call('/api/manage/user' + emailQuery, 'GET', undefined, 403)
    await member.call('/api/manage/sessions' + emailQuery, 'GET', undefined, 403)
    const details = await admin.call('/api/manage/user' + emailQuery)
    assert.equal(details.email, staff)
    assert.equal(details.permissionProfileName, 'Project writer')
    assert.equal(details.personnelLinked, false)
    for (const secret of ['passwordHash', 'googleSub', 'mailLease']) assert.ok(!Object.hasOwn(details, secret))
    const current = await database.authClient.backofficeAccount.findUnique({ where: { email: staff } })
    assert.ok(current)
    for (const [digest, accountRevision, expiresAt, personnelStamp] of [
      ['expired-session-fixture', current.revision, new Date(0), null],
      ['old-revision-session-fixture', current.revision - 1, new Date(Date.now() + 60_000), null],
      ['old-personnel-session-fixture', current.revision, new Date(Date.now() + 60_000), 'old-stamp'],
    ] as const) {
      await database.authClient.backofficeAccessSession.create({ data: { digest, email: staff, accountRevision, expiresAt, personnelStamp } })
    }
    const sessionHistory = await admin.call('/api/manage/sessions' + emailQuery)
    assert.equal(sessionHistory.active.count, 1)
    assert.ok(sessionHistory.active.nextExpiry)
    assert.deepEqual(Object.keys(sessionHistory.active).sort(), ['count', 'nextExpiry'])
    assert.ok(sessionHistory.rows.length > 0)
    assert.ok(sessionHistory.rows.every((event: RecordData) => event.target === staff && event.action === 'login'))
    await member.call('/api/records/Person', 'GET', undefined, 403)
    await member.call('/api/records/Project', 'POST', { title: 'Blocked publication', slug: 'blocked-publication', publishedAt: '2025-01-10T00:00:00.000Z' }, 403)
    await member.call('/api/records/Project', 'POST', { title: 'Allowed draft', slug: 'allowed-draft' }, 201)
    const restricted = await member.call('/api/manage/reports?start=2025-01-09&end=2025-01-10&period=day')
    assert.deepEqual(restricted.series.map((row: RecordData) => row.id), ['Project'])
    await member.call('/api/manage/reports?format=csv', 'GET', undefined, 403)
    await member.call('/api/manage/security', 'GET', undefined, 403)
    await admin.call('/api/manage/profiles', 'PATCH', {
      ...profile, grants: [...profile.grants, { resource: 'Settings', actions: ['view', 'update'] }],
    })
    const notices = await member.call('/api/manage/notices')
    assert.ok(notices.rows.some((row: RecordData) => row.action === 'accountUpdate' && row.unread === true))
    await member.call('/api/manage/notices', 'POST', { seen: notices.rows[0].occurredAt })
    assert.ok((await member.call('/api/manage/notices')).rows.every((row: RecordData) => row.unread === false))
    await member.call('/api/manage/security')
    await admin.call('/api/manage/reset', 'POST', { email: owner }, 404)
    await admin.call('/api/manage/reset', 'POST', { email: staff })
    await member.call('/api/catalog', 'GET', undefined, 401)
    await member.call('/api/account/login', 'POST', { email: staff, password }, 401)
    const reset = await member.call('/api/account/login', 'POST', { email: staff, password: deliveries.get(staff) })
    assert.equal(reset.onboarding, true)
    await onboard(member)
    await admin.call('/api/manage/sessions', 'POST', { email: staff })
    await member.call('/api/catalog', 'GET', undefined, 401)
    const logs = await admin.call('/api/manage/audit?target=' + encodeURIComponent(staff))
    assert.ok(logs.rows.some((row: RecordData) => row.action === 'accountUpdate'))
    assert.ok(logs.rows.some((row: RecordData) => row.action === 'reset'))
    assert.ok(logs.rows.some((row: RecordData) => row.action === 'sessionRevoke'))
    const afterRevoke = await admin.call('/api/manage/sessions' + emailQuery)
    assert.deepEqual(afterRevoke.active, { count: 0, nextExpiry: null })
    assert.equal(afterRevoke.rows[0].action, 'sessionRevoke')
    const accountHistory = await admin.call('/api/manage/audit?scope=account&target=' + encodeURIComponent(staff))
    assert.ok(accountHistory.rows.some((row: RecordData) => row.action === 'accountUpdate'))
    assert.ok(accountHistory.rows.every((row: RecordData) => row.action !== 'login' && row.action !== 'sessionRevoke'))
  })

  await t.test('management settings persist and live reports compare, filter and export real records', async () => {
    const before = await admin.call('/api/manage/preferences')
    assert.equal(before.revision, 0)
    const saved = await admin.call('/api/manage/preferences', 'PATCH', {
      revision: 0, values: { theme: 'aurora', motion: 'reduced', density: 'compact', timeZone: 'Asia/Bangkok' },
    })
    assert.equal(saved.values.theme, 'aurora')
    assert.equal((await admin.call('/api/manage/preferences')).values.timeZone, 'Asia/Bangkok')
    await admin.call('/api/manage/preferences', 'PATCH', { revision: 0, values: {} }, 409)
    await admin.call('/api/manage/preferences', 'PATCH', { revision: 1, values: { timeZone: 'invalid' } }, 422)
    await admin.call('/api/manage/general', 'PATCH', { revision: 0, values: { ...defaultGeneral, social: [{ label: 'ME', href: 'https://example.test/team' }] } })
    assert.equal((await admin.call('/api/manage/general')).values.social[0].label, 'ME')
    await admin.call('/api/manage/general', 'PATCH', { revision: 1, values: { ...defaultGeneral, social: [{ label: 'Invalid', href: 'javascript:alert(1)' }] } }, 422)
    const security = await admin.call('/api/manage/security')
    assert.ok(security.sessions.every((row: RecordData) => Object.keys(row).join() === 'expiresAt'))
    for (const [slug, date] of [['report-now', '2025-01-10'], ['report-before', '2025-01-08']]) {
      await admin.call('/api/records/Project', 'POST', { slug, title: slug, publishedAt: date + 'T12:00:00.000Z' }, 201)
    }
    const range = '/api/manage/reports?start=2025-01-09&end=2025-01-10&period=day'
    const report = await admin.call(range)
    const projects = report.series.find((row: RecordData) => row.id === 'Project')
    assert.deepEqual(projects.buckets, [0, 1])
    assert.equal(projects.total, 1)
    assert.equal(projects.previous, 1)
    assert.ok(report.unavailable.includes('การเข้าชมเว็บไซต์'))
    await admin.call(range + '&format=print')
    await admin.call('/api/manage/reports?start=2025-02-30&end=2025-03-01', 'GET', undefined, 422)
    const headers = { Cookie: 'meptAccount=' + admin.jar.get('meptAccount') }
    const csv = await fetch(server.url + range + '&format=csv', { headers })
    assert.equal(csv.status, 200)
    assert.match(await csv.text(), /"1","1","0","1"/)
    const xlsx = await fetch(server.url + range + '&format=xlsx', { headers })
    assert.equal(xlsx.status, 200)
    const workbook = unzipSync(new Uint8Array(await xlsx.arrayBuffer()))
    assert.match(strFromU8(workbook['xl/workbook.xml']), /ME Reports/)
    assert.match(strFromU8(workbook['xl/worksheets/sheet1.xml']), /2025-01-10/)
  })

  await t.test('position permissions, protected personnel links, suspension and legacy staff work through the API', async t => {
    const department = await admin.call('/api/manage/departments', 'POST', { name: 'Product Design' })
    const otherDepartment = await admin.call('/api/manage/departments', 'POST', { name: 'Engineering' })
    await admin.call('/api/manage/departments', 'POST', { name: ' ＰＲＯＤＵＣＴ  design ' }, 409)
    const grants = [
      { resource: 'Person', actions: ['view', 'create', 'update'] }, { resource: 'WebsiteContent', actions: ['view', 'create', 'update'] },
      { resource: 'Settings', actions: ['view'] },
    ]
    const input = { name: 'Lead', departmentId: department.id, grants }
    const position = await admin.call('/api/manage/positions', 'POST', input)
    await admin.call('/api/manage/positions', 'POST', { ...input, name: ' lead ' }, 409)
    await admin.call('/api/manage/positions', 'POST', { ...input, departmentId: otherDepartment.id })
    const concurrent = await Promise.all(['Specialist', ' specialist '].map(name => fetch(server.url + '/api/manage/positions', {
      method: 'POST', headers: { Cookie: 'meptAccount=' + admin.jar.get('meptAccount'), 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' },
      body: JSON.stringify({ ...input, name }),
    })))
    assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409])
    await Promise.all(concurrent.map(response => response.json()))
    await admin.call('/api/manage/positions', 'POST', { ...input, name: 'Owner', grants: [{ resource: 'Users', actions: ['view', 'manage'] }] }, 422)
    await admin.call('/api/manage/departments', 'DELETE', { id: department.id, revision: 0 }, 409)

    await emailMember.call('/api/account/login', 'POST', { email: applicant, password })
    const beforeLink = emailMember.jar.get('meptAccount')
    const path = '/api/records/Person'
    const personnelForm = path + '?personnel=1'
    const details = { firstName: 'Design', lastName: 'Lead', type: 'employee', department: 'Design', position: 'Lead', startDate: '2026-01-01', status: 'active' }
    const submission = { submissionId: 'aa809d87-12fd-4f14-be12-717d6431be2d', details, positionId: position.id, accountEmail: applicant }
    const created = await admin.call(personnelForm, 'POST', submission, 201)
    const personPath = path + '/' + created.id
    const person = await admin.call(personPath)
    assert.equal(Object.hasOwn(person, 'personnelCode'), false)
    assert.equal(person.positionLabel, 'Product Design / Lead')
    assert.equal(person.isStaff, true)
    assert.equal(person.title, 'Lead')
    assert.equal(person.accountEmail, applicant)
    assert.deepEqual(await admin.call(personnelForm, 'POST', submission, 201), created)
    await admin.call(personnelForm, 'POST', { ...submission, submissionId: 'f87756da-0237-42d1-8dc1-f3a1dc2e83bd', details: { ...details, firstName: 'Rolled back' } }, 409)
    assert.equal((await admin.call(path + '?q=Rolled%20back')).total, 0)
    await admin.call(path, 'POST', { slug: 'invalid-link', displayName: 'Another', accountEmail: applicant }, 409)
    assert.equal((await admin.call(path + '?q=invalid-link')).total, 0)
    await admin.call(path + '/' + person.id, 'DELETE', undefined, 409)
    await admin.call('/api/manage/positions', 'DELETE', { id: position.id, revision: 0 }, 409)
    await emailMember.call('/api/catalog', 'GET', undefined, 401)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password })
    const memberCatalog = await emailMember.call('/api/catalog')
    assert.deepEqual(memberCatalog.models.map((row: RecordData) => row.name), ['WebsiteContent', 'Person'])
    assert.equal(memberCatalog.management.settingsWrite, false)
    await emailMember.call('/api/manage/general')
    await emailMember.call('/api/manage/preferences', 'PATCH', { revision: 0, values: {} }, 403)
    await emailMember.call('/api/manage/organization', 'GET', undefined, 403)
    await emailMember.call('/api/records/Project', 'GET', undefined, 403)
    await emailMember.call('/api/records/WebsiteContent', 'POST', { key: 'position.allowed', th: 'Granted' }, 201)
    const record = await emailMember.call(path + '/' + person.id)
    assert.equal(Object.hasOwn(record, 'accountEmail'), false)
    assert.equal(Object.hasOwn(record, 'personnelDetails'), false)
    await emailMember.call(personnelForm, 'POST', { ...submission, accountEmail: undefined }, 403)
    await emailMember.call(path + '/' + person.id, 'PATCH', { positionId: null }, 403)
    await emailMember.call(path + '/' + person.id, 'PATCH', { accountEmail: null }, 403)
    await emailMember.call(personPath + '?personnel=1', 'PATCH', { details, positionId: null }, 403)
    await emailMember.call(personPath + '?personnel=1', 'PATCH', { details, accountEmail: null }, 403)
    const saved = await emailMember.call(personPath + '?personnel=1', 'PATCH', { details: { ...details, position: 'Design Lead' } })
    assert.equal(saved.details.position, '')
    const afterEdit = await admin.call(personPath)
    assert.equal(afterEdit.title, 'Lead')
    assert.equal(afterEdit.positionLabel, 'Product Design / Lead')
    assert.equal(afterEdit.accountEmail, applicant)

    const update = await admin.call(personPath + '?personnel=1', 'PATCH', { details: { ...details, nickname: 'QA' }, positionId: null, accountEmail: null })
    const unassigned = await admin.call(personPath)
    assert.equal(update.details.nickname, 'QA')
    assert.equal(unassigned.positionId, null)
    assert.equal(unassigned.accountEmail, null)
    assert.equal(unassigned.slug, person.slug)
    await admin.call(personPath + '?personnel=1', 'PATCH', { details, positionId: position.id, accountEmail: applicant })
    await emailMember.call('/api/catalog', 'GET', undefined, 401)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password })

    const profile = await emailMember.call('/api/manage/me')
    assert.equal(profile.position, 'Lead')
    const profileInput = { firstName: 'Design', lastName: 'Lead', codingSkills: 'TypeScript\nReact', skills: 'ออกแบบ UI', revision: profile.revision }
    await emailMember.call('/api/manage/me', 'PATCH', { ...profileInput, email: owner }, 422)
    await emailMember.call('/api/manage/me', 'PATCH', { ...profileInput, codingSkills: 'x'.repeat(1601) }, 422)
    await emailMember.call('/api/manage/me', 'PATCH', profileInput)
    await emailMember.call('/api/manage/me', 'PATCH', profileInput, 409)
    assert.equal((await emailMember.call('/api/session')).account.firstName, 'Design')
    assert.equal((await emailMember.call('/api/manage/me')).codingSkills, 'TypeScript\nReact')
    assert.notEqual((await admin.call('/api/manage/me')).firstName, 'Design')

    await admin.call('/api/manage/positions', 'PATCH', { ...input, id: position.id, revision: 0, grants: [{ resource: 'Person', actions: ['view'] }] })
    await emailMember.call('/api/records/WebsiteContent', 'GET', undefined, 403)
    await emailMember.call('/api/account/forgot-password', 'POST', { email: applicant }, 202)
    await t.waitFor(() => assert.equal(recoveryLinks.get(applicant)?.length, 1))
    const resetToken = new URL(recoveryLinks.get(applicant)![0]).hash.split('/').at(-1)
    await admin.call('/api/manage/personnel-duty', 'PATCH', { id: person.id, revision: null, suspended: true })
    const suspended = await admin.call(path + '/' + person.id)
    assert.equal(suspended.isStaff, false)
    assert.ok(suspended.suspendedAt)
    await emailMember.call('/api/catalog', 'GET', undefined, 401)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password }, 401)
    await admin.call('/api/manage/personnel-duty', 'PATCH', { id: person.id, revision: null, suspended: false }, 409)
    await admin.call('/api/manage/personnel-duty', 'PATCH', { id: person.id, revision: suspended.dutyRevision, suspended: false })
    assert.equal((await admin.call(path + '/' + person.id)).isStaff, true)
    await emailMember.call('/api/catalog', 'GET', undefined, 401)
    await emailMember.call('/api/account/reset-password', 'POST', { token: resetToken, password: 'Should-not-apply' }, 422)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password })
    await admin.call(path + '/' + person.id, 'PATCH', { accountEmail: null })
    await emailMember.call('/api/catalog', 'GET', undefined, 401, { Cookie: 'meptAccount=' + beforeLink })
    await emailMember.call('/api/catalog', 'GET', undefined, 401)
    await emailMember.call('/api/account/login', 'POST', { email: applicant, password })
    await emailMember.call('/api/records/Project')

    const legacy = await database.client.person.create({ data: { slug: 'legacy-lead', displayName: 'Legacy', isStaff: true } })
    const edited = await admin.call(path + '/' + legacy.id, 'PATCH', { biography: 'Former title and staff are preserved' })
    assert.equal(edited.legacyStaff, true)
    assert.equal(edited.isStaff, true)
    await admin.call('/api/manage/personnel-duty', 'PATCH', { id: legacy.id, revision: null, suspended: true })
    const legacySuspended = await admin.call(path + '/' + legacy.id)
    assert.equal(legacySuspended.isStaff, false)
    await admin.call('/api/manage/personnel-duty', 'PATCH', { id: legacy.id, revision: legacySuspended.dutyRevision, suspended: false })
    assert.equal((await admin.call(path + '/' + legacy.id)).isStaff, true)
  })

  await t.test('profile avatars validate files and can be uploaded, replaced and removed by their owner', async () => {
    const initial = await emailMember.call('/api/manage/me')
    assert.equal(initial.avatarUrl, null)
    const avatar = await pngAvatar('#3170be')
    const save = {
      account: applicant, revision: initial.revision, firstName: initial.firstName, lastName: initial.lastName,
      codingSkills: initial.codingSkills, skills: initial.skills, avatar: avatar.toString('base64'),
    }
    const other = await admin.call('/api/manage/me')
    await admin.call('/api/manage/me', 'PATCH', { ...save, revision: other.revision }, 409)
    await emailMember.call('/api/manage/me', 'PATCH', { ...save, avatar: Buffer.from('not an image').toString('base64') }, 422)
    await emailMember.call('/api/manage/me', 'PATCH', { ...save, avatar: Buffer.alloc(maxFileBytes + 1).toString('base64') }, 422)
    assert.equal((await emailMember.call('/api/manage/me')).revision, initial.revision)
    const first = await emailMember.call('/api/manage/me', 'PATCH', save)
    assert.match(first.avatarUrl, /^\/api\/manage\/me\/avatar\?v=/)
    assert.equal((await emailMember.call('/api/session')).account.avatarUrl, first.avatarUrl)
    const get = (url: string, jar: Map<string, string>) => fetch(server.url + url, {
      headers: { Cookie: [...jar].map(([key, value]) => key + '=' + value).join('; ') },
    })
    await client().call(first.avatarUrl, 'GET', undefined, 401)
    await admin.call(first.avatarUrl, 'GET', undefined, 404)
    const image = await get(first.avatarUrl, emailMember.jar)
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('Cache-Control'), 'no-store')
    assert.equal(image.headers.get('Cross-Origin-Resource-Policy'), 'same-origin')
    assert.equal(image.headers.get('Content-Type'), 'image/webp')
    const rendered = Buffer.from(await image.arrayBuffer())
    const size = await sharp(rendered).metadata()
    assert.equal(size.format, 'webp')
    assert.deepEqual([size.width, size.height], [256, 256])
    const edited = await emailMember.call('/api/manage/me', 'PATCH', { ...save, revision: first.revision, avatar: undefined, skills: 'ออกแบบ UI และเขียนคู่มือ' })
    assert.equal(edited.avatarUrl, first.avatarUrl)
    await emailMember.call('/api/manage/me', 'PATCH', { ...save, revision: first.revision, avatar: null }, 409)
    const replacement = await pngAvatar('#376455')
    const next = await emailMember.call('/api/manage/me', 'PATCH', { ...save, revision: edited.revision, avatar: replacement.toString('base64') })
    assert.notEqual(next.avatarUrl, first.avatarUrl)
    await emailMember.call(first.avatarUrl, 'GET', undefined, 404)
    const newImage = await get(next.avatarUrl, emailMember.jar)
    assert.equal(newImage.status, 200)
    assert.notDeepEqual(Buffer.from(await newImage.arrayBuffer()), rendered)
    assert.equal(await database.authClient.backofficeProfileAvatar.count({}), 1)
    const removed = await emailMember.call('/api/manage/me', 'PATCH', { ...save, revision: next.revision, avatar: null })
    assert.equal(removed.avatarUrl, null)
    assert.equal((await emailMember.call('/api/session')).account.avatarUrl, null)
    await emailMember.call(next.avatarUrl, 'GET', undefined, 404)
    assert.equal(await database.authClient.backofficeProfileAvatar.count({}), 0)
  })

  await t.test('self-service password recovery is private, expires and revokes sessions after one successful use', async t => {
    const requester = client()
    const requestPath = '/api/account/forgot-password'
    const confirmPath = '/api/account/reset-password'
    const accepted = await requester.call(requestPath, 'POST', { email: googleApplicant }, 202)
    assert.deepEqual(await requester.call(requestPath, 'POST', { email: 'unknown@example.test' }, 202), accepted)
    assert.deepEqual(await requester.call(requestPath, 'POST', { email: blockedMail }, 202), accepted)
    await t.waitFor(() => assert.equal(recoveryLinks.get(googleApplicant)?.length, 1))
    assert.equal(recoveryLinks.has('unknown@example.test'), false)
    assert.equal(recoveryLinks.has(blockedMail), false)
    const getToken = (index: number) => new URL(recoveryLinks.get(googleApplicant)![index]).hash.split('/').at(-1)
    await googleMember.call('/api/catalog')
    await database.authClient.backofficePasswordReset.updateMany({ where: { email: googleApplicant }, data: { expiresAt: new Date(0) } })
    await requester.call(confirmPath, 'POST', { token: getToken(0), password: 'New-password-01' }, 422)
    await requester.call(requestPath, 'POST', { email: googleApplicant }, 202)
    await t.waitFor(() => assert.equal(recoveryLinks.get(googleApplicant)?.length, 2))
    const raw = getToken(1)
    const saved = await database.authClient.backofficePasswordReset.findMany({ where: { email: googleApplicant } })
    assert.ok(saved.every(row => row.digest !== raw))
    await requester.call(confirmPath, 'POST', { token: raw, password: 'short' }, 422)
    const newPassword = 'New-password-01'
    const simultaneous = await Promise.all(Array.from({ length: 2 }, () => fetch(server.url + confirmPath, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' },
      body: JSON.stringify({ token: raw, password: newPassword }),
    })))
    assert.equal(simultaneous.filter(response => response.status === 200).length, 1)
    assert.ok(simultaneous.every(response => [200, 409, 422].includes(response.status)))
    await Promise.all(simultaneous.map(response => response.json()))
    await t.waitFor(() => assert.ok(changed.has(googleApplicant)))
    await requester.call(confirmPath, 'POST', { token: raw, password: newPassword }, 422)
    await googleMember.call('/api/catalog', 'GET', undefined, 401)
    await requester.call('/api/catalog', 'GET', undefined, 401)
    await requester.call('/api/account/login', 'POST', { email: googleApplicant, password }, 401)
    await requester.call('/api/account/login', 'POST', { email: googleApplicant, password: newPassword }, 200)
    assert.equal(await database.authClient.backofficePasswordReset.count({ where: { email: googleApplicant } }), 0)
  })
})
