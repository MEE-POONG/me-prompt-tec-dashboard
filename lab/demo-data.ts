import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { Collection, DatabaseClient, DatabaseTransaction } from './database-types.ts'
import { albumImageBlock } from './project-album.ts'
import { managedProjectImagePrefix, type RecordData } from './ui/contracts.ts'

export const demoOwner = { email: 'admin@example.test', password: 'Mept-Demo-Preview-2027' }
type Store = (model: string, tx: DatabaseTransaction) => Collection<RecordData>

function projectDemoImage(palette: [string, string], variant: number) {
  const [background, accent] = palette
  const cards = (variant ? [72, 156, 240] : [132, 250, 368]).map((height, index) =>
    '<rect x="' + (435 + index * 139) + '" y="' + (510 - height) + '" width="98" height="' + height + '" rx="18" fill="' + accent + '" opacity="' + (0.65 + index * 0.14) + '"/>').join('')
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">' +
    '<rect width="1200" height="675" fill="' + background + '"/><circle cx="1090" cy="110" r="320" fill="' + accent + '" opacity=".12"/>' +
    '<rect x="115" y="108" width="970" height="459" rx="32" fill="#fff" opacity=".94"/><rect x="145" y="142" width="205" height="391" rx="18" fill="' + background + '"/>' +
    '<path d="M185 200h124m-124 53h81m-81 53h102m-102 53h72" stroke="' + accent + '" stroke-width="15" stroke-linecap="round"/>' +
    '<path d="M405 178h190m-190 45h112" stroke="' + background + '" stroke-width="17" stroke-linecap="round"/>' + cards +
    '<circle cx="930" cy="337" r="93" stroke="' + background + '" stroke-width="26" fill="none"/><path d="M930 244a93 93 0 0 1 91 113" stroke="' + accent + '" stroke-width="26" fill="none"/>' +
    '</svg>'
  return sharp(Buffer.from(svg)).webp({ quality: 86 }).toBuffer()
}

