import { roleName } from './account-ui.js'
import type { Api, Role } from './contracts.js'
import { actionButton, element, icon, messageOf } from './dom.js'
import {
  auditLabels, permissionLabels, type AuditEvent, type Grant, type ManagedUser, type ManagedUserDetail,
  type Permission, type PermissionProfile, type PermissionResource, type ProfileRole, type SessionSummary,
} from './management-contracts.js'

export const html = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
const stateLabel: Record<string, string> = { approved: 'ใช้งาน', pending: 'รออนุมัติ', suspended: 'ระงับ' }
const roles = ['viewer', 'editor'] as const
const permissions = Object.keys(permissionLabels) as Permission[]
const format = (value?: string | null) => value ? new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
type Page<T> = { rows: T[]; total: number; page: number; size: number }
type ActivityPage = Page<AuditEvent> & { active?: SessionSummary }
export type ManagementDialog = {
  api: Api
  dialog: HTMLDialogElement
  showDialog: (title: string, meta: string) => number
  notify: (message: string) => void
}
const primary = (label: string) => '<button class="primary" type="submit">' + label + '</button>'
const cancel = '<button type="button" data-cancel>ยกเลิก</button>'
const roleOptions = (selected?: string) => roles.map(role => '<option value="' + role + '"' +
  (selected === role ? ' selected' : '') + '>' + roleName(role) + '</option>').join('')
const error = (message: unknown) => '<div class="message error" role="alert">' + html(messageOf(message)) + '</div>'
const profileNameField = (name = '') => '<label class="full">ชื่อชุดสิทธิ์ <input name="name" required maxlength="80" ' +
  'placeholder="เช่น ทีมดูแลเนื้อหา" value="' + html(name) + '"></label>'

function accountFields(user?: ManagedUser) {
  return '<label class="full">อีเมล <input name="email" type="email" required maxlength="254" placeholder="เช่น name@example.com"' +
    (user ? ' readonly value="' + html(user.email) + '"' : '') + '></label>' +
    '<label>ชื่อ <input name="firstName" maxlength="80" placeholder="เช่น สมหญิง" value="' + html(user?.firstName) + '"></label>' +
    '<label>นามสกุล <input name="lastName" maxlength="80" placeholder="เช่น ใจดี" value="' + html(user?.lastName) + '"></label>'
}

export function formDialog(ui: ManagementDialog, title: string, meta: string, fields: string, submit: string, save: (data: FormData) => Promise<void>) {
  ui.showDialog(title, meta)
  const outlet = element('#dialog-body', ui.dialog)
  outlet.innerHTML = '<form><div class="fields">' + fields + '</div><div class="form-error" role="alert"></div>' +
    '<div class="dialog-actions">' + cancel + primary(submit) + '</div></form>'
  const form = element<HTMLFormElement>('form', outlet)
  const cancelButton = element<HTMLButtonElement>('[data-cancel]', form)
  const submitButton = element<HTMLButtonElement>('[type=submit]', form)
  cancelButton.onclick = () => ui.dialog.close()
  form.onsubmit = async event => {
    event.preventDefault()
    if (submitButton.disabled) return
    const feedback = element('.form-error', form)
    feedback.textContent = ''
    const dismiss = element<HTMLButtonElement>('.x', ui.dialog)
    const lock = [submitButton, cancelButton, dismiss]
    const label = submitButton.textContent
    submitButton.textContent = 'กำลังบันทึก…'
    form.setAttribute('aria-busy', 'true')
    lock.forEach(button => button.disabled = true)
    const preventCancel = (cancelEvent: Event) => cancelEvent.preventDefault()
    ui.dialog.addEventListener('cancel', preventCancel)
    try {
      await save(new FormData(form))
      if (form.isConnected && ui.dialog.open) ui.dialog.close()
    } catch (cause) { if (form.isConnected) feedback.textContent = messageOf(cause) }
    finally {
      ui.dialog.removeEventListener('cancel', preventCancel)
      submitButton.textContent = label
      form.removeAttribute('aria-busy')
      if (form.isConnected) lock.forEach(button => button.disabled = false)
    }
  }
  return form
}

