import type { DMMF } from '@prisma/client/runtime/library'
import { partnerOrganizationFields, type CatalogField } from './ui/contracts.ts'

const modelInfo: Record<string, [label: string, group: string, description: string, title: string, columns: string[]]> = {
  CompanyProfile: ['ข้อมูลบริษัท', 'เว็บไซต์', 'ชื่อ คำแนะนำ โลโก้ และช่องทางติดต่อ', 'name', ['name', 'headline', 'contactEmail']],
  WebsiteContent: ['เนื้อหาเว็บไซต์', 'เว็บไซต์', 'ข้อความไทยและอังกฤษ สื่อ และการตั้งค่าตัวอักษรตามคีย์', 'key', ['key', 'th', 'en']],
  Person: ['บุคลากร', 'เว็บไซต์', 'จัดการโปรไฟล์ ตำแหน่ง แผนก และสถานะการปฏิบัติหน้าที่', 'displayName', ['displayName', 'positionId']],
  Project: ['ผลงาน', 'เว็บไซต์', 'จัดการรายละเอียด ภาพปก อัลบั้ม และการเผยแพร่', 'title', ['title', 'slug', 'publishedAt', 'featured']],
  ProjectImage: ['รูปผลงาน', 'เว็บไซต์', 'ไฟล์ภาพของผลงานหรือรหัสอ้างอิง Resource', 'id', ['id', 'projectId', 'resourceFileId']],
  ProjectContributor: ['ผู้ร่วมโครงการ', 'เว็บไซต์', 'เชื่อมผลงานกับบุคลากรและระบุหน้าที่', 'role', ['projectId', 'personId', 'role']],
  Partner: ['พันธมิตร', 'เว็บไซต์', 'จัดการข้อมูลพันธมิตรทั้งนิติบุคคลและบุคคลธรรมดา', 'name', ['name', 'kind', 'websiteUrl', 'publishedAt']],
  Service: ['บริการ', 'เว็บไซต์', 'ข้อมูลบริการ ลิงก์ และไอคอนประกอบ', 'name', ['name', 'icon', 'publishedAt']],
  NetworkNode: ['จุดในโครงข่าย', 'เว็บไซต์', 'องค์กร ทีม หรือระบบที่ปรากฏเป็นจุดบนแผนผังหน้าเว็บไซต์', 'name', ['name', 'websiteUrl', 'publishedAt']],
  NetworkEdge: ['เส้นเชื่อมโครงข่าย', 'เว็บไซต์', 'ระบุว่าจุดต้นทางเชื่อมกับจุดปลายทางอย่างไร เช่น ส่งต่องาน หรือเชื่อมต่อข้อมูล', 'label', ['sourceId', 'targetId', 'label']],
  InternshipCohort: ['รุ่นฝึกงาน', 'ฝึกงาน', 'จัดการข้อมูล โลโก้ และสมาชิกรุ่นฝึกงาน', 'name', ['name', 'startsOn', 'endsOn']],
  InternshipCohortMember: ['สมาชิกรุ่นฝึกงาน', 'ฝึกงาน', 'เชื่อมบุคลากรกับรุ่นฝึกงานและบทบาท', 'role', ['cohortId', 'personId', 'role']],
  InternshipApplication: ['ใบสมัครฝึกงาน', 'ฝึกงาน', 'ข้อมูลผู้สมัคร รุ่นประกาศความเป็นส่วนตัว และสถานะพิจารณา', 'applicantName', ['applicantName', 'school', 'status']],
  AiExpressSoftware: ['คลังซอฟต์แวร์', 'AI Express', 'รายการซอฟต์แวร์ รุ่น และผลตรวจพิจารณา', 'title', ['title', 'repo', 'status', 'published']],
  AiExpressPrompt: ['คลังพรอมต์', 'AI Express', 'พรอมต์ ผลลัพธ์ และสถานะกลั่นกรอง', 'title', ['title', 'category', 'status']],
  AiExpressSetting: ['ตั้งค่า AI Express', 'AI Express', 'คีย์ตั้งค่า ค่าที่เก็บ และลำดับ', 'key', ['key', 'value', 'sequence']],
  AdminMember: ['บัญชีตัวอย่าง', 'ผู้ใช้และสิทธิ์', 'ข้อมูลจำลองสำหรับตรวจฟอร์มสมาชิกและการเลือกบทบาท', 'name', ['name', 'email', 'status']],
  AdminRole: ['บทบาทตัวอย่าง', 'ผู้ใช้และสิทธิ์', 'แผนก ตำแหน่ง และสิทธิ์ที่จำลองไว้', 'position', ['position', 'department', 'rank']],
  PasswordChallenge: ['คำขอรหัสผ่านตัวอย่าง', 'ผู้ใช้และสิทธิ์', 'ระเบียนจำลองสำหรับทดสอบวันหมดอายุและวัตถุประสงค์', 'email', ['email', 'purpose', 'expiresAt']],
  AdminSession: ['เซสชันตัวอย่าง', 'ผู้ใช้และสิทธิ์', 'ระเบียนจำลองสำหรับทดสอบการอ้างสมาชิกและวันหมดอายุ', 'id', ['id', 'memberId', 'expiresAt']],
}

