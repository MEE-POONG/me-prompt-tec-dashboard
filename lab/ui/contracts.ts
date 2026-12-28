export type Role = 'admin' | 'editor' | 'viewer'
export type Session = {
  role: Role | null
  onboarding: boolean
  account: { email: string; firstName: string; lastName: string } | null
  googleEnabled: boolean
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
}

export type RecordData = Record<string, unknown>
export type RecordPage = { rows: RecordData[]; total: number; size: number }
export type Api = <T = unknown>(url: string, method?: string, body?: unknown) => Promise<T>
