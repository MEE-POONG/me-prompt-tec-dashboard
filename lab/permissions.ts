import type { Model } from './catalog.ts'
import type { StoredProfile } from './database-types.ts'
import type { RecordData, Role } from './ui/contracts.ts'
import { permissionForField, permissionLabels, type Grant, type Permission, type PermissionResource, type ProfileRole } from './ui/management-contracts.ts'

const categories = ['เว็บไซต์', 'ฝึกงาน', 'AI Express']

function contentPermissions(role: Role, model: Model): Permission[] {
  if (role === 'viewer') {
    return model.group === 'เว็บไซต์' || model.group === 'AI Express' && !['AiExpressPrompt', 'AiExpressSoftware'].includes(model.name) ? ['view'] : []
  }
  if (role === 'editor' && !categories.includes(model.group)) return []
  const actions: Permission[] = ['view', 'create', 'update']
  if (role === 'admin' && model.name !== 'CompanyProfile') actions.push('delete')
  if (model.fields.some(field => permissionForField(model.name, field.name) === 'publish')) actions.push('publish')
  if (model.fields.some(field => permissionForField(model.name, field.name) === 'approve')) actions.push('approve')
  return actions
}

export function permissionResources(catalog: Model[]): PermissionResource[] {
  const row = (key: string, label: string, admin: Permission[], editor: Permission[], viewer = editor): PermissionResource =>
    ({ key, label, group: 'จัดการระบบ', roles: { admin, editor, viewer } })
  return [
    row('Reports', 'รายงาน', ['view', 'export'], ['view', 'export']),
    row('Users', 'ผู้ใช้งานและสิทธิ์', ['view', 'create', 'update', 'approve', 'manage'], []),
    row('Settings', 'ตั้งค่าระบบ', ['view', 'update', 'manage'], ['view', 'update']),
    ...catalog.map(model => ({
      key: model.name, label: model.label, group: model.group,
      roles: { admin: contentPermissions('admin', model), editor: contentPermissions('editor', model), viewer: contentPermissions('viewer', model) },
    })),
  ]
}

export function validateGrants(value: unknown, resources: PermissionResource[], role: ProfileRole): Grant[] | null {
  if (!Array.isArray(value) || value.length > resources.length) return null
  const grants = new Map<string, Permission[]>()
  for (const row of value) {
    if (!row || typeof row !== 'object' || typeof row.resource !== 'string' || grants.has(row.resource) || !Array.isArray(row.actions)) return null
    const allowed = resources.find(resource => resource.key === row.resource)?.roles[role]
    if (!allowed || row.actions.length > allowed.length ||
      !row.actions.every((action: unknown) => typeof action === 'string' && Object.hasOwn(permissionLabels, action) && allowed.includes(action as Permission)) ||
      new Set(row.actions).size !== row.actions.length || row.actions.length && !row.actions.includes('view')) return null
    grants.set(row.resource, row.actions)
  }
  return [...grants].map(([resource, actions]) => ({ resource, actions }))
}

export function permissionCheck(resources: PermissionResource[], role: Role, profileId?: string | null, profile?: StoredProfile | null) {
  const defaults = new Map(resources.map(resource => [resource.key, resource.roles[role]]))
  const grants = profileId && role !== 'admin' && profile?.baseRole === role ? validateGrants(profile.grants, resources, role) : null
  const restricted = new Map(grants?.map(grant => [grant.resource, grant.actions]))
  return (resource: string, action: Permission) => defaults.get(resource)?.includes(action) === true &&
    (!profileId || role === 'admin' || restricted.get(resource)?.includes(action) === true)
}

export function positionResources(resources: PermissionResource[]): PermissionResource[] {
  return resources.filter(resource => resource.roles.editor.length).map(resource => ({
    ...resource,
    roles: {
      ...resource.roles,
      editor: resource.roles.admin.includes('delete') ? [...resource.roles.editor, 'delete'] : resource.roles.editor,
    },
  }))
}

export function positionPermissionCheck(resources: PermissionResource[], value: unknown) {
  const grants = validateGrants(value, resources, 'editor')
  const selected = new Map(grants?.map(grant => [grant.resource, grant.actions]))
  return (resource: string, action: Permission) => selected.get(resource)?.includes(action) === true
}

export function recordPermission(method?: string): Permission | undefined {
  if (method === 'GET') return 'view'
  if (method === 'POST') return 'create'
  if (method === 'PATCH') return 'update'
  if (method === 'DELETE') return 'delete'
}

export function changesRestrictedField(model: string, body: RecordData | null, can: ReturnType<typeof permissionCheck>) {
  return body && Object.keys(body).some(field => {
    const action = permissionForField(model, field)
    return action && !can(model, action)
  })
}