export type Model = ReturnType<typeof createCatalog>[number]
const labels: Record<string, string> = {
  id: 'รหัสรายการ', recordCode: 'รหัสรายการ', key: 'คีย์ประจำรายการ', name: 'ชื่อ', slug: 'กำหนด URL เนื้อหา', headline: 'หัวเรื่อง', headlineAccent: 'คำเน้นในหัวเรื่อง',
  summary: 'สรุปย่อ', description: 'รายละเอียด', logoUrl: 'URL โลโก้', logoData: 'ข้อมูลไฟล์โลโก้', logoAlt: 'คำอธิบายโลโก้',
  contactEmail: 'อีเมลติดต่อ', contactPhone: 'เบอร์โทร', contactAddress: 'ที่อยู่', contactUrl: 'URL ติดต่อ', english: 'ข้อมูลภาษาอังกฤษ (JSON)',
  th: 'ข้อความภาษาไทย', en: 'ข้อความภาษาอังกฤษ', filename: 'ชื่อไฟล์', mime: 'ชนิดไฟล์ (MIME)', data: 'ข้อมูลไฟล์',
  typography: 'รูปแบบตัวอักษร (JSON)', displayName: 'ชื่อที่แสดง', title: 'ชื่อเรื่อง', biography: 'ประวัติ', photoUrl: 'ลิงก์รูปโปรไฟล์บนเว็บไซต์',
  photoAlt: 'คำอธิบายรูป', positionId: 'ตำแหน่ง', displayOrder: 'ลำดับแสดง', publishedAt: 'เผยแพร่บนเว็บไซต์', coverUrl: 'ลิงก์ภาพปก',
  coverAlt: 'คำอธิบายภาพปก', contentBlocks: 'บล็อกเนื้อหา (JSON)', projectUrl: 'URL ผลงาน', featured: 'ผลงานเด่น',
  projectId: 'ผลงาน', personId: 'บุคลากร', role: 'หน้าที่ (ไทย)', roleEn: 'หน้าที่ (อังกฤษ)', resourceFileId: 'รหัสไฟล์ Resource',
  startsOn: 'วันเริ่ม', endsOn: 'วันสิ้นสุด', cohortId: 'รุ่นฝึกงาน', websiteUrl: 'URL เว็บไซต์', icon: 'ไอคอน',
  sourceId: 'จุดต้นทาง', targetId: 'จุดปลายทาง', label: 'ป้ายกำกับ (ไทย)', labelEn: 'ป้ายกำกับ (อังกฤษ)',
  applicantName: 'ชื่อผู้สมัคร', email: 'อีเมล', school: 'สถาบัน', interestArea: 'ด้านที่สนใจ', portfolioUrl: 'URL แฟ้มผลงาน',
  privacyNoticeVersion: 'รุ่นประกาศความเป็นส่วนตัว', status: 'สถานะ', submittedAt: 'วันที่ส่ง', statusChangedAt: 'วันเปลี่ยนสถานะ',
  department: 'แผนก', position: 'ตำแหน่ง', rank: 'ลำดับตำแหน่ง', grants: 'สิทธิ์รายหมวด (JSON)', subject: 'รหัสผู้ใช้จำลอง',
  roleId: 'บทบาท', sortOrder: 'ลำดับในแผนก', memberId: 'บัญชีตัวอย่าง', expiresAt: 'วันหมดอายุ', purpose: 'วัตถุประสงค์',
  sequence: 'ลำดับ', value: 'ค่า', repo: 'คลังโค้ด', sourceUrl: 'URL ต้นทาง', version: 'รุ่น', detail: 'รายละเอียด',
  note: 'บันทึก', published: 'เผยแพร่', report: 'รายงาน (JSON)', history: 'ประวัติ (JSON)', reviewSha: 'รหัส commit ที่ตรวจ',
  reviewedAt: 'วันที่ตรวจ', category: 'หมวด', author: 'ผู้เขียน', prompt: 'พรอมต์', result: 'ผลลัพธ์', resultUrl: 'URL ผลลัพธ์',
  imageAlt: 'คำอธิบายภาพ', image: 'ข้อมูลภาพ', donation: 'ข้อมูลสนับสนุน (JSON)', reviewNote: 'บันทึกการพิจารณา',
  kind: 'ประเภทพันธมิตร',
  registeredName: 'ชื่อจดทะเบียน',
  registrationNumber: 'เลขทะเบียนนิติบุคคล / เลขประจำตัวผู้เสียภาษี',
  contactName: 'ชื่อผู้ประสานงาน',
}
const privateFields = new Set(['passwordHash', 'tokenHash', 'personnelDetails', 'profilePhoto'])
const managed = new Set([...privateFields, 'updatedAt', 'relationRevision', 'revision', 'sessionRevision', 'root', 'statusChangedAt', 'resourceImage', 'profilePhotoUpdatedAt',
  'isStaff', 'suspendedAt', 'dutyRevision', 'staffBeforeSuspension'])
