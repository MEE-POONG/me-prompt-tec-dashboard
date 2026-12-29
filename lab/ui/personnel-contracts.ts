export const personnelTypes = {
  employee: 'พนักงาน', intern: 'นักศึกษาฝึกงาน', contributor: 'ผู้ร่วมโปรเจกต์', advisor: 'ที่ปรึกษา', partner: 'พันธมิตร',
} as const
export type PersonnelType = keyof typeof personnelTypes
export function isPersonnelType(value: unknown): value is PersonnelType {
  return typeof value === 'string' && Object.hasOwn(personnelTypes, value)
}
export const needsWorkDetails = (type: string) => type === 'employee' || type === 'intern'
export const personnelStatuses = { active: 'ปฏิบัติงาน', inactive: 'พ้นสภาพ' } as const
export const personnelLabels = {
  prefix: 'คำนำหน้าชื่อ', firstName: 'ชื่อ', lastName: 'นามสกุล', nickname: 'ชื่อเล่น', birthDate: 'วันเกิด',
  phone: 'เบอร์โทรศัพท์', email: 'อีเมล', type: 'ประเภทบุคลากร', department: 'แผนก', position: 'ตำแหน่ง',
  startDate: 'วันที่เริ่มงาน', status: 'สถานะการทำงาน', school: 'สถานศึกษา', major: 'สาขาวิชา',
  studentCode: 'รหัสนักศึกษา', endDate: 'วันที่สิ้นสุดการฝึกงาน',
} as const
export type PersonnelField = keyof typeof personnelLabels
export type PersonnelDetails = {
  prefix: string; firstName: string; lastName: string; nickname: string; birthDate: string; phone: string; email: string
  type: PersonnelType; department: string; position: string; startDate: string; status: keyof typeof personnelStatuses
  school?: string; major?: string; studentCode?: string; endDate?: string
}
export type PersonnelOptions = { departments: string[]; positions: string[] }
export type PersonnelRecord = { id: string; code: string; details: PersonnelDetails | null; photoUrl: string | null; websitePhotoUrl: string | null }

export class PersonnelValidationError extends Error {
  readonly field: PersonnelField
  constructor(field: PersonnelField, message: string) { super(message); this.field = field }
}

export function validatePersonnel(source: unknown): PersonnelDetails {
  const input = source && typeof source === 'object' && !Array.isArray(source) ? source as Record<string, unknown> : {}
  const invalid = (field: PersonnelField, message: string): never => {
    throw new PersonnelValidationError(field, personnelLabels[field] + ' ' + message)
  }
  const text = (field: PersonnelField, required = false, limit = 120) => {
    const raw = input[field] ?? ''
    if (typeof raw !== 'string') return invalid(field, 'ต้องเป็นข้อความ')
    const value = raw.trim()
    if (required && !value) return invalid(field, 'ต้องกรอก')
    if (value.length > limit) return invalid(field, 'ยาวเกิน ' + limit + ' ตัวอักษร')
    if (/[\u0000-\u001f\u007f]/.test(value)) return invalid(field, 'ต้องเป็นข้อความบรรทัดเดียว')
    return value
  }
  const date = (field: 'birthDate' | 'startDate' | 'endDate', required = false) => {
    const value = text(field, required, 10)
    if (!value) return value
    const calendar = new Date(value + 'T00:00:00Z')
    if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+calendar) || calendar.toISOString().slice(0, 10) !== value) {
      return invalid(field, 'รูปแบบวันที่ไม่ถูกต้อง')
    }
    return value
  }
  const prefix = text('prefix', false, 40)
  const firstName = text('firstName', true)
  const lastName = text('lastName', true)
  const nickname = text('nickname', false, 60)
  const birthDate = date('birthDate')
  const now = new Date()
  const today = new Date(+now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  if (birthDate > today) invalid('birthDate', 'ต้องไม่เป็นวันที่ในอนาคต')
  const phone = text('phone', false, 32)
  const phoneDigits = phone.replace(/\D/g, '')
  if (phone && (!/^\+?[0-9 ()-]+$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15)) invalid('phone', 'รูปแบบหมายเลขไม่ถูกต้อง')
  const email = text('email', false, 254)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid('email', 'รูปแบบอีเมลไม่ถูกต้อง')
  const type = text('type', true)
  if (!isPersonnelType(type)) return invalid('type', 'เลือกประเภทจากรายการ')
  const department = text('department', needsWorkDetails(type))
  const position = text('position', needsWorkDetails(type))
  const startDate = date('startDate', needsWorkDetails(type))
  const status = text('status', true)
  if (status !== 'active' && status !== 'inactive') return invalid('status', 'เลือกสถานะจากรายการ')
  const details: PersonnelDetails = { prefix, firstName, lastName, nickname, birthDate, phone, email, type, department, position, startDate, status }
  if (type === 'intern') {
    details.school = text('school', true, 180)
    details.major = text('major', true, 180)
    details.studentCode = text('studentCode', true, 60)
    details.endDate = date('endDate', true)
    if (details.endDate < startDate) invalid('endDate', 'ต้องไม่น้อยกว่าวันที่เริ่มงาน')
  }
  return details
}
