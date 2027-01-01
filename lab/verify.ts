import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { startDatabase } from './database.ts'
import type { Collection } from './database-types.ts'
import { resourceImages } from './resource-images.ts'
import { startApp } from './server.ts'
import { maxFileBytes, maxRecordCodeLength, type CatalogEntry, type RecordData } from './ui/contracts.ts'

const clock = '2027-01-10T08:30:00.000Z'
const later = '2027-01-11T09:30:00.000Z'
const examplePng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/d1sAAAAASUVORK5CYII='

test('ตัวเปิดแจ้งพอร์ตหลังบ้านที่ถูกใช้งานก่อนเริ่ม MongoDB', async t => {
  const occupied = createServer().listen(0, '127.0.0.1')
  await once(occupied, 'listening')
  t.after(() => occupied.close())
  const address = occupied.address()
  assert.ok(address && typeof address !== 'string')

  const script = fileURLToPath(new URL('./run.ts', import.meta.url))
  await assert.rejects(promisify(execFile)(process.execPath, [script], {
    env: { ...process.env, MEPT_CONTAINER: '0', MEPT_PORT: String(address.port), MEPT_MONGOD: 'missing-mept-test-mongod' },
    timeout: 10_000,
  }), { code: 1, stdout: '', stderr: new RegExp(`^พอร์ตหลังบ้าน ${address.port} [^\\r\\n]+\\r?\\n$`) })
})

test('เชื่อม mongoDBTEST ที่เปิดแยกและอ่านข้อมูลได้หลังปิดตัวเชื่อมต่อ', async t => {
  const mongo = await startDatabase()
  t.after(() => mongo.stop())
  await assert.rejects(startDatabase({ connectionUrl: mongo.url.replace('/mongoDBTEST', '/other') }), /ต้องระบุฐาน mongoDBTEST/)

  const email = 'connection-test@example.test'
  const first = await startDatabase({ connectionUrl: mongo.url })
  try {
    await first.client.backofficeAccount.create({ data: { email, googleSub: 'local:connection-test' } })
  } finally {
    await first.stop()
  }

  const second = await startDatabase({ connectionUrl: mongo.url })
  try {
    assert.equal((await second.client.backofficeAccount.findUnique({ where: { email } }))?.email, email)
  } finally {
    await second.stop()
  }
})

