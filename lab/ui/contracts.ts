export const maxFileBytes = 5 * 1024 * 1024
export const maxFileBase64Length = Math.ceil(maxFileBytes / 3) * 4
export const fileLimitLabel = maxFileBytes / (1024 * 1024) + ' MB'
export const maxRecordCodeLength = 120
export const partnerOrganizationFields: Readonly<Record<string, number>> = {
  registeredName: 200,
  registrationNumber: 64,
  contactName: 160,
  contactEmail: 254,
  contactPhone: 80,
  contactAddress: 1200,
}
export const maxAlbumUploads = 4
export const maxProjectBlocks = 32
export const managedProjectImagePrefix = '/api/public/project-images/'
export const managedProjectImageId = (url: string) => url.startsWith(managedProjectImagePrefix) &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(url.slice(managedProjectImagePrefix.length))
  ? url.slice(managedProjectImagePrefix.length) : null

export function referencedProjectImages(row: RecordData) {
  const blocks = Array.isArray(row.contentBlocks) ? row.contentBlocks : []
  return new Set([row.coverUrl, ...blocks.map(block => block?.url)].flatMap(url => {
    if (typeof url !== 'string') return []
    try {
      const id = managedProjectImageId(new URL(url, 'http://localhost').pathname)
      return id ? [id] : []
    } catch { return [] }
  }))
}
export const profileAvatarPath = '/api/manage/me/avatar'
export const profileAvatarUrl = (id?: string | null) => id ? profileAvatarPath + '?v=' + encodeURIComponent(id) : null
export const googleRequestPath = '/api/account/request/google'
export const accountPasswordMin = 8
export const accountPasswordMax = 128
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
  account: { email: string; firstName: string; lastName: string; linked?: boolean; positionLabel?: string; avatarUrl?: string | null } | null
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
  maxLength?: number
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
  canManagePersonnel?: boolean
}

export type RecordData = Record<string, unknown>
export type RecordPage = { rows: RecordData[]; total: number; unfilteredTotal?: number; parent?: string; page: number; size: number }
export type Api = <T = unknown>(url: string, method?: string, body?: unknown) => Promise<T>