export function grantTable(resources: PermissionResource[], role: Role, grants?: Grant[]) {
  const selected = new Map(grants?.map(grant => [grant.resource, grant.actions]))
  const actions = permissions.filter(action => resources.some(resource => resource.roles[role].includes(action)))
  return '<div class="table-wrap permission-matrix"><table><thead><tr><th scope="col">เมนู / ข้อมูล</th>' +
    actions.map(key => '<th scope="col">' + permissionLabels[key] + '</th>').join('') + '</tr></thead><tbody>' +
    resources.map(resource => '<tr><th scope="row">' + html(resource.label) + '</th>' +
      actions.map(action => '<td>' + (resource.roles[role].includes(action) ?
        '<input type="checkbox" name="' + html(resource.key + ':' + action) + '" aria-label="' + html(resource.label + ' · ' + permissionLabels[action]) +
        '"' + (!grants || selected.get(resource.key)?.includes(action) ? ' checked' : '') + (grants ? '' : ' disabled') + '>' : '—') + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>'
}

export function enforceGrantView(form: HTMLFormElement) {
  form.addEventListener('change', event => {
    const box = event.target
    if (!(box instanceof HTMLInputElement) || box.type !== 'checkbox') return
    const [key, action] = box.name.split(':')
    const view = form.elements.namedItem(key + ':view')
    if (!(view instanceof HTMLInputElement)) return
    if (action !== 'view' && box.checked) view.checked = true
    if (action === 'view' && !box.checked) {
      for (const item of form.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) if (item.name.startsWith(key + ':')) item.checked = false
    }
  })
}

export const readGrants = (data: FormData, resources: PermissionResource[]): Grant[] => resources.map(({ key }) => ({
  resource: key, actions: permissions.filter(action => data.has(key + ':' + action)),
})).filter(row => row.actions.length)

const detailItems = (items: [string, unknown][]) => '<dl class="detail">' + items.map(([label, value]) =>
  '<div><dt>' + html(label) + '</dt><dd>' + html(value || value === 0 ? value : '—') + '</dd></div>').join('') + '</dl>'

const activityLoading = (label: string) => '<p class="sr-only" role="status">' + label + '</p>' +
  '<div class="account-activity-skeleton" aria-hidden="true">' + '<span class="skeleton"></span>'.repeat(4) + '</div>'

function loadFailure(outlet: HTMLElement, cause: unknown, retry: () => void) {
  outlet.innerHTML = '<div class="message"><p class="error" role="alert">' + html(messageOf(cause)) +
    '</p><button type="button">ลองอีกครั้ง</button></div>'
  element<HTMLButtonElement>('button', outlet).onclick = retry
}

function renderActivity(outlet: HTMLElement, read: (page: number) => Promise<ActivityPage>, accountOnly = false) {
  let page = 1
  async function load() {
    outlet.setAttribute('aria-busy', 'true')
    if (!outlet.hasChildNodes() || outlet.querySelector('[role=alert]')) outlet.innerHTML = activityLoading('กำลังโหลดประวัติ')
    try {
      const { rows, total, size, active } = await read(page)
      if (!outlet.isConnected) return
      const sessions = active ? detailItems([
        ['เซสชันที่ยังใช้งานได้', active.count], ['เซสชันถัดไปหมดอายุ', format(active.nextExpiry)],
      ]) + '<div class="panel-head"><h3>ประวัติเซสชัน</h3></div>' : ''
      const table = '<div class="table-wrap"><table><thead><tr><th scope="col">เวลา</th><th scope="col">เหตุการณ์</th>' +
        '<th scope="col">ผู้ดำเนินการ</th>' + (accountOnly ? '' : '<th scope="col">บัญชีหรือรายการ</th>') + '</tr></thead><tbody>' + rows.map(row => {
        const detail = active && row.action === 'sessionRevoke' && /^\d+$/.test(row.detail) ? row.detail + ' เซสชัน' : row.detail
        return '<tr><td>' + html(format(row.occurredAt)) + '</td><td>' + html(auditLabels[row.action] ?? row.action) +
          (detail ? '<br><small>' + html(detail) + '</small>' : '') + '</td><td>' + html(row.actor || '—') +
          '</td>' + (accountOnly ? '' : '<td>' + html(row.target || '—') + '</td>') + '</tr>'
      }).join('') + '</tbody></table></div>'
      outlet.innerHTML = sessions + (rows.length ? table : '<div class="message">' + (active ? 'ยังไม่มีประวัติเซสชัน' : 'ยังไม่มีประวัติ') + '</div>')
      if (total > size) {
        outlet.insertAdjacentHTML('beforeend', '<div class="pager"><span>หน้า ' + page + '</span><div class="management-actions">' +
          '<button type="button" data-prev' + (page === 1 ? ' disabled' : '') + '>ก่อนหน้า</button><button type="button" data-next' +
          (page * size >= total ? ' disabled' : '') + '>ถัดไป</button></div></div>')
        element<HTMLButtonElement>('[data-prev]', outlet).onclick = () => { if (outlet.getAttribute('aria-busy') === 'false') { page--; void load() } }
        element<HTMLButtonElement>('[data-next]', outlet).onclick = () => { if (outlet.getAttribute('aria-busy') === 'false') { page++; void load() } }
      }
    } catch (cause) { if (outlet.isConnected) loadFailure(outlet, cause, load) }
    finally { outlet.setAttribute('aria-busy', 'false') }
  }
  void load()
}

export function renderAudit(outlet: HTMLElement, api: Api, target = '') {
  renderActivity(outlet, page => {
    const query = new URLSearchParams({ page: String(page), ...(target && { target, scope: 'account' }) })
    return api<ActivityPage>('/api/manage/audit?' + query)
  }, Boolean(target))
}

function showAccountDetails(ui: ManagementDialog, user: ManagedUser) {
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim()
  ui.showDialog('ข้อมูลบัญชี ' + (name || user.email), name ? user.email : '')
  const outlet = element('#dialog-body', ui.dialog)
  const sections = [
    ['overview', 'รายละเอียดบัญชี'], ['sessions', 'เซสชัน'], ['history', 'ประวัติบัญชี'],
  ]
  outlet.innerHTML = '<div class="management-tabs" role="tablist" aria-label="ข้อมูลบัญชี">' + sections.map(([key, label]) =>
    '<button type="button" id="account-tab-' + key + '" role="tab" aria-controls="account-panel-' + key + '">' + label + '</button>').join('') + '</div>' +
    sections.map(([key]) => '<div class="account-activity" role="tabpanel" id="account-panel-' + key + '" aria-labelledby="account-tab-' + key + '" tabindex="0" hidden></div>').join('')
  const tabs = [...outlet.querySelectorAll<HTMLButtonElement>('[role=tab]')]
  const panels = [...outlet.querySelectorAll<HTMLElement>('[role=tabpanel]')]

  async function overview(panel: HTMLElement) {
    panel.setAttribute('aria-busy', 'true')
    panel.innerHTML = activityLoading('กำลังโหลดรายละเอียดบัญชี')
    try {
      const account = await ui.api<ManagedUserDetail>('/api/manage/user?' + new URLSearchParams({ email: user.email }))
      if (!panel.isConnected) return
      const access = account.personnelBlocked ? 'ระงับการเข้าถึงจากข้อมูลบุคลากร' :
        account.personnelLinked ? account.position ? 'ตามตำแหน่ง' : 'ผูกบุคลากรแล้ว รอกำหนดตำแหน่ง' : account.permissionProfileName || 'ตามบทบาท'
      panel.innerHTML = detailItems([
        ['ชื่อ–นามสกุล', [account.firstName, account.lastName].filter(Boolean).join(' ')], ['อีเมล', account.email],
        ['สถานะบัญชี', stateLabel[account.status] ?? account.status], ['บทบาทบัญชี', roleName(account.role)],
        ['แผนก', account.department], ['ตำแหน่ง', account.position],
        ['สิทธิ์ที่ใช้', access], ['ตั้งค่าบัญชีครั้งแรก', account.onboardingRequired ? 'รอตั้งค่า' : 'เรียบร้อย'],
        ['สร้างบัญชี', format(account.requestedAt)], ['เข้าสู่ระบบล่าสุด', format(account.lastLoginAt)],
        ...(account.temporaryUntil ? [['รหัสผ่านชั่วคราวหมดอายุ', format(account.temporaryUntil)] as [string, string]] : []),
      ])
    } catch (cause) { if (panel.isConnected) loadFailure(panel, cause, () => { void overview(panel) }) }
    finally { panel.setAttribute('aria-busy', 'false') }
  }

  function open(index: number) {
    for (const [i, tab] of tabs.entries()) {
      tab.setAttribute('aria-selected', String(i === index))
      tab.tabIndex = i === index ? 0 : -1
      panels[i].hidden = i !== index
    }
    const panel = panels[index]
    if (panel.hasChildNodes()) return
    if (index === 0) void overview(panel)
    else if (index === 1) renderActivity(panel, page => ui.api<ActivityPage>('/api/manage/sessions?' +
      new URLSearchParams({ email: user.email, page: String(page) })), true)
    else renderAudit(panel, ui.api, user.email)
  }
  for (const [index, tab] of tabs.entries()) {
    tab.onclick = () => open(index)
    tab.onkeydown = event => {
      const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }
      const selected = next[event.key as keyof typeof next]
      if (selected === undefined) return
      event.preventDefault()
      open(selected)
      tabs[selected].focus()
    }
  }
  open(0)
}

function renderProfiles(outlet: HTMLElement, ui: ManagementDialog) {
  outlet.innerHTML = '<div class="message" role="status">กำลังโหลดชุดสิทธิ์</div>'
  ui.api<{ resources: PermissionResource[]; rows: PermissionProfile[] }>('/api/manage/profiles').then(({ resources, rows }) => {
    outlet.innerHTML = '<div class="panel-head"><div><h2>บทบาทและชุดสิทธิ์</h2><p>สร้างชุดสิทธิ์ย่อยจากผู้ตรวจอ่านหรือเจ้าหน้าที่เนื้อหา สิทธิ์สูงสุดของบทบาทเดิมใช้เป็นขอบเขต</p></div>' +
      '<button type="button" class="primary" data-new>สร้างชุดสิทธิ์</button></div>' +
      '<div class="filters"><label>ชุดสิทธิ์ <select data-profile>' +
      '<option value="admin">ผู้ดูแลสูงสุด</option><option value="editor">เจ้าหน้าที่เนื้อหา</option><option value="viewer">ผู้ตรวจอ่าน</option>' +
      rows.map(profile => '<option value="' + html(profile.id) + '">' + html(profile.name) + '</option>').join('') +
      '</select></label><button type="button" data-copy>ทำสำเนาชุดสิทธิ์</button></div><div data-matrix></div>'
    const pick = element<HTMLSelectElement>('[data-profile]', outlet)
    const matrix = element('[data-matrix]', outlet)
    const duplicate = element<HTMLButtonElement>('[data-copy]', outlet)

    function draw() {
      const profile = rows.find(row => row.id === pick.value)
      const role = profile?.baseRole ?? pick.value as 'admin' | ProfileRole
      duplicate.disabled = role === 'admin'
      matrix.innerHTML = '<form>' + (profile ? '<div class="fields">' + profileNameField(profile.name) +
        '<label class="full">บทบาทต้นแบบ <select name="baseRole" disabled>' + roleOptions(role) + '</select></label></div>' :
        '<p class="management-note">บทบาทมาตรฐาน · ' + roleName(role) + '</p>') +
        grantTable(resources, role, profile?.grants) + (profile ? '<div class="panel-head">' + primary('ตรวจและบันทึกสิทธิ์') + '</div>' : '') + '</form>'
      if (!profile) return
      const form = element<HTMLFormElement>('form', matrix)
      enforceGrantView(form)
      form.onsubmit = event => {
        event.preventDefault()
        const data = new FormData(form)
        const grants = readGrants(data, resources)
        const current = new Set(profile.grants.flatMap(grant => grant.actions.map(action => grant.resource + ':' + action)))
        const proposed = new Set(grants.flatMap(grant => grant.actions.map(action => grant.resource + ':' + action)))
        const changes = (keys: Set<string>, other: Set<string>) => [...keys].filter(key => !other.has(key)).map(value => {
          const [resource, action] = value.split(':')
          return (resources.find(row => row.key === resource)?.label ?? resource) + ' · ' + permissionLabels[action as Permission]
        })
        const added = changes(proposed, current)
        const removed = changes(current, proposed)
        const list = (title: string, values: string[]) => values.length ? '<p class="full"><strong>' + title + '</strong><br>' + values.map(html).join('<br>') + '</p>' : ''
        formDialog(ui, 'ยืนยันการตั้งค่าสิทธิ์', profile.name,
          '<p class="full">การเปลี่ยนแปลงมีผลกับทุกบัญชีที่ใช้ชุดสิทธิ์นี้</p>' + list('เพิ่ม', added) + list('ถอน', removed),
          'ยืนยันและบันทึก', async () => {
          await ui.api('/api/manage/profiles', 'PATCH', { ...profile, name: data.get('name'), grants })
          profile.name = String(data.get('name'))
          profile.grants = grants
          profile.revision++
          pick.selectedOptions[0].textContent = profile.name
          ui.notify('บันทึกชุดสิทธิ์แล้ว')
          draw()
        })
      }
    }
    function create(copy: boolean) {
      const source = rows.find(row => row.id === pick.value)
      const base = source?.baseRole ?? (pick.value === 'editor' ? 'editor' : 'viewer')
      const form = formDialog(ui, copy ? 'ทำสำเนาชุดสิทธิ์' : 'สร้างชุดสิทธิ์', '', profileNameField() +
        '<label class="full">บทบาทต้นแบบ <select name="baseRole"' + (copy ? ' disabled' : '') + '>' + roleOptions(base) + '</select></label>' +
        '<div class="full" data-profile-grants></div>', 'บันทึกชุดสิทธิ์', async data => {
        const baseRole = copy ? base : data.get('baseRole') as ProfileRole
        const grants = readGrants(data, resources)
        const profile = await ui.api<PermissionProfile>('/api/manage/profiles', 'POST', { name: data.get('name'), baseRole, grants })
        rows.push(profile)
        pick.add(new Option(profile.name, profile.id, false, true))
        ui.notify('สร้างชุดสิทธิ์แล้ว')
        draw()
      })
      const role = element<HTMLSelectElement>('[name=baseRole]', form)
      const grants = element('[data-profile-grants]', form)
      const drawGrants = () => {
        const selectedRole = role.value as ProfileRole
        const selected = copy && source ? source.grants : resources.flatMap(resource => {
          const actions = resource.roles[selectedRole]
          return actions.length ? [{ resource: resource.key, actions }] : []
        })
        grants.innerHTML = grantTable(resources, selectedRole, selected)
      }
      role.onchange = drawGrants
      enforceGrantView(form)
      drawGrants()
    }
    pick.onchange = draw
    duplicate.onclick = () => create(true)
    element<HTMLButtonElement>('[data-new]', outlet).onclick = () => create(false)
    draw()
  }).catch(cause => { outlet.innerHTML = error(cause) })
}

export function renderUsers(main: HTMLElement, ui: ManagementDialog) {
  main.innerHTML = '<header class="page-head overview-head"><div><p class="management-eyebrow" lang="en">ME WORKSPACE</p>' +
    '<h1 lang="en">Users &amp; permissions<span>.</span></h1><p>จัดการบัญชี บทบาท และการเข้าถึงระบบ</p></div></header>' +
    '<section class="panel management-panel users-panel"><div class="management-tabs"><button type="button" data-tab="users">บัญชีผู้ใช้</button>' +
    '<button type="button" data-tab="profiles">บทบาทและชุดสิทธิ์</button><button type="button" data-tab="audit">ประวัติการจัดการ</button>' +
    '<a class="button" href="#requests">คำขอเข้าหลังบ้าน</a></div><div class="management-tab-content"></div></section>'
  const outlet = element('.management-tab-content', main)
  const tabs = [...main.querySelectorAll<HTMLButtonElement>('[data-tab]')]

  function directory() {
    outlet.innerHTML = '<form class="filters users-filters"><label class="users-search">' + icon('search') +
      '<input type="search" name="q" aria-label="ค้นหาบัญชี" placeholder="ค้นหาชื่อหรืออีเมล…"></label>' +
      '<select name="status" aria-label="สถานะบัญชี"><option value="">ทุกสถานะ</option><option value="approved">ใช้งาน</option><option value="pending">รออนุมัติ</option><option value="suspended">ระงับ</option></select>' +
      '<select name="role" aria-label="บทบาท"><option value="">ทุกบทบาท</option><option value="admin">ผู้ดูแลสูงสุด</option>' +
      roleOptions() + '</select>' + actionButton('search', 'ค้นหา', { type: 'submit', iconOnly: true }) +
      actionButton('add', 'เพิ่มบัญชี', { className: 'primary', attributes: 'data-invite' }) + '</form><div class="users-directory" data-users></div>'
    const form = element<HTMLFormElement>('form', outlet)
    const result = element('[data-users]', outlet)
    let page = 1
    let version = 0

    function editAccount(user?: ManagedUser) {
      formDialog(ui, user ? 'แก้ไขบัญชี' : 'เพิ่มบัญชี', user ? '' : 'ส่งเข้าคิวรออนุมัติ', accountFields(user), 'บันทึกบัญชี', async data => {
        await ui.api('/api/manage/users', user ? 'PATCH' : 'POST', {
          email: data.get('email'), firstName: data.get('firstName'), lastName: data.get('lastName'),
          ...(user && { role: user.role, status: user.status, revision: user.revision, profileRevision: user.profileRevision, permissionProfile: user.permissionProfile }),
        })
        ui.notify(user ? 'บันทึกบัญชีแล้ว' : 'เพิ่มบัญชีรออนุมัติแล้ว')
        await load()
      })
    }
    element<HTMLButtonElement>('[data-invite]', outlet).onclick = () => editAccount()

    async function editAccess(user: ManagedUser) {
      const pending = user.status === 'pending'
      ui.showDialog('จัดการบทบาทและสิทธิ์บัญชี', user.email)
      const dialogBody = element('#dialog-body', ui.dialog)
      dialogBody.innerHTML = activityLoading('กำลังโหลดชุดสิทธิ์')
      const loading = dialogBody.firstElementChild
      try {
        const profiles = pending ? [] : (await ui.api<{ rows: PermissionProfile[] }>('/api/manage/profiles')).rows
        if (!loading?.isConnected || !ui.dialog.open) return
        const accessFields = pending ? '' : '<label>สถานะ <select name="status">' +
          ['approved', 'suspended'].map(status => '<option value="' + status + '"' + (status === user.status ? ' selected' : '') + '>' + stateLabel[status] + '</option>').join('') +
          '</select></label><label class="full">ชุดสิทธิ์ <select name="profile"></select></label>'
        const editForm = formDialog(ui, 'จัดการบทบาทและสิทธิ์บัญชี', user.email,
          '<label>บทบาท <select name="role">' + roleOptions(user.role) + '</select></label>' + accessFields +
          '<label class="full check"><input type="checkbox" required> ยืนยันการเปลี่ยนแปลงบัญชีและสิทธิ์</label>', 'บันทึกบัญชี', async data => {
            await ui.api('/api/manage/users', 'PATCH', {
              email: user.email, firstName: user.firstName, lastName: user.lastName, role: data.get('role'),
              status: pending ? user.status : data.get('status'), revision: user.revision, profileRevision: user.profileRevision, permissionProfile: data.get('profile') || null,
            })
            ui.notify('บันทึกบัญชีแล้ว')
            await load()
          })
        const role = element<HTMLSelectElement>('[name=role]', editForm)
        const profile = editForm.querySelector<HTMLSelectElement>('[name=profile]')
        if (!profile) return
        const updateProfiles = (selected?: string | null) => {
          profile.replaceChildren(new Option('สิทธิ์ตามบทบาท', ''),
            ...profiles.filter(row => row.baseRole === role.value).map(row => new Option(row.name, row.id, false, row.id === selected)))
        }
        role.onchange = () => updateProfiles()
        updateProfiles(user.permissionProfile)
      } catch (cause) { if (loading?.isConnected && ui.dialog.open) loadFailure(dialogBody, cause, () => { void editAccess(user) }) }
    }

    function action(key: string, user: ManagedUser) {
      if (key === 'edit') { editAccount(user); return }
      if (key === 'access') { void editAccess(user); return }
      if (key === 'detail') { showAccountDetails(ui, user); return }
      const reset = key === 'reset'
      formDialog(ui, reset ? 'ยืนยันส่งรหัสผ่านชั่วคราว' : 'ยืนยันเพิกถอนเซสชัน', user.email,
        '<p class="full">' + (reset ? 'ระบบจะส่งรหัสผ่านชั่วคราวทางอีเมลและปิดเซสชันเดิมของบัญชีนี้'
          : 'บัญชีนี้จะต้องเข้าสู่ระบบใหม่ทุกอุปกรณ์') + '</p>', 'ยืนยัน', async () => {
        await ui.api('/api/manage/' + (reset ? 'reset' : 'sessions'), 'POST', { email: user.email })
        ui.notify(reset ? 'ส่งรหัสผ่านชั่วคราวแล้ว' : 'เพิกถอนเซสชันแล้ว')
        await load()
      })
    }

    async function load() {
      const current = ++version
      result.innerHTML = '<div class="message" role="status">กำลังโหลดบัญชี</div>'
      const query = new URLSearchParams({ page: String(page) })
      for (const [key, value] of new FormData(form)) query.set(key, String(value))
      try {
        const { rows, total, size } = await ui.api<Page<ManagedUser>>('/api/manage/users?' + query)
        if (current !== version || !result.isConnected) return
        result.innerHTML = rows.length ? '<div class="table-wrap"><table class="users-table"><thead><tr><th scope="col">บัญชีผู้ใช้</th><th scope="col">บทบาท</th><th scope="col">สถานะ</th>' +
          '<th scope="col">จัดการ</th></tr></thead><tbody>' + rows.map((user, index) => {
            const name = [user.firstName, user.lastName].filter(Boolean).join(' ')
            const button = (key: string, symbol: string, label: string) => actionButton(symbol, label, {
              iconOnly: true, attributes: 'data-user="' + index + '" data-action="' + key + '"',
            })
            return '<tr><td><div class="users-identity"><span class="users-icon">' + icon('accounts') + '</span><div><strong>' +
              html(name || user.email) + '</strong>' + (name ? '<small>' + html(user.email) + '</small>' : '') +
              '</div></div></td><td>' + roleName(user.role) + '<small class="users-last-login">ล่าสุด ' + html(format(user.lastLoginAt)) + '</small></td>' +
              '<td><span class="users-status" data-status="' + html(user.status) + '">' + html(stateLabel[user.status] ?? user.status) +
              '</span></td><td><div class="row-actions">' + button('detail', 'eye', 'ดูข้อมูล') + (user.protected ? '' :
                button('edit', 'edit', 'แก้ไข') + button('access', 'settings', 'จัดการบทบาทและสิทธิ์บัญชี') + (user.status === 'approved' ? button('sessions', 'revoke', 'เพิกถอนเซสชัน') +
                  (user.mailAllowed ? button('reset', 'clear', 'ส่งรหัสใหม่') : '') : '')) + '</div></td></tr>'
          }).join('') +
          '</tbody></table></div>' : '<div class="message">ไม่พบบัญชี</div>'
        result.insertAdjacentHTML('beforeend', '<div class="pager"><span>' + total + ' บัญชี · หน้า ' + page + '</span><div class="management-actions">' +
          '<button type="button" data-prev' + (page === 1 ? ' disabled' : '') + '>ก่อนหน้า</button><button type="button" data-next' +
          (page * size >= total ? ' disabled' : '') + '>ถัดไป</button></div></div>')
        element<HTMLButtonElement>('[data-prev]', result).onclick = () => { page--; void load() }
        element<HTMLButtonElement>('[data-next]', result).onclick = () => { page++; void load() }
        for (const button of result.querySelectorAll<HTMLButtonElement>('[data-user]')) {
          button.onclick = () => action(button.dataset.action!, rows[Number(button.dataset.user)])
        }
      } catch (cause) { if (current === version) result.innerHTML = error(cause) }
    }
    form.onsubmit = event => { event.preventDefault(); page = 1; void load() }
    form.onchange = event => {
      if (event.target instanceof HTMLSelectElement) { page = 1; void load() }
    }
    void load()
  }
  function open(tab: HTMLButtonElement) {
    for (const item of tabs) item.setAttribute('aria-pressed', String(item === tab))
    outlet.replaceChildren()
    // Give each view its own outlet so a request from a previous tab cannot overwrite the new tab.
    const content = document.createElement('div')
    outlet.append(content)
    if (tab.dataset.tab === 'users') {
      directory()
    } else if (tab.dataset.tab === 'profiles') renderProfiles(content, ui)
    else renderAudit(content, ui.api)
  }
  for (const tab of tabs) tab.onclick = () => open(tab)
  open(tabs[0])
}