export async function seedExamples(db: DatabaseClient, store: Store) {
  const now = new Date()
  const [cover, gallery] = await Promise.all([
    projectDemoImage(['#143851', '#64d6d4'], 0), projectDemoImage(['#244738', '#a8d480'], 1),
  ])
  await db.$transaction(async tx => {
    const add = async (model: string, where: RecordData, data: RecordData) => {
      const records = store(model, tx)
      const found = await records.findFirst({ where })
      return found ?? records.create({ data })
    }
    const named = (model: string, name: string, fields: RecordData) => add(model, { name }, { name, ...fields })
    const departmentName = 'ทีมออกแบบและพัฒนา (ตัวอย่าง)'
    const department = await tx.backofficeDepartment.upsert({
      where: { nameKey: departmentName.toLowerCase() }, update: {},
      create: { id: '3bff362b-a0c6-4a12-93d3-f464ebcb32c0', name: departmentName, nameKey: departmentName.toLowerCase() },
    })
    const job = async (id: string, name: string) => tx.backofficePosition.upsert({
      where: { id }, update: {}, create: { id, name, nameKey: name.toLowerCase(), departmentId: department.id, grants: [] },
    })
    const designer = await job('0ff297df-eba1-4e4b-a7dd-9128673c1e01', 'นักออกแบบผลิตภัณฑ์')
    const developer = await job('0ff297df-eba1-4e4b-a7dd-9128673c1e02', 'นักพัฒนาเว็บไซต์')
    const person = (slug: string, firstName: string, lastName: string, position: { id: string; name: string }, index: number) =>
      add('Person', { slug }, { slug, displayName: firstName + ' ' + lastName, title: position.name, positionId: position.id, isStaff: true,
        publishedAt: now, biography: 'โปรไฟล์สมมติสำหรับทดลองจัดการทีม', personnelDetails: { details: {
          firstName, lastName, email: 'person-' + index + '@example.test', startDate: '2026-12-01', status: 'active',
        } } })
    const first = await person('demo-product-designer', 'สมมติ', 'ออกแบบ', designer, 1)
    const second = await person('demo-web-developer', 'สมมติ', 'พัฒนา', developer, 2)
    await add('CompanyProfile', { id: 'company' }, {
      id: 'company', name: 'ME PROMPT TEC (ตัวอย่าง)', headline: 'ออกแบบระบบสำหรับทีม', summary: 'ทีมพัฒนาเว็บไซต์และเครื่องมือสำหรับองค์กร',
      contactEmail: 'hello@example.test',
    })
    await add('WebsiteContent', { key: 'home.hero.title' }, { key: 'home.hero.title', th: 'เทคโนโลยีที่ออกแบบเพื่อคนทำงาน', en: 'Technology for real work' })
    const project = await add('Project', { slug: 'demo-workspace-portal' }, {
      slug: 'demo-workspace-portal', title: 'พอร์ทัลทีมงาน (ตัวอย่าง)', summary: 'รวมสถานะงานและข้อมูลของทีมไว้หน้าเดียว',
      description: '## ภาพรวม\nทีมดู **งานที่กำลังดำเนินการ** และเปิดรายละเอียดจากหน้าเดียว\n\n- สรุปสถานะโครงการ\n- ติดตามงานตามทีม',
      coverUrl: managedProjectImagePrefix + '958ceb56-16db-400f-8e99-72995e70eec1',
      contentBlocks: [albumImageBlock('958ceb56-16db-400f-8e99-72995e70eec2')], featured: true, publishedAt: now,
    })
    await add('ProjectImage', { id: '958ceb56-16db-400f-8e99-72995e70eec1' },
      { id: '958ceb56-16db-400f-8e99-72995e70eec1', projectId: project.id, data: cover })
    await add('ProjectImage', { id: '958ceb56-16db-400f-8e99-72995e70eec2' },
      { id: '958ceb56-16db-400f-8e99-72995e70eec2', projectId: project.id, data: gallery })
    const contributor = { projectId: project.id, personId: first.id }
    await add('ProjectContributor', contributor, { ...contributor, role: 'ออกแบบประสบการณ์ใช้งาน' })
    await named('Partner', 'สตูดิโอสมมติ (ตัวอย่าง)', {
      kind: 'organization', description: 'พันธมิตรด้านออกแบบและทดลองผลิตภัณฑ์ดิจิทัล', websiteUrl: 'https://studio.example.test', publishedAt: now,
      registeredName: 'บริษัท สตูดิโอสมมติ จำกัด', registrationNumber: '0000000000000', contactName: 'ทีมประสานงานตัวอย่าง',
      contactEmail: 'studio@example.test', contactAddress: '99 ถนนตัวอย่าง เขตตัวอย่าง 00000',
    })
    await named('Service', 'วางระบบงานทีม (ตัวอย่าง)', { description: 'รวบรวมข้อมูลและปรับกระบวนการทำงาน', icon: 'systems', publishedAt: now })
    const nodeOne = await named('NetworkNode', 'ทีมผลิตภัณฑ์ (ตัวอย่าง)', { description: 'ออกแบบและพัฒนาระบบ', publishedAt: now })
    const nodeTwo = await named('NetworkNode', 'ทีมสนับสนุน (ตัวอย่าง)', { description: 'ดูแลการนำระบบไปใช้งาน', publishedAt: now })
    const edge = { sourceId: nodeOne.id, targetId: nodeTwo.id }
    await add('NetworkEdge', edge, { ...edge, label: 'ส่งต่องาน', labelEn: 'Handoff' })
    const cohort = await add('InternshipCohort', { slug: 'demo-internship' }, {
      slug: 'demo-internship', name: 'ฝึกงานพัฒนาเว็บ (ตัวอย่าง)', description: 'ฝึกพัฒนาเว็บไซต์และทดสอบในทีม',
      startsOn: new Date('2026-12-01'), endsOn: new Date('2027-03-01'), publishedAt: now,
    })
    const member = { cohortId: cohort.id, personId: second.id }
    await add('InternshipCohortMember', member, { ...member, role: 'พัฒนาหน้าจอ' })
    await add('InternshipApplication', { email: 'intern@example.test' }, {
      applicantName: 'ผู้สมัครตัวอย่าง', email: 'intern@example.test', school: 'สถาบันตัวอย่าง', interestArea: 'ออกแบบเว็บ', privacyNoticeVersion: 'demo-v1',
    })
    await add('AiExpressSoftware', { repo: 'demo/workspace-tools' }, {
      title: 'ชุดเครื่องมือจัดการงาน (ตัวอย่าง)', repo: 'demo/workspace-tools', sequence: 1, status: 'reviewing', submittedAt: now,
    })
    await add('AiExpressPrompt', { email: 'writer@example.test' }, {
      title: 'สรุปความคืบหน้าโครงการ (ตัวอย่าง)', category: 'งานทีม', author: 'นักทดสอบ', email: 'writer@example.test',
      prompt: 'สรุปงานที่เสร็จแล้วและงานถัดไปจากบันทึกทีม', result: 'สรุปแยกตามสถานะ', status: 'pending', reviewNote: '', revision: randomUUID(), submittedAt: now,
    })
    await add('AiExpressSetting', { key: 'demo.welcome' }, { key: 'demo.welcome', value: 'ข้อความต้อนรับสำหรับเดโม', sequence: 1 })
    for (const account of [{
      email: 'reviewer@example.test', status: 'approved', firstName: 'ผู้ตรวจ', lastName: 'ตัวอย่าง', role: 'viewer',
    }, {
      email: 'new-member@example.test', status: 'pending', firstName: 'สมาชิก', lastName: 'รออนุมัติ', role: 'viewer',
    }]) await tx.backofficeAccount.upsert({
      where: { email: account.email }, update: {}, create: { ...account, googleSub: 'demo:' + account.email },
    })
  })
}
