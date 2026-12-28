import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startDatabase } from './database.ts'
import { startApp } from './server.ts'
import type { CatalogEntry, RecordData } from './ui/contracts.ts'

const clock = '2027-01-10T08:30:00.000Z'
const later = '2027-01-11T09:30:00.000Z'

test('CRUD และข้อจำกัดกับ Prisma และ mongoDBTEST', async t => {
  const db = await startDatabase()
  let app: Awaited<ReturnType<typeof startApp>> | undefined
  t.after(async () => { try { if (app) await app.stop() } finally { await db.stop() } })
  const server = app = await startApp(db, { fixtureRoles: true })
  let cookie: string | undefined = ''
  async function req(path: string, method = 'GET', body?: unknown, expected = 200, headers: Record<string, string> = {}) {
    const response = await fetch(server.url + path, { method, headers: {
      ...(cookie && { cookie }), ...(method !== 'GET' && { 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' }), ...headers,
    }, body: body === undefined ? undefined : JSON.stringify(body) })
    const out = response.status === 204 ? null : await response.json()
    assert.equal(response.status, expected, method + ' ' + path + ': ' + JSON.stringify(out))
    return { out, cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const records = (name: string, id?: string) => '/api/records/' + name + (id == null ? '' : '/' + encodeURIComponent(id))
  const ids: Record<string, string> = {}
  assert.equal((await req('/healthz')).out.ok, true)
  assert.equal((await req('/readyz')).out.ok, true)
  await req('/api/catalog', 'GET', undefined, 401)
  await req('/api/session', 'POST', { role: 'admin' }, 403, { Origin: 'https://example.test' })
  cookie = (await req('/api/session', 'POST', { role: 'admin' })).cookie
  const catalog: CatalogEntry[] = (await req('/api/catalog')).out.models
  assert.equal(catalog.length, 20)
  const rows: [name: string, payload: () => RecordData, update: RecordData][] = [
    ['CompanyProfile', () => ({ id: 'test-company', name: 'บริษัทตัวอย่าง', summary: 'ข้อความแนะนำ', logoData: 'aGk=' }), { headline: 'หัวเรื่องใหม่' }],
    ['WebsiteContent', () => ({ key: 'home.test', th: 'สวัสดี', typography: { heading: 'Leelawadee' } }), { en: 'Hello', typography: { heading: 'Tahoma' } }],
    ['Person', () => ({ slug: 'test-person', displayName: 'ทีม [ทดลอง]' }), { isStaff: true }],
    ['Project', () => ({ slug: 'test-project', title: 'ผลงานตัวอย่าง', contentBlocks: [{ kind: 'text', text: 'ไทย' }] }), { featured: true }],
    ['ProjectImage', () => ({ id: 'test-image', projectId: ids.Project, data: 'aGk=' }), { resourceFileId: 'fixture-resource' }],
    ['ProjectContributor', () => ({ projectId: ids.Project, personId: ids.Person }), { role: 'ออกแบบ' }],
    ['InternshipCohort', () => ({ slug: 'test-cohort', name: 'รุ่นทดสอบ', startsOn: clock }), { endsOn: later }],
    ['InternshipCohortMember', () => ({ cohortId: ids.InternshipCohort, personId: ids.Person }), { roleEn: 'Intern' }],
    ['Partner', () => ({ name: 'พันธมิตร' }), { websiteUrl: 'https://partner.example.test' }],
    ['Service', () => ({ name: 'บริการ' }), { icon: 'support' }],
    ['NetworkNode', () => ({ name: 'ระบบ A' }), { description: 'จุดต้นทาง' }],
    ['NetworkEdge', () => ({ sourceId: ids.NetworkNode, targetId: ids.otherNode }), { label: 'ส่งงาน' }],
    ['InternshipApplication', () => ({ applicantName: 'ผู้สมัคร', email: 'applicant@example.test', school: 'มหาวิทยาลัย', interestArea: 'เว็บ', privacyNoticeVersion: 'v1' }), { status: 'reviewing' }],
    ['AdminRole', () => ({ id: 'test-role', department: 'เนื้อหา', position: 'บรรณาธิการ', grants: { projects: ['view'] } }), { rank: 2 }],
    ['AdminMember', () => ({ id: 'test-member', email: 'member@example.test', subject: 'fixture-member', roleId: ids.AdminRole }), { status: 'approved' }],
    ['PasswordChallenge', () => ({ email: 'member@example.test', purpose: 'reset', expiresAt: clock, memberId: ids.AdminMember }), { expiresAt: later }],
    ['AdminSession', () => ({ memberId: ids.AdminMember, expiresAt: clock }), { expiresAt: later }],
    ['AiExpressSoftware', () => ({ title: 'ซอฟต์แวร์', repo: 'example/qa', sequence: 5 }), { status: 'reviewing' }],
    ['AiExpressSetting', () => ({ key: 'test-setting' }), { value: 'sample' }],
    ['AiExpressPrompt', () => ({ title: 'พรอมต์', category: 'ทดสอบ', author: 'ผู้ทดลอง', email: 'prompt@example.test', prompt: 'input', result: 'output', status: 'pending', reviewNote: '' }), { status: 'approved' }],
  ]
  ids.otherNode = (await req(records('NetworkNode'), 'POST', { name: 'ระบบ B' }, 201)).out.id

  for (const [name, payload, update] of rows) await t.test(name + ' | create, list, detail, update', async () => {
    const model = catalog.find(model => model.name === name)
    assert.ok(model, name)
    const created = (await req(records(name), 'POST', payload(), 201)).out
    const id = created[model.identifier] ?? created.id
    assert.ok(id)
    ids[name] = id
    assert.ok(!('tokenHash' in created) && !('passwordHash' in created))
    const row = (await req(records(name, id))).out
    assert.deepEqual(row, created)
    assert.ok((await req(records(name))).out.rows.some((row: RecordData) => (row[model.identifier] ?? row.id) === id))
    const changed = (await req(records(name, id), 'PATCH', update)).out
    for (const [key, value] of Object.entries(update)) assert.deepEqual(changed[key], value)
    assert.deepEqual((await req(records(name, id))).out, changed)
  })

  await t.test('validation, unique indexes, relationships, filters and authorization', async () => {
    assert.equal((await req(records('Person') + '?q=%5B')).out.total, 1)
    assert.equal((await req(records('Person') + '?q=%2E%2A')).out.total, 0)
    assert.equal((await req(records('InternshipApplication') + '?filter=reviewing')).out.total, 1)
    await req(records('Project') + '?filter=reviewing', 'GET', undefined, 422)
    await req(records('Project'), 'POST', { slug: 'test-project', title: 'ซ้ำ' }, 409)
    await req(records('Person'), 'POST', { slug: 'INVALID', displayName: 'ข้อความ' }, 422)
    await req(records('ProjectContributor'), 'POST', { projectId: ids.Project, personId: ids.Person }, 409)
    await req(records('ProjectContributor'), 'POST', { projectId: ids.Project, personId: '0'.repeat(24) }, 422)
    await req(records('ProjectImage'), 'POST', { id: 'empty', projectId: ids.Project }, 422)
    await req(records('NetworkEdge', ids.NetworkEdge), 'PATCH', { targetId: ids.NetworkNode }, 422)
    await req(records('InternshipCohort', ids.InternshipCohort), 'PATCH', { endsOn: '2026-01-01T00:00:00.000Z' }, 422)
    await req(records('AdminMember', ids.AdminMember), 'PATCH', { root: true }, 422)
    await req(records('AdminSession'), 'POST', { tokenHash: 'disallowed', expiresAt: clock }, 422)
    await req(records('Person', ids.Person), 'DELETE', undefined, 409)
    await req(records('AdminRole', ids.AdminRole), 'DELETE', undefined, 409)
    await req(records('AdminMember', ids.AdminMember), 'DELETE', undefined, 409)
    assert.equal((await req(records('Person', ids.Person))).out.displayName, 'ทีม [ทดลอง]')
    const overview = (await req('/api/overview')).out
    assert.equal(overview.software, 1)
    assert.equal(overview.prompts, 0)
    cookie = (await req('/api/session', 'POST', { role: 'editor' })).cookie
    await req(records('Project', ids.Project), 'PATCH', { summary: 'แก้ด้วยบทบาทเนื้อหา' })
    await req(records('Project', ids.Project), 'DELETE', undefined, 403)
    await req(records('AdminRole'), 'GET', undefined, 403)
    cookie = (await req('/api/session', 'POST', { role: 'viewer' })).cookie
    await req(records('Project', ids.Project))
    await req(records('Project', ids.Project), 'PATCH', { summary: 'แก้ไม่ได้' }, 403)
    await req(records('InternshipApplication'), 'GET', undefined, 403)
    assert.equal((await req('/api/overview')).out.applications, null)
    cookie = (await req('/api/session', 'POST', { role: 'admin' })).cookie
  })

  for (const [name] of [...rows].reverse()) await t.test(name + ' | delete, detail returns 404', async () => {
    await req(records(name, ids[name]), 'DELETE', undefined, 204)
    await req(records(name, ids[name]), 'GET', undefined, 404)
  })
  await req(records('NetworkNode', ids.otherNode), 'DELETE', undefined, 204)
  await t.test('example data can be loaded twice without duplicates', async () => {
    await req('/api/examples', 'POST', {})
    await req('/api/examples', 'POST', {})
    assert.equal((await req(records('AiExpressPrompt'))).out.total, 1)
    assert.equal((await req('/api/overview')).out.applications, 1)
  })
})