test('CRUD และข้อจำกัดกับ Prisma และ mongoDBTEST', async t => {
  const db = await startDatabase()
  let app: Awaited<ReturnType<typeof startApp>> | undefined
  t.after(async () => { try { if (app) await app.stop() } finally { await db.stop() } })
  const stored = new Map<string, { bytes: Uint8Array; mimeType: string; model: string; record: string; field: string }>()
  const removals: string[] = []
  let nextFile = 0
  let denyUpload = false
  const resource = resourceImages({ ME_RESOURCE_PROJECT_CODE: 'TEST-MEPT', ME_RESOURCE_API_KEY: 'fixture-only' }, async (target, options) => {
    const url = new URL(String(target))
    assert.equal(url.origin, 'https://resource.me-prompt-technology.com')
    const headers = new Headers(options?.headers)
    assert.equal(headers.get('x-api-key'), 'fixture-only')
    assert.equal(headers.get('x-project-code'), 'TEST-MEPT')
    assert.match(headers.get('x-request-id') || '', /^[a-f0-9-]{36}$/)
    if (url.pathname === '/api/v1/files/upload') {
      if (denyUpload) return Response.json({ error: { code: 'IP_NOT_ALLOWED' } }, { status: 403 })
      assert.equal(options?.method, 'POST')
      const form = options?.body
      assert.ok(form instanceof FormData)
      assert.equal(form.get('projectCode'), 'TEST-MEPT')
      const publicImage = form.get('visibility') === 'PUBLIC'
      assert.equal(form.get('visibility'), publicImage ? 'PUBLIC' : 'PRIVATE')
      assert.equal(headers.get('x-resource-image-response'), publicImage ? 'id' : null)
      const file = form.get('file')
      assert.ok(file instanceof File)
      const id = (++nextFile).toString(16).padStart(24, '0')
      stored.set(id, {
        bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type,
        model: String(form.get('modelName')), record: String(form.get('recordId')), field: String(form.get('fieldName')),
      })
      return Response.json({ file: {
        id, filename: file.name, mimeType: file.type, size: file.size,
        ...(publicImage ? { visibility: 'PUBLIC', storageProvider: 'CLOUDFLARE_IMAGES', imageId: 'img-' + id }
          : { visibility: 'PRIVATE', storageProvider: 'CLOUDFLARE_R2' }),
      } }, { status: 201 })
    }
    const match = url.pathname.match(/^\/api\/v1\/files\/([a-f0-9]{24})(\/content)?$/)
    assert.ok(match)
    if (options?.method === 'DELETE') {
      removals.push(match[1])
      stored.delete(match[1])
      return Response.json({ success: true, data: { status: 'DELETED' } })
    }
    assert.equal(match[2], '/content')
    const file = stored.get(match[1])
    assert.ok(file)
    return new Response(new Uint8Array(file.bytes), { headers: { 'content-type': file.mimeType, 'content-length': String(file.bytes.length) } })
  })
  const server = app = await startApp(db, { fixtureRoles: true, resource })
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
  const loopbackUrl = server.url.replace('localhost', '127.0.0.1')
  assert.equal(new URL(server.url).hostname, 'localhost')
  assert.equal((await req('/healthz')).out.ok, true)
  assert.equal((await fetch(loopbackUrl + '/healthz')).status, 200)
  assert.equal((await req('/readyz')).out.ok, true)
  await req('/api/catalog', 'GET', undefined, 401)
  await req('/api/session', 'POST', { role: 'admin' }, 403, { Origin: 'https://example.test' })
  await req('/api/session', 'POST', { role: 'admin' }, 403, { Origin: loopbackUrl })
  cookie = (await req('/api/session', 'POST', { role: 'admin' }, 200, { Origin: server.url })).cookie
  const catalog: CatalogEntry[] = (await req('/api/catalog')).out.models
  assert.equal(catalog.length, 20)
  const rows: [name: string, payload: () => RecordData, update: RecordData][] = [
    ['CompanyProfile', () => ({ name: 'บริษัทตัวอย่าง', summary: 'ข้อความแนะนำ' }), { headline: 'หัวเรื่องใหม่' }],
    ['WebsiteContent', () => ({ key: 'home.test', th: 'สวัสดี', typography: { heading: 'Leelawadee' } }), { en: 'Hello', typography: { heading: 'Tahoma' } }],
    ['Person', () => ({ slug: 'test-person', displayName: 'ทีม [ทดลอง]' }), { title: 'ที่ปรึกษา' }],
    ['Project', () => ({ slug: 'test-project', title: 'ผลงานตัวอย่าง', contentBlocks: [{ kind: 'text', text: 'ไทย' }] }), { featured: true }],
    ['ProjectImage', () => ({ id: 'test-image', projectId: ids.Project, data: examplePng }), { resourceFileId: 'fixture-resource' }],
    ['ProjectContributor', () => ({ projectId: ids.Project, personId: ids.Person }), { role: 'ออกแบบ' }],
    ['InternshipCohort', () => ({ slug: 'test-cohort', name: 'รุ่นทดสอบ', startsOn: clock }), { endsOn: later, logoUrl: 'https://images.example.test/cohort.png', logoAlt: 'โลโก้รุ่น' }],
    ['InternshipCohortMember', () => ({ cohortId: ids.InternshipCohort, personId: ids.Person }), { roleEn: 'Intern' }],
    ['Partner', () => ({ name: 'พันธมิตร', kind: 'organization' }), { websiteUrl: 'https://partner.example.test', kind: 'individual' }],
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
    ['AiExpressPrompt', () => ({ title: 'พรอมต์', category: 'ทดสอบ', author: 'ผู้ทดลอง', email: 'prompt@example.test', prompt: 'input', result: 'output', image: examplePng, status: 'pending', reviewNote: '' }), { status: 'approved' }],
  ]
  ids.otherNode = (await req(records('NetworkNode'), 'POST', { name: 'ระบบ B' }, 201)).out.id
  const storedFields = ({ projectImageIds, person, sourceName, targetName, ...row }: RecordData) => row

  for (const [name, payload, update] of rows) await t.test(name + ' | create, list, detail, update', async () => {
    const model = catalog.find(model => model.name === name)
    assert.ok(model, name)
    const created = (await req(records(name), 'POST', payload(), 201)).out
    const id = created[model.identifier] ?? created.id
    assert.ok(id)
    ids[name] = id
    assert.ok(!('tokenHash' in created) && !('passwordHash' in created))
    const row = (await req(records(name, id))).out
    assert.deepEqual(storedFields(row), created)
    assert.ok((await req(records(name))).out.rows.some((row: RecordData) => (row[model.identifier] ?? row.id) === id))
    const changed = (await req(records(name, id), 'PATCH', update)).out
    for (const [key, value] of Object.entries(update)) assert.deepEqual(changed[key], value)
    assert.deepEqual(storedFields((await req(records(name, id))).out), changed)
  })

  await t.test('Partner | store optional organization details and validate the effective kind on edits', async () => {
    const path = records('Partner', ids.Partner)
    const fields = {
      registeredName: 'บริษัท ทดสอบ จำกัด', registrationNumber: '0000000000001',
      contactName: 'ผู้ประสานงานทดสอบ', contactEmail: 'partner@example.test',
      contactPhone: '02-000-0000', contactAddress: '99 ถนนตัวอย่าง\nเขตตัวอย่าง 00000',
    }
    await req(records('Partner'), 'POST', { name: 'บุคคล', kind: 'individual', contactName: fields.contactName }, 422)
    await req(path, 'PATCH', { contactName: fields.contactName }, 422)
    const created = (await req(records('Partner'), 'POST', { name: 'องค์กรใหม่', kind: 'organization', ...fields }, 201)).out
    for (const [key, value] of Object.entries(fields)) assert.equal(created[key], value)
    await req(records('Partner', created.id), 'DELETE', undefined, 204)

    const promoted = (await req(path, 'PATCH', { kind: 'organization', ...fields, contactEmail: ' PARTNER@EXAMPLE.TEST ' })).out
    for (const [key, value] of Object.entries(fields)) assert.equal(promoted[key], value)
    await req(path, 'PATCH', { contactEmail: 'invalid' }, 422)
    await req(path, 'PATCH', { registrationNumber: '0'.repeat(65) }, 422)
    assert.deepEqual((await req(path)).out, promoted)
    await req(path, 'PATCH', { kind: 'individual', contactPhone: '02-000-0001' }, 422)
    const cleared = (await req(path, 'PATCH', { contactPhone: ' ' })).out
    assert.equal(cleared.contactPhone, null)
    await req(path, 'PATCH', { kind: 'individual' })
    await req(path, 'PATCH', { kind: 'organization' })
    assert.equal((await req(path)).out.contactAddress, fields.contactAddress)

    const legacy = (await req(records('Partner'), 'POST', { name: 'พันธมิตรเดิม' }, 201)).out
    assert.equal(legacy.kind, null)
    assert.equal(legacy.registeredName, null)
    assert.equal((await req(records('Partner', legacy.id), 'PATCH', { name: 'ชื่อเดิมที่แก้ไข' })).out.name, 'ชื่อเดิมที่แก้ไข')
    await req(records('Partner', legacy.id), 'DELETE', undefined, 204)
  })

  await t.test('validation, unique indexes, relationships, filters and authorization', async () => {
    assert.equal((await req(records('Person') + '?q=%5B')).out.total, 1)
    const empty = (await req(records('Person') + '?q=%2E%2A')).out
    assert.equal(empty.total, 0)
    assert.equal(empty.unfilteredTotal, 1)
    const edges = (await req(records('NetworkEdge') + '?q=' + encodeURIComponent('ระบบ B'))).out
    assert.equal(edges.rows[0].sourceName, 'ระบบ A')
    assert.equal(edges.rows[0].targetName, 'ระบบ B')
    assert.equal((await req(records('InternshipApplication') + '?filter=reviewing')).out.total, 1)
    await req(records('Project') + '?filter=reviewing', 'GET', undefined, 422)
    await req(records('Project'), 'POST', { slug: 'test-project', title: 'ซ้ำ' }, 409)
    await req(records('Person'), 'POST', { slug: 'INVALID', displayName: 'ข้อความ' }, 422)
    await req(records('ProjectContributor'), 'POST', { projectId: ids.Project, personId: ids.Person }, 409)
    await req(records('ProjectContributor'), 'POST', { projectId: ids.Project, personId: '0'.repeat(24) }, 422)
    const contributors = (await req(records('ProjectContributor') + '?parent=' + ids.Project + '&size=1')).out
    assert.equal(contributors.size, 1)
    assert.equal(contributors.parent, ids.Project)
    assert.equal(contributors.rows[0].person.displayName, 'ทีม [ทดลอง]')
    assert.deepEqual((await req(records('ProjectContributor') + '?parent=' + '0'.repeat(24))).out.rows, [])
    await req(records('ProjectContributor') + '?parent=invalid', 'GET', undefined, 422)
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

  await t.test('InternshipCohort | edit and clear the displayed code while preserving member links', async () => {
    const cohort = catalog.find(model => model.name === 'InternshipCohort')
    const code = cohort?.fields.find(field => field.name === 'recordCode')
    assert.equal(cohort?.identifier, 'id')
    assert.ok(code?.nullable && !code.id && !code.required)
    const path = records('InternshipCohort', ids.InternshipCohort)
    const memberPath = records('InternshipCohortMember', ids.InternshipCohortMember)
    const before = (await req(path)).out
    const member = (await req(memberPath)).out
    const members = (await req(records('InternshipCohortMember') + '?parent=' + ids.InternshipCohort)).out
    assert.equal(members.total, 1)
    assert.deepEqual(members.rows[0], member)
    assert.equal(before.recordCode, null)
    await req(path, 'PATCH', { id: '0'.repeat(24) }, 422)
    await req(path, 'PATCH', { recordCode: 'X'.repeat(maxRecordCodeLength + 1) }, 422)
    await req(path, 'PATCH', { recordCode: 'รหัส\nสองบรรทัด' }, 422)

    cookie = (await req('/api/session', 'POST', { role: 'editor' })).cookie
    const updated = (await req(path, 'PATCH', { recordCode: '  CO-OP-SS7  ' })).out
    assert.equal(updated.recordCode, 'CO-OP-SS7')
    assert.equal(updated.id, before.id)
    assert.equal(updated.slug, before.slug)
    assert.equal((await req(path)).out.recordCode, updated.recordCode)
    assert.deepEqual((await req(memberPath)).out, member)

    cookie = (await req('/api/session', 'POST', { role: 'viewer' })).cookie
    await req(path, 'PATCH', { recordCode: null }, 403)
    cookie = (await req('/api/session', 'POST', { role: 'admin' })).cookie
    const cleared = (await req(path, 'PATCH', { recordCode: null })).out
    assert.equal(cleared.recordCode, null)
    assert.equal(cleared.id, before.id)
  })

  await t.test('Person | personnel validation, unique creation, protected detail and profile photo', async () => {
    const base = records('Person')
    const form = base + '?personnel=1'
    const options = (await req(base + '?personnel=options')).out
    assert.ok(options.departments.includes('เนื้อหา'))
    assert.ok(options.positions.includes('บรรณาธิการ'))
    const details = {
      prefix: 'นางสาว', firstName: 'บุคลากร', lastName: 'ทดสอบ', nickname: 'ทีม', birthDate: '2001-02-28',
      phone: '+66 81 234 5678', email: 'personnel-fixture@example.test', type: 'employee', department: 'เนื้อหา',
      position: 'บรรณาธิการ', startDate: '2026-06-01', status: 'active',
    }
    const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#253d6a' } }).png().toBuffer()
    const request = { submissionId: 'de18a1cd-49b5-42d7-8cf4-88dc50ded551', details, profilePhoto: image.toString('base64') }
    for (const invalid of [{ firstName: '' }, { birthDate: '2001-02-29' }, { phone: 'abc' }, { email: 'wrong' }, { startDate: '2026-06-31' }, { endDate: '2026-05-31' }]) {
      await req(form, 'POST', { ...request, details: { ...details, ...invalid } }, 422)
    }
    await req(form, 'POST', { ...request, profilePhoto: Buffer.from('invalid photo').toString('base64') }, 422)
    const before = (await req(base)).out.total
    const beforeUploads = nextFile
    const beforeCleanup = removals.length
    await req(form, 'POST', { ...request, positionId: '79eac341-33de-4fd2-8c36-0f3bbc143031' }, 422)
    assert.equal((await req(base)).out.total, before)
    assert.equal(nextFile, beforeUploads + 1)
    assert.equal(removals.length, beforeCleanup + 1)
    assert.ok(!stored.has(removals.at(-1)!))
    const [first, second] = await Promise.all([req(form, 'POST', request, 201), req(form, 'POST', request, 201)])
    assert.deepEqual(first.out, second.out)
    assert.equal(nextFile, beforeUploads + 2)
    assert.match(first.out.id, /^[a-f0-9]{24}$/)
    assert.ok(!('code' in first.out) && !('type' in first.out.details))
    assert.ok(!('endDate' in first.out.details))
    assert.equal((await req(base)).out.total, before + 1)
    const id = first.out.id
    const path = records('Person', id)
    const publicRow = (await req(path)).out
    assert.equal(publicRow.displayName, 'บุคลากร ทดสอบ')
    assert.equal(publicRow.profileAvatarUrl, first.out.photoUrl)
    assert.equal(publicRow.positionName, 'บรรณาธิการ')
    assert.equal(publicRow.departmentName, 'เนื้อหา')
    assert.ok(!('personnelType' in publicRow) && !('personnelCode' in publicRow))
    assert.ok(!('personnelDetails' in publicRow) && !('profilePhoto' in publicRow) && !('resourceImage' in publicRow) && !('email' in publicRow))
    const persisted = await db.client.person.findUnique({ where: { id } })
    const reference = persisted?.resourceImage as { id: string } | undefined
    assert.equal(persisted?.profilePhoto, null)
    assert.ok(reference)
    const storedPhoto = stored.get(reference.id)
    assert.ok(storedPhoto)
    assert.deepEqual({ model: storedPhoto.model, record: storedPhoto.record, field: storedPhoto.field },
      { model: 'Person', record: id, field: 'profilePhoto' })
    const photoPath = server.url + first.out.photoUrl
    const readPhoto = () => fetch(photoPath, { headers: { cookie: cookie! } })
    assert.equal((await fetch(photoPath)).status, 401)
    const photo = await readPhoto()
    assert.equal(photo.status, 200)
    assert.equal(photo.headers.get('Content-Type'), 'image/webp')
    assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), storedPhoto.bytes)
    const legacy = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#88421b' } }).webp().toBuffer()
    await db.client.person.update({ where: { id }, data: { resourceImage: null, profilePhoto: legacy } })
    assert.deepEqual(Buffer.from(await (await readPhoto()).arrayBuffer()), legacy)
    denyUpload = true
    const failed = await req(path + '?personnel=1', 'PATCH', { details: { ...details, nickname: 'อัปโหลดล้มเหลว' }, profilePhoto: request.profilePhoto }, 503)
    denyUpload = false
    assert.match(failed.out.error, /ไม่อนุญาต IP/)
    assert.deepEqual((await req(path + '?personnel=1')).out, first.out)
    assert.deepEqual(Buffer.from(await (await readPhoto()).arrayBuffer()), legacy)
    const replaced = (await req(path + '?personnel=1', 'PATCH', { details, profilePhoto: request.profilePhoto })).out
    assert.notEqual(replaced.photoUrl, first.out.photoUrl)
    assert.equal((await req(path)).out.profileAvatarUrl, replaced.photoUrl)
    assert.equal((await req(base)).out.rows.find((row: RecordData) => row.id === id)?.profileAvatarUrl, replaced.photoUrl)
    const refreshedPhoto = await fetch(server.url + replaced.photoUrl, { headers: { cookie: cookie! } })
    assert.equal(refreshedPhoto.status, 200)
    assert.deepEqual(new Uint8Array(await refreshedPhoto.arrayBuffer()), storedPhoto.bytes)
    assert.deepEqual(new Uint8Array(await (await readPhoto()).arrayBuffer()), storedPhoto.bytes)
    const intern = { ...details, school: 'สถานศึกษาทดสอบ', major: 'ออกแบบ', studentCode: 'ST-1', endDate: '2026-06-30' }
    await req(path + '?personnel=1', 'PATCH', { details: { ...intern, endDate: '2026-05-31' } }, 422)
    const changed = (await req(path + '?personnel=1', 'PATCH', { details: intern, profilePhoto: null })).out
    assert.equal(changed.id, id)
    assert.equal(changed.details.school, intern.school)
    assert.equal(changed.photoUrl, null)
    assert.equal((await db.client.person.findUnique({ where: { id } }))?.resourceImage, null)
    const contributor = { ...details, department: '', position: '', startDate: '' }
    await req(path + '?personnel=1', 'PATCH', { details: contributor })
    assert.equal((await req(path)).out.positionName, 'บรรณาธิการ')
    await req(first.out.photoUrl, 'GET', undefined, 404)
    cookie = (await req('/api/session', 'POST', { role: 'viewer' })).cookie
    await req(base + '?personnel=options', 'GET', undefined, 403)
    await req(path + '?personnel=1', 'GET', undefined, 403)
    await req(form, 'POST', request, 403)
    assert.equal((await req(path)).out.displayName, publicRow.displayName)
    cookie = (await req('/api/session', 'POST', { role: 'admin' })).cookie
    await req(path + '?personnel=1', 'PATCH', { details: contributor, profilePhoto: request.profilePhoto, profilePhotoPublic: true })
    const published = await db.client.person.findUnique({ where: { id } })
    const publicReference = published?.resourceImage as { id: string; imageId: string } | undefined
    assert.ok(publicReference?.imageId)
    assert.equal(published?.profilePhoto, null)
    assert.equal(published?.photoUrl, null)
    const publicPortrait = stored.get(publicReference.id)
    assert.ok(publicPortrait)
    assert.equal(publicPortrait.record, id)
    assert.equal(publicPortrait.field, 'profilePhoto')
    const publicDimensions = await sharp(publicPortrait.bytes).metadata()
    assert.equal(publicDimensions.width, 1080)
    assert.equal(publicDimensions.height, 1080)
    const preview = await fetch(photoPath, { headers: { cookie: cookie! }, redirect: 'manual' })
    assert.equal(preview.status, 302)
    assert.equal(preview.headers.get('location'), 'https://imagedelivery.net/QZ6TuL-3r02W7wQjQrv5DA/' + publicReference.imageId + '/public')
    assert.equal((await fetch(photoPath, { redirect: 'manual' })).status, 401)
    await req(path, 'DELETE', undefined, 204)
  })

  await t.test('CompanyProfile | use the website key, prevent a second record, and preserve the existing profile', async () => {
    assert.equal(ids.CompanyProfile, 'company')
    assert.equal(catalog.find(model => model.name === 'CompanyProfile')?.canDelete, false)
    await req(records('CompanyProfile'), 'POST', { id: 'another-company', name: 'รายการซ้ำ', summary: 'ทดสอบ' }, 409)
    await req(records('CompanyProfile', ids.CompanyProfile), 'DELETE', undefined, 403)
    const profile = (await req(records('CompanyProfile', ids.CompanyProfile))).out
    assert.equal(profile.name, 'บริษัทตัวอย่าง')
    assert.equal(profile.headline, 'หัวเรื่องใหม่')
    assert.equal((await req(records('CompanyProfile'))).out.total, 1)
  })

  await t.test('CompanyProfile | publish a 3.5 MB logo and keep the legacy preview when upload fails', async () => {
    const path = records('CompanyProfile', ids.CompanyProfile)
    const preview = path + '/files/logoData'
    const legacy = Buffer.from(examplePng, 'base64')
    const companies = (db.client as unknown as { companyProfile: Collection<RecordData> }).companyProfile
    await companies.update({ where: { id: ids.CompanyProfile }, data: { logoData: legacy } })
    const openPreview = () => fetch(server.url + preview, { headers: { Cookie: cookie ?? '' } })
    assert.deepEqual(Buffer.from(await (await openPreview()).arrayBuffer()), legacy)
    const png = await sharp({ create: { width: 1080, height: 1080, channels: 3, background: '#3b82f6' } })
      .png({ compressionLevel: 0 }).toBuffer()
    const payload = { logoData: { data: png.toString('base64'), filename: 'company-logo.png', mimeType: 'image/png' } }
    denyUpload = true
    const failed = await req(path, 'PATCH', payload, 503)
    assert.match(failed.out.error, /ไม่อนุญาต IP.*รหัสอ้างอิง/)
    assert.deepEqual(Buffer.from(await (await openPreview()).arrayBuffer()), legacy)
    denyUpload = false
    const { out } = await req(path, 'PATCH', payload)
    assert.deepEqual(out.logoData, { byteLength: png.byteLength, filename: 'company-logo.png', imagePreview: true })
    const record = await companies.findUnique({ where: { id: ids.CompanyProfile } })
    assert.equal(record?.logoData, null)
    const ref = record?.resourceImage as { id: string; imageId: string }
    const publicLogo = `https://imagedelivery.net/QZ6TuL-3r02W7wQjQrv5DA/${ref.imageId}/public`
    assert.equal(ref.imageId, 'img-' + ref.id)
    assert.equal(record?.logoUrl, publicLogo)
    assert.equal(out.logoUrl, publicLogo)
    assert.deepEqual(stored.get(ref.id), { bytes: new Uint8Array(png), mimeType: 'image/png', model: 'CompanyProfile', record: 'company', field: 'logoData' })
    assert.equal((await fetch(server.url + preview)).status, 401)
    await req(path + '/files/contactEmail', 'GET', undefined, 404)
    const image = await fetch(server.url + preview, { headers: { Cookie: cookie ?? '' }, redirect: 'manual' })
    assert.equal(image.status, 302)
    assert.equal(image.headers.get('location'), publicLogo)
    await req(path, 'PATCH', { logoData: Buffer.alloc(maxFileBytes + 1).toString('base64') }, 422)
    assert.deepEqual((await req(path)).out.logoData, out.logoData)
    assert.equal((await req(path, 'PATCH', { logoData: null, logoUrl: publicLogo })).out.logoUrl, null)
    await req(preview, 'GET', undefined, 404)
  })

  await t.test('CompanyProfile | resize small animated logos and preserve a manual replacement URL', async () => {
    const path = records('CompanyProfile', ids.CompanyProfile)
    const pixels = Buffer.alloc(12 * 8 * 4, 255)
    pixels.fill(127, 12 * 4 * 4)
    const gif = await sharp(pixels, { raw: { width: 12, height: 8, pageHeight: 4, channels: 4 } })
      .gif({ delay: [100, 150] }).toBuffer()
    const { out } = await req(path, 'PATCH', { logoData: { data: gif.toString('base64'), filename: 'animated.gif', mimeType: 'image/gif' } })
    const uploaded = Array.from(stored.values()).findLast(file => file.model === 'CompanyProfile')
    assert.ok(uploaded)
    const dimensions = await sharp(uploaded.bytes, { animated: true }).metadata()
    assert.deepEqual([dimensions.width, dimensions.pageHeight, dimensions.pages, dimensions.delay], [3240, 1080, 2, [100, 150]])
    assert.equal(out.logoData.filename, 'animated.webp')
    const resourceCount = stored.size
    await req(path, 'PATCH', { logoData: { data: gif.subarray(0, 12).toString('base64'), filename: 'broken.gif', mimeType: 'image/gif' } }, 422)
    assert.equal(stored.size, resourceCount)
    assert.equal((await req(path)).out.logoUrl, out.logoUrl)
    const manualUrl = 'https://example.test/logo.png'
    assert.equal((await req(path, 'PATCH', { logoData: null, logoUrl: manualUrl })).out.logoUrl, manualUrl)
    await req(path + '/files/logoData', 'GET', undefined, 404)
  })

  await t.test('Use Resource for media fields and compensate if a new record fails to save', async () => {
    assert.ok([...stored.values()].some(file => file.model === 'AiExpressPrompt' && file.record === ids.AiExpressPrompt && file.field === 'image'))
    const website = records('WebsiteContent', ids.WebsiteContent)
    const { out: attachment } = await req(website, 'PATCH', { data: { data: examplePng, filename: 'hero.png', mimeType: 'image/png' } })
    assert.equal(attachment.data.imagePreview, true)
    assert.ok([...stored.values()].some(file => file.model === 'WebsiteContent' && file.record === ids.WebsiteContent && file.field === 'data'))
    const { out: document } = await req(website, 'PATCH', { data: { data: 'aGk=', filename: 'note.txt', mimeType: 'text/plain' } })
    assert.deepEqual(document.data, { byteLength: 2 })
    await req(website + '/files/data', 'GET', undefined, 404)
    const count = stored.size
    const cleaned = removals.length
    await req(records('ProjectImage'), 'POST', { id: ids.ProjectImage, projectId: ids.Project, data: examplePng }, 409)
    assert.equal(stored.size, count)
    assert.equal(removals.length, cleaned + 1)
    assert.equal((await req(records('ProjectImage', ids.ProjectImage))).out.resourceFileId, 'fixture-resource')
    const legacyId = 'c'.repeat(24)
    const bytes = Buffer.from(examplePng, 'base64')
    stored.set(legacyId, { bytes, mimeType: 'image/png', model: 'ProjectImage', record: ids.ProjectImage, field: 'data' })
    const path = records('ProjectImage', ids.ProjectImage)
    await req(path, 'PATCH', { resourceFileId: legacyId })
    const file = await fetch(server.url + path + '/files/data', { headers: { Cookie: cookie ?? '' } })
    assert.equal(file.status, 200)
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes)
    assert.deepEqual((await req(records('Project', ids.Project))).out.projectImageIds, [ids.ProjectImage])
  })

  for (const [name] of [...rows].reverse().filter(([name]) => name !== 'CompanyProfile')) await t.test(name + ' | delete, detail returns 404', async () => {
    await req(records(name, ids[name]), 'DELETE', undefined, 204)
    await req(records(name, ids[name]), 'GET', undefined, 404)
  })
  await req(records('NetworkNode', ids.otherNode), 'DELETE', undefined, 204)
  await t.test('example data can be loaded twice without duplicates', async () => {
    await req('/api/examples', 'POST', {})
    await req('/api/examples', 'POST', {})
    assert.equal((await req(records('AiExpressPrompt'))).out.total, 1)
    assert.equal((await req('/api/overview')).out.applications, 1)
    assert.equal((await req(records('Partner') + '?q=สตูดิโอสมมติ')).out.total, 1)
    assert.ok((await req(records('Project') + '?q=demo-workspace-portal')).out.rows[0].projectImageIds.length === 2)
  })
  await t.test('Project album writes cover and images without losing legacy content', async () => {
    const legacy = { type: 'text', text: 'ข้อความเดิม', text_en: 'Original text' }
    const image = (await sharp({ create: { width: 64, height: 64, channels: 3, background: '#253d6a' } }).png().toBuffer()).toString('base64')
    const project = (await req(records('Project'), 'POST', {
      slug: 'album-check', title: 'Album check', contentBlocks: [legacy], albumFiles: [image, image],
    }, 201)).out
    const path = records('Project', project.id)
    assert.equal(project.projectImageIds.length, 2)
    assert.deepEqual(project.contentBlocks[0], legacy)
    const first = project.projectImageIds[0]
    const second = project.projectImageIds[1]
    const file = await fetch(server.url + records('ProjectImage', first) + '/files/data', { headers: { cookie: cookie! } })
    assert.equal(file.headers.get('Content-Type'), 'image/webp')
    await file.arrayBuffer()
    await req(path, 'PATCH', { coverUrl: '/api/public/project-images/' + first })
    await req(path, 'PATCH', { title: 'Do not persist', removeAlbumImages: [first] }, 422)
    await req(path, 'PATCH', { featured: true, albumFiles: [Buffer.from('not image').toString('base64')] }, 422)
    const saved = (await req(path, 'PATCH', { removeAlbumImages: [second], featured: true })).out
    assert.deepEqual(saved.projectImageIds, [first])
    assert.equal(saved.contentBlocks.length, 2)
    assert.equal(saved.title, 'Album check')
    assert.equal(saved.featured, true)
    cookie = (await req('/api/session', 'POST', { role: 'viewer' })).cookie
    await req(path, 'PATCH', { removeAlbumImages: [first] }, 403)
    cookie = (await req('/api/session', 'POST', { role: 'admin' })).cookie
    await req(path, 'PATCH', { coverUrl: null, removeAlbumImages: [first] })
    await req(path, 'DELETE', undefined, 204)
  })
})



