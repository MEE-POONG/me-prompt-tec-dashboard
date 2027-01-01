import type { Role } from './contracts.js'

export const managementLabels = { reports: 'รายงาน', users: 'ผู้ใช้งานและสิทธิ์', settings: 'ตั้งค่าระบบ' }
export type ManagementAccess = { reports: boolean; settings: boolean; settingsWrite: boolean; users: boolean }
const publishedFields = new Set(['publishedAt', 'published'])
const reviewModels = new Set(['InternshipApplication', 'AiExpressSoftware', 'AiExpressPrompt'])
const reviewFields = new Set(['status', 'reviewNote', 'reviewedAt', 'reviewSha', 'report', 'history'])
export function permissionForField(model: string, field: string) {
  if (publishedFields.has(field)) return 'publish'
  if (reviewModels.has(model) && reviewFields.has(field)) return 'approve'
  return null
}
export const permissionLabels = {
  view: 'ดู', create: 'เพิ่ม', update: 'แก้ไข', delete: 'ลบ',
  publish: 'เผยแพร่', approve: 'อนุมัติ', export: 'ส่งออก', manage: 'จัดการขั้นสูง',
}
export type Permission = keyof typeof permissionLabels
export type Grant = { resource: string; actions: Permission[] }
export type ProfileRole = Exclude<Role, 'admin'>
export type PermissionProfile = { id: string; name: string; baseRole: ProfileRole; grants: Grant[]; revision: number }
export type PermissionResource = { key: string; label: string; group: string; roles: Record<Role, Permission[]> }
export type Department = { id: string; name: string; revision: number }
export type Position = Department & { departmentId: string; grants: Grant[] }
export type Organization = { departments: Department[]; positions: Position[]; resources: PermissionResource[] }
export const profileSkillLimit = 1600
export type PersonalProfile = {
  email: string; firstName: string; lastName: string; codingSkills: string; skills: string; revision: number
  avatarUrl: string | null; department: string | null; position: string | null; recoveryAllowed: boolean
}

export const preferenceOptions = {
  theme: ['system', 'crystal', 'midnight', 'aurora', 'sunset'],
  motion: ['full', 'reduced', 'off'],
  accent: ['theme', 'blue', 'violet', 'rose'],
  sidebar: ['standard', 'contrast'],
  density: ['standard', 'compact'],
  text: ['standard', 'large'],
  language: ['th', 'en'],
  dateStyle: ['medium', 'short', 'long'],
  timeStyle: ['short', 'medium'],
} as const
export type Preferences = {
  [K in keyof typeof preferenceOptions]: typeof preferenceOptions[K][number]
} & {
  timeZone: string
  logoMotion: boolean
  pageMotion: boolean
  dashboardMotion: boolean
  recordNotices: boolean
  accountNotices: boolean
}
export const defaultPreferences: Preferences = {
  theme: 'midnight', motion: 'full', accent: 'theme', sidebar: 'standard', density: 'standard', text: 'standard',
  language: 'th', dateStyle: 'medium', timeStyle: 'short', timeZone: '',
  logoMotion: true, pageMotion: true, dashboardMotion: true, recordNotices: true, accountNotices: true,
}
export type SavedPreferences = { values: Preferences | null; revision: number }
export type GeneralSettings = {
  social: { label: string; href: string }[]
  language: Preferences['language']; timeZone: string
  dateStyle: Preferences['dateStyle']; timeStyle: Preferences['timeStyle']
}
export const defaultGeneral: GeneralSettings = {
  social: [], language: 'th', timeZone: '', dateStyle: 'medium', timeStyle: 'short',
}
export type ManagedUser = {
  email: string; firstName: string; lastName: string; role: Role; status: string; revision: number
  requestedAt: string; lastLoginAt: string | null; permissionProfile: string | null
  profileRevision: number
  onboardingRequired: boolean; protected: boolean; mailAllowed: boolean
}
export type ManagedUserDetail = Pick<ManagedUser, 'firstName' | 'lastName' | 'email' | 'status' | 'role' |
  'requestedAt' | 'lastLoginAt' | 'onboardingRequired'> & {
  temporaryUntil: string | null; permissionProfileName: string | null
  personnelLinked: boolean; personnelBlocked: boolean; department: string | null; position: string | null
}
export type SessionSummary = { count: number; nextExpiry: string | null }
export type AuditEvent = { id: string; actor: string; target: string; action: string; occurredAt: string; detail: string }
export const auditLabels: Record<string, string> = {
  login: 'เริ่มเซสชัน', approve: 'อนุมัติบัญชี', invite: 'เพิ่มบัญชี', accountUpdate: 'แก้ไขบัญชี',
  reset: 'ส่งรหัสผ่านชั่วคราว', passwordChanged: 'ตั้งรหัสผ่านใหม่', profileCreate: 'สร้างชุดสิทธิ์', profileUpdate: 'แก้ไขชุดสิทธิ์',
  sessionRevoke: 'เพิกถอนเซสชัน', preferences: 'ปรับการตั้งค่า', general: 'แก้ไขช่องทางบริษัท',
}
export const reportPeriods = ['day', 'week', 'month', 'year'] as const
export type ReportPeriod = typeof reportPeriods[number]
export type ReportSeries = { id: string; label: string; total: number; previous: number; buckets: number[] }
export type AnalyticsReport = {
  start: string; end: string; previousStart: string; previousEnd: string
  periods: string[]; series: ReportSeries[]; unavailable: string[]; canExport: boolean
}