const enumValues: Partial<Record<string, string[]>> = {
  ApplicationStatus: ['received', 'reviewing', 'accepted', 'closed'],
  ServiceIcon: ['web', 'systems', 'integration', 'support'],
  AiExpressSoftwareStatus: ['pending', 'reviewing', 'reviewed', 'risk'],
  AiExpressPromptStatus: ['pending', 'approved', 'rejected'],
  PartnerKind: ['organization', 'individual'],
}

export const statuses = {
  received: 'ได้รับแล้ว', reviewing: 'กำลังตรวจ', accepted: 'รับแล้ว', closed: 'ปิดแล้ว',
  pending: 'รอพิจารณา', approved: 'อนุมัติ', suspended: 'ระงับ', reviewed: 'ตรวจแล้ว', risk: 'มีความเสี่ยง', rejected: 'ไม่อนุมัติ',
  web: 'เว็บ', systems: 'ระบบ', integration: 'เชื่อมต่อระบบ', support: 'สนับสนุน', invite: 'เชิญบัญชี', reset: 'รีเซ็ตรหัสผ่าน',
}

export function createCatalog(models: readonly DMMF.Model[], source: string) {
  const modelMap = new Map(models.map(model => [model.name, model]))
  if (modelMap.size !== Object.keys(modelInfo).length) throw new Error('จำนวนโมเดลไม่ตรงกับรายการออกแบบ')
  return Object.entries(modelInfo).map(([name, info]) => {
    const model = modelMap.get(name)
    if (!model) throw new Error('ไม่พบโมเดล ' + name)
    const [label, group, description, title, columns] = info
    const table = source.match(new RegExp('model ' + name + ' \\{([\\s\\S]*?)\\n\\}'))?.[1]
    if (!table) throw new Error('ไม่พบนิยามโมเดล ' + name)
    const links = Object.fromEntries(model.fields.filter(field => field.relationFromFields?.length)
      .map(field => [field.relationFromFields?.[0], field.type]))
    if (name === 'AdminMember') links.roleId = 'AdminRole'
    if (name === 'AdminSession' || name === 'PasswordChallenge') links.memberId = 'AdminMember'
    const id = model.fields.find(field => field.isId)
    if (!id) throw new Error('ไม่พบฟิลด์รหัสของ ' + name)
    const fields: CatalogField[] = model.fields.filter(field => field.kind !== 'object' && !managed.has(field.name))
      .map(field => {
        const line = table.split('\n').find(line => line.trim().split(/\s+/)[0] === field.name)
        let choices = enumValues[field.type]
        if (name === 'AdminMember' && field.name === 'status') choices = ['pending', 'approved', 'suspended']
        if (name === 'PasswordChallenge' && field.name === 'purpose') choices = ['invite', 'reset']
        let fieldLabel = labels[field.name]
        if (!fieldLabel) throw new Error('ขาดคำอธิบายช่อง ' + name + '.' + field.name)
        if (name === 'Person' && field.name === 'title') fieldLabel = 'ตำแหน่งบนเว็บไซต์'
        if (name === 'Person' && field.name === 'slug') fieldLabel = 'ที่อยู่หน้าโปรไฟล์'
        if (name === 'InternshipCohort' && field.isId) fieldLabel = 'รหัสอ้างอิงในระบบ'
        if (name === 'Partner' && field.name === 'contactAddress') fieldLabel = 'ที่อยู่จดทะเบียน'
        return {
          name: field.name, label: fieldLabel,
          type: field.type, allowEmpty: field.name === 'reviewNote', required: field.isRequired && !field.hasDefaultValue, nullable: !field.isRequired,
          id: field.isId, generated: field.isId && field.hasDefaultValue, objectId: line?.includes('@db.ObjectId') ?? false,
          relation: links[field.name], choices, url: /Url$/.test(field.name), email: /email$/i.test(field.name),
          maxLength: name === 'Partner' ? partnerOrganizationFields[field.name] : undefined,
          default: field.name === 'reviewNote' ? '' : field.hasDefaultValue && typeof field.default !== 'object' ? field.default : undefined,
        }
      })
    return {
      name, label, group, description, title, columns, fields, collection: model.dbName, identifier: id.name,
      objectId: !!fields.find(field => field.id)?.objectId,
      unique: model.uniqueFields, safeSelect: Object.fromEntries(model.fields
        .filter(field => field.kind !== 'object' && !privateFields.has(field.name))
        .map(field => [field.name, true])),
    }
  })
}

