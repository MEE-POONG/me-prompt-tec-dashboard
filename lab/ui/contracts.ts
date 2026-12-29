export const maxFileBytes = 5 * 1024 * 1024
export const fileLimitLabel = maxFileBytes / (1024 * 1024) + ' MB'
export const maxRecordCodeLength = 120
export const googleRequestPath = '/api/account/request/google'
export const googleNotices = {
  loginFailed: 'google',
  requestNeeded: 'google-request',
  requestFailed: 'google-request-failed',
  requestSent: 'google-request-sent',
} as const
export type GoogleNotice = (typeof googleNotices)[keyof typeof googleNotices]

export type Role = 'admin' | 'editor' | 'viewer'
export type Session = {
  role: Role | null
  onboarding: boolean
  account: { email: string; firstName: string; lastName: string } | null
  googleEnabled: boolean
  dataSource?: 'test' | 'website'
  accountSource?: 'local' | 'shared'
}

export type AccountRequest = {
  email: string
  firstName: string
  lastName: string
  requestedAt: string
  role: Role
  status: string
  approvalMail: string
  onboardingRequired: boolean
  canRetry: boolean
  expired: boolean
  mailAllowed: boolean
}

export type CatalogField = {
  name: string
  label: string
  type: string
  allowEmpty: boolean
  required: boolean
  nullable: boolean
  id: boolean
  generated: boolean
  objectId: boolean
  relation?: string
  choices?: string[]
  url: boolean
  email: boolean
  default?: unknown
}

export type CatalogEntry = {
  name: string
  label: string
  group: string
  description: string
  title: string
  columns: string[]
  fields: CatalogField[]
  identifier: string
  canCreate: boolean
  canEdit: boolean
  canDelete: boolean
  canPublish?: boolean
  canApprove?: boolean
  personnelForm?: boolean
}

export type RecordData = Record<string, unknown>
export type RecordPage = { rows: RecordData[]; total: number; size: number }
export type Api = <T = unknown>(url: string, method?: string, body?: unknown) => Promise<T>
