import { renderAccount, renderRequests, roleName, showAccountLoading } from './account-ui.js'
import { ThemeProvider } from './appearance.js'
import { actionButton, element as $, fileBase64, filePicker, icon, installActionTooltips, installFilePickers, messageOf, showAccountAvatar } from './dom.js'
import { fileLimitLabel, googleNotices, maxFileBytes, maxRecordCodeLength, type CatalogEntry, type CatalogField, type RecordData, type RecordPage, type Role, type Session } from './contracts.js'
import { deactivateMELogoAnimation, MELogoAnimation } from './me-logo-animation.js'
import { managementLabels, permissionForField, type ManagementAccess, type Organization, type Preferences, type SavedPreferences } from './management-contracts.js'
import { installPersonnelPositionHint, personnelAccountField, personnelPositionField, renderOrganization, renderPersonalProfile, renderPersonnelEditor, unassignedLegacy } from './personnel-ui.js'
import { renderReports } from './reports-ui.js'
import { renderSystemSettings } from './settings-ui.js'
import { formDialog, renderUsers } from './users-ui.js'

const main = $('#main')
const nav = $('#nav')
const layout = $('.layout')
const sidebar = $('#sidebar')
const dialog = $<HTMLDialogElement>('#dialog')
const drawer = $<HTMLDialogElement>('#navigation-drawer')
const mobile = window.matchMedia('(max-width: 820px)')
const accountMenu = $<HTMLDetailsElement>('#account-menu')
const display = ThemeProvider(main, dialog)
const noticeMenu = $<HTMLDetailsElement>('#notice-menu')
const noticeDot = $('.notice-dot', noticeMenu)
const latestNotice = $('#notice-latest')
const emptyNotice = latestNotice.textContent
const toolbarSearch = $<HTMLButtonElement>('#toolbar-search')
const toolbarMenus = [noticeMenu, accountMenu]
const signout = $<HTMLButtonElement>('#signout')
const menu = $<HTMLButtonElement>('#menu')
const encode = (value: string) => encodeURIComponent(value)
const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => entities[char])
const pathFor = (name: string, id?: string | null) => '/api/records/' + name + (id == null ? '' : '/' + encode(id))
const overviewLabel = 'ภาพรวม'
const settingsLabel = 'ตั้งค่าเว็บไซต์'
const requestsLabel = 'คำขอเข้าหลังบ้าน'
const organizationLabel = 'แผนก ตำแหน่ง และสิทธิ์'
const profileLabel = 'โปรไฟล์ของฉัน'
const groupIcons: Record<string, string> = { เว็บไซต์: 'website', ฝึกงาน: 'internship', 'AI Express': 'ai', 'ผู้ใช้และสิทธิ์': 'accounts' }
const siteSettings = [
  { name: 'CompanyProfile', icon: 'building', title: 'ข้อมูลบริษัทและแบรนด์', description: 'ชื่อ โลโก้ คำแนะนำ และข้อมูลติดต่อ' },
  { name: 'WebsiteContent', icon: 'website', title: 'เนื้อหาและการแสดงผล', description: 'ข้อความสองภาษา สื่อ และรูปแบบตัวอักษร' },
  { name: 'AiExpressSetting', icon: 'ai', title: 'ตั้งค่า AI Express', description: 'คีย์ ค่า และลำดับการแสดงผล' },
]
const labels: Record<string, string> = {
  received: 'ได้รับแล้ว', reviewing: 'กำลังตรวจ', accepted: 'รับแล้ว', closed: 'ปิดแล้ว', pending: 'รอพิจารณา',
  approved: 'อนุมัติ', suspended: 'ระงับ', reviewed: 'ตรวจแล้ว', risk: 'มีความเสี่ยง', rejected: 'ไม่อนุมัติ',
  web: 'เว็บ', systems: 'ระบบ', integration: 'เชื่อมต่อระบบ', support: 'สนับสนุน', invite: 'เชิญบัญชี', reset: 'รีเซ็ตรหัสผ่าน',
}
let catalog: CatalogEntry[] = []
let management: ManagementAccess | undefined
let preferenceRevision = 0
let preferenceEpoch = 0
let preferenceAction = 0
let confirmedPreferences = display.preferences()
let preferenceQueue: Promise<unknown> = Promise.resolve()
let releaseSettings: (() => void) | undefined
let role: Role | null = null
let resetToken = ''
let resetDone = false
let session: Session = { role: null, onboarding: false, account: null, googleEnabled: false }
const authQuery = new URLSearchParams(location.search).get('auth')
let authNotice = Object.values(googleNotices).find(notice => notice === authQuery)
if (authNotice) history.replaceState(null, '', location.pathname + location.hash)
let viewVersion = 0
let overviewIntroPending = true
let dialogVersion = 0
let noticeTimer: ReturnType<typeof setTimeout> | undefined

async function api<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const accountAtRequest = session.account?.email
  const response = await fetch(url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.status === 204) return null as T
  const result = await response.json()
  if (response.status === 401 && role && accountAtRequest && accountAtRequest === session.account?.email && !url.startsWith('/api/account/')) {
    history.replaceState(null, '', location.pathname + '#login')
    void applySession({ ...session, role: null, account: null, onboarding: false })
  }
  if (!response.ok) throw new Error(result.error || 'โหลดข้อมูลไม่สำเร็จ')
  return result
}

function notify(message: string, category: 'system' | 'records' | 'accounts' = 'system') {
  const preferences = display.preferences()
  if (category === 'records' && !preferences.recordNotices || category === 'accounts' && !preferences.accountNotices) return
  clearTimeout(noticeTimer)
  $('#notice').textContent = message
  latestNotice.textContent = message
  noticeDot.hidden = noticeMenu.open
  noticeTimer = setTimeout(() => { $('#notice').textContent = '' }, 3500)
}

function savePreferences(patch: Partial<Preferences>, immediate = false) {
  const epoch = preferenceEpoch
  const action = ++preferenceAction
  if (immediate) display.applyPreferences({ ...display.preferences(), ...patch })
  const task = preferenceQueue.then(async () => {
    if (epoch !== preferenceEpoch || !management?.settingsWrite) return
    try {
      const values = { ...confirmedPreferences, ...patch }
      const saved = await api<SavedPreferences>('/api/manage/preferences', 'PATCH', { values, revision: preferenceRevision })
      if (epoch !== preferenceEpoch) return
      preferenceRevision = saved.revision
      confirmedPreferences = saved.values ?? values
      if (action === preferenceAction) {
        display.applyPreferences(confirmedPreferences)
        display.remember()
      }
    } catch (error) {
      if (epoch === preferenceEpoch) {
        const saved = await api<SavedPreferences>('/api/manage/preferences').catch(() => null)
        if (epoch === preferenceEpoch) {
          if (saved) {
            preferenceRevision = saved.revision
            if (saved.values) confirmedPreferences = saved.values
          }
          if (action === preferenceAction) display.applyPreferences(confirmedPreferences)
        }
      }
      throw error
    }
  })
  preferenceQueue = task.catch(() => {})
  return task
}

function placeSidebar() {
  if (mobile.matches) drawer.append(sidebar)
  else {
    drawer.close()
    layout.prepend(sidebar)
  }
}

function noticeError(container: HTMLElement, error: unknown, retry?: () => void) {
  container.innerHTML = '<div class="message"><strong class="error" role="alert">' + esc(messageOf(error)) + '</strong>' +
    (retry ? '<p>' + actionButton('clear', 'ลองอีกครั้ง') + '</p>' : '') + '</div>'
  if (retry) $<HTMLButtonElement>('button', container).onclick = retry
}

function skeleton() {
  return '<div aria-hidden="true" class="message"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>'
}

function availableSettings() {
  return siteSettings.flatMap(setting => {
    const model = catalog.find(model => model.name === setting.name)
    return model ? [{ ...setting, canManage: model.canEdit || model.canCreate }] : []
  })
}

function renderNav() {
  const link = (key: string, text: string, symbol?: string) => '<a href="#' + key + '">' +
    (symbol ? icon(symbol) : '') + '<span>' + esc(text) + '</span></a>'
  const groups = Map.groupBy(catalog, model => model.group)
  const managed = management && [
    management.reports && link('management-reports', managementLabels.reports, 'report'),
    management.users && link('management-users', managementLabels.users, 'accounts') +
      '<div class="nav-children">' + link('requests', requestsLabel) + link('organization', organizationLabel) + '</div>',
    management.settings && link('management-settings', managementLabels.settings, 'settings'),
  ].filter(Boolean).join('')
  nav.innerHTML = '<div class="nav-section">' + link('overview', overviewLabel, 'overview') +
    (availableSettings().length || management?.users ? link('website-settings', settingsLabel, 'settings') : '') + '</div>' +
    '<div class="nav-section">' + [...groups].map(([group, models]) =>
      '<details><summary>' + icon(groupIcons[group] ?? 'website') + '<span>' + esc(group) + '</span>' + icon('chevron') + '</summary>' +
      '<div class="nav-children">' + models.map(model => link(model.name, model.label)).join('') + '</div></details>').join('') + '</div>' +
    (managed ? '<div class="nav-section"><p class="nav-caption">จัดการระบบ</p>' + managed + '</div>'
      : !management && role === 'admin' ? '<div class="nav-section">' + link('requests', requestsLabel, 'accounts') + '</div>' : '')
}

function updateLocation(active: string, title: string, group: string) {
  nav.querySelector('[aria-current="page"]')?.removeAttribute('aria-current')
  const link = [...nav.querySelectorAll('a')].find(link => link.getAttribute('href') === '#' + active)
  link?.setAttribute('aria-current', 'page')
  const section = link?.closest('details')
  if (section) section.open = true

  const locationGroup = $('#location-group')
  locationGroup.closest('.location')?.classList.toggle('workspace-breadcrumb', active === 'management-settings')
  locationGroup.textContent = group
  locationGroup.hidden = !group
  $('#location-divider').toggleAttribute('hidden', !group)
  $('#location-page').textContent = title
}

function updateAccount() {
  const { account } = session
  const label = account?.linked ? account.positionLabel ?? 'รอจัดตำแหน่ง' : role ? roleName(role) : ''
  const name = [account?.firstName, account?.lastName].filter(Boolean).join(' ')
  showAccountAvatar($('#account-initial'), name, account?.avatarUrl)
  $('#account-name').textContent = name || label
  $('#account-email').textContent = account?.email ?? ''
  $('#account-role').textContent = label
}

function format(value: unknown, field?: Pick<CatalogField, 'choices'> & { type?: string }, full = false) {
  if (value == null || value === '') return '—'
  if (field?.choices && typeof value === 'string') return labels[value] || value
  if (field?.type === 'DateTime' && typeof value === 'string') return display.formatDate(value)
  if (typeof value === 'boolean') return value ? 'ใช่' : 'ไม่ใช่'
  if (field?.type === 'Bytes' && typeof value === 'object' && 'byteLength' in value && typeof value.byteLength === 'number') {
    const size = Math.ceil(value.byteLength / 1024) + ' KB'
    return 'filename' in value && typeof value.filename === 'string' ? value.filename + ' · ' + size : size
  }
  if (typeof value === 'object') return JSON.stringify(value, null, full ? 2 : 0)
  return String(value)
}

const pageTitle = (title: string, explanation: string, actions = '') =>
  '<header class="page-head"><div><h1>' + esc(title) + '</h1><p>' + esc(explanation) + '</p></div>' + actions + '</header>'

function renderWebsiteSettings(settings: ReturnType<typeof availableSettings>) {
  main.innerHTML = pageTitle(settingsLabel, 'จัดการข้อมูลและการแสดงผลของเว็บไซต์ ME PROMPT TECNOLOGY') +
    '<section class="panel settings-list" aria-label="หมวดตั้งค่าเว็บไซต์">' + settings.map(setting =>
      '<a class="settings-link" href="#' + setting.name + '"><span class="settings-icon">' + icon(setting.icon) + '</span>' +
      '<div class="settings-copy"><h2>' + setting.title + '</h2><p>' + setting.description + '</p></div>' +
      '<span class="settings-action">' + (setting.canManage ? 'จัดการ' : 'เปิดดู') + icon('arrow') + '</span></a>').join('') +
    (management?.users ? '<a class="settings-link" href="#organization"><span class="settings-icon">' + icon('accounts') + '</span>' +
      '<div class="settings-copy"><h2>' + organizationLabel + '</h2><p>กำหนดสิทธิ์เข้าถึงหน้าและการจัดการข้อมูลตามตำแหน่ง</p></div>' +
      '<span class="settings-action">จัดการ' + icon('arrow') + '</span></a>' : '') + '</section>'
}

async function renderOverview(isCurrent: () => boolean) {
  const options = [
    ['projects', 'Project', 'ผลงานที่เผยแพร่', 'นับรายการที่ถึงวันเผยแพร่แล้ว', 'website'],
    ['applications', 'InternshipApplication', 'ใบสมัครใหม่', 'นับสถานะได้รับแล้ว', 'internship'],
    ['software', 'AiExpressSoftware', 'ซอฟต์แวร์กำลังตรวจ', 'นับสถานะกำลังตรวจ', 'ai'],
    ['prompts', 'AiExpressPrompt', 'พรอมต์รอพิจารณา', 'นับสถานะรอพิจารณา', 'appearance'],
  ].filter(([, target]) => catalog.some(model => model.name === target))
  const shortcuts = ['Project', 'WebsiteContent', 'InternshipApplication', 'AiExpressSoftware', 'AdminMember']
    .map(name => catalog.find(model => model.name === name)).filter(model => model !== undefined)
  const metricContent = (name: string, help: string, symbol: string, count?: number | null) =>
    '<div class="metric-head"><span>' + name + '</span><span class="metric-icon">' + icon(symbol) + '</span></div>' +
    (count == null ? '<strong class="skeleton" aria-hidden="true"></strong>' : '<strong>' + count + '</strong>') + '<small>' + help + '</small>'
  main.innerHTML = '<header class="page-head overview-head"><div><h1 lang="en">Company overview<span>.</span></h1>' +
    '<p>ดูสถานะงานและจัดการข้อมูลเว็บไซต์ ใบสมัคร และคลัง AI Express</p></div>' +
    '<time class="overview-date" datetime="' + new Date().toISOString() + '">' + icon('clock') +
    esc(new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: display.preferences().timeZone || undefined }).format(new Date())) + '</time></header>' +
    '<section class="hero"><div class="hero-copy"><p class="hero-eyebrow" lang="en">ME PROMPT TECNOLOGY <span>/ Digital Control Center</span></p>' +
    '<h2 lang="en">Every idea.<br><span>One connection.</span></h2>' +
    '<p class="hero-description">สร้างสรรค์ เชื่อมต่อ และขับเคลื่อนทุกความเป็นไปได้ของ ME</p>' +
    actionButton('appearance', 'Explore the Prism', { attributes: 'data-prism-replay lang="en"' }) +
    '</div><div class="me-logo-stage"></div></section>' +
    (options.length ? '<h2 class="metrics-title">ตัวชี้วัดภาพรวม</h2>' : '') +
    '<div id="metrics" class="metrics" aria-label="ตัวชี้วัดภาพรวม" aria-busy="true">' + options.map(([, , name, help, symbol]) =>
      '<article class="metric">' + metricContent(name, help, symbol) + '</article>').join('') + '</div>' +
    '<section class="panel"><div class="panel-head"><h2>เปิดงานที่ดูแล</h2>' + (role === 'admin' && session.dataSource !== 'website' ? '<button id="examples">เพิ่มข้อมูลตัวอย่าง</button>' : '') +
    '</div><div class="shortcuts">' + shortcuts.map(model => '<a class="shortcut" href="#' + model.name + '">' +
      '<span class="shortcut-icon">' + icon(groupIcons[model.group] ?? 'website') + '</span><div><strong>' + esc(model.label) + '</strong><small>' +
      esc(model.description) + '</small></div>' + icon('arrow') + '</a>').join('') + '</div></section>'
  const logo = $('.me-logo-stage', main)
  MELogoAnimation(logo, { playIntro: overviewIntroPending })
  $<HTMLButtonElement>('[data-prism-replay]', main).onclick = () => {
    const { logoMotion, dashboardMotion } = display.preferences()
    if (document.documentElement.dataset.motion !== 'full' || !logoMotion || !dashboardMotion) {
      notify('ฉากประกอบโลโก้จะแสดงเมื่อเปิด Full Motion และเปิดแอนิเมชันแดชบอร์ด')
      return
    }
    MELogoAnimation(logo, { playIntro: true })
  }
  overviewIntroPending = false
  const refresh = async () => {
    const outlet = $('#metrics')
    try {
      const metrics = await api<Record<string, number | null>>('/api/overview')
      if (!isCurrent()) return
      outlet.innerHTML = options.filter(([key]) => metrics[key] != null).map(([key, target, name, help, symbol]) =>
        '<a class="metric" href="#' + target + '">' + metricContent(name, help, symbol, metrics[key]) + '</a>').join('')
    } catch (error) { if (isCurrent()) noticeError(outlet, error, refresh) }
    finally { if (isCurrent()) outlet.setAttribute('aria-busy', 'false') }
  }
  const examples = document.querySelector<HTMLButtonElement>('#examples')
  if (examples) examples.onclick = async () => {
    examples.disabled = true
    try { await api('/api/examples', 'POST', {}); notify('เปิดใช้ข้อมูลตัวอย่างแล้ว'); await refresh() }
    catch (error) { notify(messageOf(error)) }
    finally { examples.disabled = false }
  }
  await refresh()
}

function showDialog(title: string, meta: string) {
  dialogVersion++
  $('#dialog-title').textContent = title
  $('#dialog-meta').textContent = meta
  const body = $('#dialog-body')
  body.replaceChildren()
  body.scrollTop = 0
  $<HTMLButtonElement>('.x', dialog).disabled = false
  if (!dialog.open) dialog.showModal()
  return dialogVersion
}

function localInput(date: unknown) {
  if (typeof date !== 'string' || !date) return ''
  const value = new Date(date)
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

type EditorTarget = {
  outlet: HTMLElement
  active: () => boolean
  cancel: () => void
  saved: () => Promise<void>
}

type RelationOption = { id: string; value: string; label: string; subtitle?: string; photoUrl?: string }

const richPersonSelect = CSS.supports('appearance', 'base-select') && CSS.supports('selector(::picker(select))')

function profilePhotoUrl(value: unknown) {
  const url = typeof value === 'string' ? value.trim() : ''
  return /^(?:https?:\/\/|\/(?!\/))/i.test(url) ? url : undefined
}

function profileInitial(name: string) { return Array.from(name.trim())[0]?.toUpperCase() || '–' }

function personOptions(model: CatalogEntry, rows: RecordData[]): RelationOption[] {
  const options = rows.map(row => {
    const id = getId(model, row)
    const label = String(row[model.title] || row.slug || id)
    return {
      id, value: id, label, slug: String(row.slug || id), subtitle: String(row.title || ''),
      photoUrl: profilePhotoUrl(row.profileAvatarUrl ?? row.photoUrl),
    }
  })
  const counts = new Map<string, number>()
  for (const { label } of options) counts.set(label, (counts.get(label) ?? 0) + 1)
  const byName = new Intl.Collator('th', { numeric: true })
  return options.sort((a, b) => byName.compare(a.label, b.label)).map(({ slug, ...option }) => ({
    ...option, subtitle: counts.get(option.label) === 1 ? option.subtitle : [option.subtitle, slug].filter(Boolean).join(' · '),
  }))
}

function personProfile(person: RelationOption) {
  const image = person.photoUrl ? '<img src="' + esc(person.photoUrl) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : ''
  return '<span class="person-profile"><span class="person-avatar" aria-hidden="true" data-initial="' + esc(profileInitial(person.label)) + '">' + image + '</span>' +
    '<span class="person-copy"><strong>' + esc(person.label) + '</strong>' +
    (person.subtitle ? ' <small>' + esc(person.subtitle) + '</small>' : '') + '</span></span>'
}

function personSelect(field: CatalogField, value: unknown, people: RelationOption[], notice: string, showPeopleLink: boolean) {
  const id = 'field-' + field.name
  const required = field.required && !field.allowEmpty
  const existing = value && !people.some(person => person.id === value)
    ? '<option value="' + esc(value) + '" selected>บุคลากรที่เชื่อมไว้</option>' : ''
  return '<div class="person-field" data-person-field><label for="' + id + '">' + esc(field.label) + (required ? ' <span aria-hidden="true">*</span>' : '') + '</label>' +
    '<select class="person-select" name="' + field.name + '" id="' + id + '"' + (required ? ' required' : '') +
    (notice ? ' aria-describedby="' + id + '-status"' : '') + '>' +
    (richPersonSelect ? '<button type="button"><selectedcontent></selectedcontent></button>' : '') +
    '<option value="">เลือกบุคลากร</option>' + existing + people.map(person =>
      '<option value="' + esc(person.id) + '"' + (person.id === value ? ' selected' : '') + '>' +
      (richPersonSelect ? personProfile(person) : esc([person.label, person.subtitle].filter(Boolean).join(' · '))) + '</option>').join('') +
    '</select>' + (richPersonSelect ? '' : '<div class="person-preview" data-person-preview hidden></div>') +
    (notice ? '<small id="' + id + '-status">' + esc(notice) + (showPeopleLink ? ' <a href="#Person">เปิดหน้าบุคลากร</a>' : '') + '</small>' : '') + '</div>'
}

function installPersonSelect(form: HTMLFormElement, field: CatalogField, people: RelationOption[]) {
  const picker = $<HTMLElement>('[data-person-field]', form)
  const select = $<HTMLSelectElement>('#field-' + field.name, picker)
  const showLoaded = (image: HTMLImageElement) => image.toggleAttribute('data-loaded', image.complete && image.naturalWidth > 0)
  picker.addEventListener('load', event => { if (event.target instanceof HTMLImageElement) showLoaded(event.target) }, true)
  for (const image of picker.querySelectorAll('img')) showLoaded(image)
  const preview = picker.querySelector<HTMLElement>('[data-person-preview]')
  if (!preview) return
  const update = () => {
    const person = people.find(option => option.id === select.value)
    preview.innerHTML = person ? personProfile(person) : ''
    preview.hidden = !person
    for (const image of preview.querySelectorAll('img')) showLoaded(image)
  }
  select.addEventListener('change', update)
  form.addEventListener('reset', () => queueMicrotask(update))
  update()
}

function cohortOptions(model: CatalogEntry, rows: RecordData[]): RelationOption[] {
  const options = rows.map(row => {
    const id = getId(model, row)
    return { id, value: String(row.recordCode ?? id).trim() || id, label: String(row[model.title] || id), slug: String(row.slug || id) }
  })
  const counts = new Map<string, number>()
  for (const { value } of options) counts.set(value, (counts.get(value) ?? 0) + 1)
  const identifiers = new Set(options.map(option => option.id.toLowerCase()))
  const reserved = new Set(counts.keys())
  return options.map(({ id, value, label, slug }) => {
    if (value !== id && (counts.get(value) !== 1 || identifiers.has(value.toLowerCase()))) {
      const suffix = ' · ' + slug
      value += suffix
      while (reserved.has(value)) value += suffix
      reserved.add(value)
    }
    return { id, value, label }
  })
}

const personnelProfileLabel = (model: CatalogEntry) => model.canManagePersonnel ? 'แก้ไขโปรไฟล์เว็บไซต์และสิทธิ์' : 'แก้ไขโปรไฟล์เว็บไซต์'

function openEditor(model: CatalogEntry, row: RecordData | null, refresh: () => Promise<void>) {
  if (model.name === 'Person' && model.personnelForm && !row) return openPersonnelEditor(model, undefined, refresh)
  const title = model.name === 'Person' && model.personnelForm && row ? personnelProfileLabel(model) : row ? 'แก้ไขรายการ' : 'เพิ่มรายการ'
  const token = showDialog(title, model.label)
  return renderEditor(model, row, {
    outlet: $('#dialog-body'),
    active: () => token === dialogVersion && dialog.open,
    cancel: () => dialog.close(),
    saved: async () => { if (token === dialogVersion) dialog.close(); await refresh() },
  })
}

function openPersonnelEditor(model: CatalogEntry, id: string | undefined, refresh: () => Promise<void>) {
  const token = showDialog(id ? 'แก้ไขข้อมูลบุคลากร' : 'เพิ่มบุคลากร', '')
  return renderPersonnelEditor({
    outlet: $('#dialog-body'), api, id,
    assignment: !id && model.canManagePersonnel ? { linkAccount: Boolean(management?.users) } : undefined,
    active: () => token === dialogVersion && dialog.open,
    cancel: () => dialog.close(),
    saved: async code => {
      if (token === dialogVersion) dialog.close()
      notify('บันทึกข้อมูลบุคลากรแล้ว · ' + code, 'records')
      await refresh()
    },
  })
}

async function renderEditor(model: CatalogEntry, row: RecordData | null, { outlet, active, cancel, saved }: EditorTarget) {
  const editing = !!row
  const personnel = model.name === 'Person' && model.canManagePersonnel
  const linkAccount = personnel && !!management?.users
  const fields = model.fields.filter(field => {
    const restriction = permissionForField(model.name, field.name)
    return !(field.id && (editing || field.generated || model.name === 'CompanyProfile')) && !(field.name === 'positionId' && model.name === 'Person' && !personnel) &&
      !(restriction === 'publish' && model.canPublish === false || restriction === 'approve' && model.canApprove === false)
  })
  const personField = model.name === 'InternshipCohortMember' ? fields.find(field => field.name === 'personId' && field.relation === 'Person') : undefined
  const personModel = personField && catalog.find(target => target.name === 'Person')
  let personLoadFailed = false
  const known = fields.filter(field => field.relation && catalog.some(target => target.name === field.relation))
  outlet.innerHTML = '<div class="message" role="status">กำลังเตรียมแบบฟอร์ม</div>' + skeleton()
  const related = Promise.all(known.map(async (field): Promise<[string, RelationOption[]]> => {
    try {
      const target = catalog.find(target => target.name === field.relation)
      if (!target) return [field.name, []]
      const path = pathFor(target.name) + '?size=100'
      const first = await api<RecordPage>(path)
      const rows = first.rows
      if (target.name === 'InternshipCohort' || field === personField) {
        for (let page = 2; active() && page <= Math.ceil(first.total / first.size); page++) {
          const next = await api<RecordPage>(path + '&page=' + page)
          if (!next.rows.length) break
          rows.push(...next.rows)
        }
        return [field.name, field === personField ? personOptions(target, rows) : cohortOptions(target, rows)]
      }
      return [field.name, rows.map(row => {
        const id = getId(target, row)
        return { id, value: id, label: String(row[target.title] || id) }
      })]
    } catch {
      if (field === personField) personLoadFailed = true
      return [field.name, []]
    }
  }))
  let organization: Organization | null
  try { organization = personnel ? await api<Organization>('/api/manage/organization') : null }
  catch (error) {
    if (active()) noticeError(outlet, error, () => renderEditor(model, row, { outlet, active, cancel, saved }))
    return
  }
  const choices = new Map(await related)
  if (!active()) return
  const fieldMarkup = (field: CatalogField, index: number) => {
    const key = field.name
    const recordCode = key === 'recordCode'
    const generatedCode = recordCode && row ? getId(model, row) : undefined
    const value = row?.[key] ?? generatedCode ?? (!editing ? field.default : null)
    if (field === personField) {
      const people = choices.get(key) ?? []
      const notice = !personModel ? 'บัญชีนี้ไม่มีสิทธิ์ดูรายชื่อบุคลากร' : personLoadFailed ? 'โหลดรายชื่อบุคลากรไม่สำเร็จ' :
        people.length ? '' : 'ยังไม่มีรายชื่อบุคลากร'
      return personSelect(field, value, people, notice, !!personModel && !personLoadFailed && !people.length)
    }
    if (key === 'positionId' && organization) return personnelPositionField(organization, value, Boolean(row?.legacyStaff))
    if (field.type === 'Bytes') return filePicker(field, value ? format(value, field) : '')
    const required = field.required && !field.allowEmpty ? ' required' : ''
    const name = ' name="' + key + '" id="field-' + key + '"'
    const title = esc(field.label) + (field.required && !field.allowEmpty ? ' <span aria-hidden="true">*</span>' : '')
    if (field.type === 'Boolean') return '<label class="check"><input type="checkbox"' + name + (value ? ' checked' : '') + '>' + title + '</label>'
    let widget
    let help = ''
    let full = false
    if (field.choices) {
      widget = '<select' + name + required + '><option value="">เลือกสถานะหรือประเภท</option>' +
        field.choices.map(choice => '<option value="' + choice + '"' + (value === choice ? ' selected' : '') + '>' + esc(labels[choice] || choice) + '</option>').join('') + '</select>'
    } else if (field.type === 'Json' || ['description', 'biography', 'prompt', 'result', 'summary', 'reviewNote', 'note', 'detail', 'th', 'en'].includes(key)) {
      full = true
      widget = '<textarea' + name + required + '>' + esc(value == null ? '' : field.type === 'Json' ? JSON.stringify(value, null, 2) : value) + '</textarea>'
      if (field.type === 'Json') help = 'ใส่ JSON เช่น {"title":"ตัวอย่าง"}'
    } else {
      const type = field.type === 'Int' ? 'number' : field.type === 'DateTime' ? 'datetime-local' : field.email ? 'email' : field.url ? 'url' : 'text'
      const options = choices.get(key) ?? []
      const displayValue = options.find(option => option.id === value)?.value ?? value
      widget = '<input type="' + type + '"' + name + required + ' value="' + esc(type === 'datetime-local' ? localInput(value) : displayValue) + '"' +
        (recordCode ? ' maxlength="' + maxRecordCodeLength + '" spellcheck="false"' : '') +
        (options.length ? ' list="choose-' + index + '"' : '') + '>'
      if (options.length) widget += '<datalist id="choose-' + index + '">' + options.map(item => '<option value="' + esc(item.value) + '" label="' + esc(item.label) + '"></option>').join('') + '</datalist>'
      if (field.relation) help = 'เลือกจากรายการ หรือกรอกรหัสที่อยู่ในฐานทดสอบ'
      if (field.relation === 'InternshipCohort') help = 'เลือกจากรายการ หรือกรอกรหัสอ้างอิงในระบบ'
      if (recordCode) help = 'เว้นว่างเพื่อใช้รหัสที่ระบบสร้าง'
    }
    return '<label class="' + (full ? 'full' : '') + '"><span>' + title + '</span>' + widget + (help ? '<small>' + help + '</small>' : '') + '</label>'
  }
  const saveText = editing ? 'บันทึกแก้ไข' : 'บันทึก'
  outlet.innerHTML = '<form class="record-editor"><div class="fields">' + fields.map(fieldMarkup).join('') +
    (linkAccount ? personnelAccountField(row?.accountEmail) : '') +
    '</div><div class="form-error" role="alert"></div><div class="dialog-actions">' +
    actionButton('close', 'ยกเลิก', { attributes: 'data-cancel' }) +
    actionButton('clear', 'ล้างข้อมูล', { attributes: 'data-clear' }) +
    actionButton('save', saveText, { type: 'submit', className: 'primary' }) + '</div></form>'
  const form = $<HTMLFormElement>('.record-editor', outlet)
  installFilePickers(form)
  if (personField) installPersonSelect(form, personField, choices.get(personField.name) ?? [])
  const updatePositionHint = installPersonnelPositionHint(form)
  const cancelButton = $<HTMLButtonElement>('[data-cancel]', form)
  const clearButton = $<HTMLButtonElement>('[data-clear]', form)
  const focusFirstField = () => form.querySelector<HTMLElement>('input:not([type=checkbox]),select,textarea')?.focus()
  cancelButton.onclick = cancel
  clearButton.onclick = () => {
    form.reset()
    for (const field of fields) {
      const input = form.elements.namedItem(field.name)
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = field.default === true
      else if (input instanceof HTMLInputElement && input.type === 'file') input.dispatchEvent(new Event('change'))
      else if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement) {
        input.value = field.default == null ? '' : String(field.default)
      }
    }
    const email = form.elements.namedItem('accountEmail')
    if (email instanceof HTMLInputElement) email.value = ''
    updatePositionHint()
    $('.form-error', form).textContent = ''
    focusFirstField()
    notify('ล้างข้อมูลในแบบฟอร์มแล้ว', 'records')
  }
  focusFirstField()

  form.onsubmit = async event => {
    event.preventDefault()
    const save = event.submitter ?? $<HTMLButtonElement>('button[type=submit]', form)
    if (!(save instanceof HTMLButtonElement) || save.disabled) return
    const saveLabel = $('span', save)
    const dismiss = form.closest('dialog')?.querySelector<HTMLButtonElement>('.x')
    const fileControls = form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input[type=file], [data-remove-file]')
    const controls = [save, cancelButton, clearButton, ...(dismiss ? [dismiss] : []), ...fileControls]
    controls.forEach(button => { button.disabled = true })
    form.setAttribute('aria-busy', 'true')
    saveLabel.textContent = 'กำลังบันทึก'
    save.setAttribute('aria-label', 'กำลังบันทึก')
    $('.form-error', form).textContent = ''
    try {
      const data: RecordData = !editing && model.name === 'CompanyProfile' ? { id: 'company' } : {}
      for (const field of fields) {
        const input = form.elements.namedItem(field.name)
        if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement)) continue
        let value: unknown = input.value
        if (field.name === 'positionId' && input.value === unassignedLegacy) continue
        if (field.type === 'Boolean') value = input instanceof HTMLInputElement && input.checked
        if (field.type === 'Bytes') {
          const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined
          const clear = form.elements.namedItem('clear-' + field.name)
          if (!file && !(clear instanceof HTMLInputElement && clear.checked)) continue
          if (file) {
            if (file.size > maxFileBytes) throw new Error(field.label + ' ขนาดเกิน ' + fileLimitLabel)
            value = { data: await fileBase64(file), filename: file.name, mimeType: file.type }
          } else value = null
        } else if (field.name === 'recordCode') {
          const code = input.value.trim()
          value = !code || row && code === getId(model, row) ? null : code
          if (!editing && value === null) continue
        } else if (field.relation === 'InternshipCohort') {
          const typed = input.value.trim()
          const selected = choices.get(field.name)?.find(option => option.value === typed)
          if (!selected && !/^[a-f0-9]{24}$/i.test(typed)) throw new Error('เลือกรุ่นฝึกงานจากรายการ หรือกรอกรหัสอ้างอิงในระบบให้ถูกต้อง')
          value = selected?.id ?? typed.toLowerCase()
        } else if (value === '') {
          if (!editing && !field.required) continue
          if (field.nullable) value = null
        } else if (field.type === 'Int') value = Number(value)
        else if (field.type === 'DateTime') value = new Date(input.value).toISOString()
        else if (field.type === 'Json') {
          try { value = JSON.parse(input.value) }
          catch { throw new Error(field.label + ' รูปแบบ JSON ไม่ถูกต้อง') }
        }
        const previous = row?.[field.name]
        if (editing && field.type === 'DateTime' && input.value === localInput(previous)) continue
        if (editing && JSON.stringify(value) === JSON.stringify(previous) && !(field.name === 'positionId' && row.legacyStaff && value === null)) continue
        data[field.name] = value
      }
      const email = form.elements.namedItem('accountEmail')
      if (email instanceof HTMLInputElement) {
        const value = email.value.trim().toLowerCase() || null
        if (value !== (row?.accountEmail ?? null)) data.accountEmail = value
      }
      if (editing && !Object.keys(data).length) { notify('ยังไม่มีข้อมูลที่เปลี่ยน', 'records'); return }
      await api(pathFor(model.name, row && getId(model, row)), editing ? 'PATCH' : 'POST', data)
      notify(editing ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มรายการแล้ว', 'records')
      if (active()) await saved()
    } catch (error) { $('.form-error', form).textContent = messageOf(error) }
    finally {
      for (const button of controls) {
        if (button !== dismiss || form.isConnected || !dialog.open) button.disabled = false
      }
      form.setAttribute('aria-busy', 'false')
      saveLabel.textContent = saveText
      save.setAttribute('aria-label', saveText)
    }
  }
}

function getId(model: CatalogEntry, row: RecordData) { return String(row[model.identifier] ?? row.id ?? '') }

function removeDialog(model: CatalogEntry, row: RecordData, refresh: () => Promise<void>) {
  showDialog('ยืนยันการลบ', model.label)
  const outlet = $('#dialog-body')
  outlet.innerHTML = '<div class="confirm"><p>ลบ <strong>' + esc(row[model.title] || getId(model, row)) + '</strong> ออกจาก' + (session.dataSource === 'website' ? 'ฐานข้อมูลเว็บไซต์' : 'ฐานข้อมูลทดสอบ') + '?</p></div>' +
    '<div class="form-error" role="alert"></div><div class="dialog-actions">' +
    actionButton('close', 'ยกเลิก', { attributes: 'data-cancel' }) +
    actionButton('trash', 'ลบรายการ', { className: 'danger' }) + '</div>'
  $<HTMLButtonElement>('[data-cancel]', outlet).onclick = () => dialog.close()
  $('[data-cancel]', outlet).focus()
  const remove = $<HTMLButtonElement>('.danger', outlet)
  const feedback = $('.form-error', outlet)
  const isOpen = () => dialog.open && remove.isConnected
  remove.onclick = async () => {
    remove.disabled = true
    feedback.textContent = ''
    try {
      await api(pathFor(model.name, getId(model, row)), 'DELETE')
      if (isOpen()) dialog.close()
      notify('ลบรายการแล้ว')
      await refresh()
    } catch (error) {
      if (isOpen()) feedback.textContent = messageOf(error)
      else notify(messageOf(error))
    }
    finally { remove.disabled = false }
  }
}

function recordDetails(model: CatalogEntry, row: RecordData) {
  const extra: { name: string; label: string; type?: string }[] = row.updatedAt ? [{ name: 'updatedAt', label: 'แก้ไขล่าสุด', type: 'DateTime' }] : []
  if (row.statusChangedAt) extra.push({ name: 'statusChangedAt', label: 'วันเปลี่ยนสถานะ', type: 'DateTime' })
  if (model.name === 'AdminSession') extra.unshift({ name: 'id', label: 'รหัสรายการ' })
  if (model.name === 'Person') {
    if (row.personnelCode) extra.unshift({ name: 'personnelCode', label: 'รหัสบุคลากร' })
    extra.push({ name: 'suspendedAt', label: 'สถานะหน้าที่' })
    if (model.canManagePersonnel) extra.push({ name: 'accountEmail', label: 'อีเมลบัญชีหลังบ้าน' })
  }
  const identifier = model.fields.find(field => field.id)
  const hasRecordCode = model.fields.some(field => field.name === 'recordCode')
  const fields = hasRecordCode ? model.fields.filter(field => !field.id) : model.fields
  if (hasRecordCode && identifier && row.recordCode != null && row.recordCode !== row[identifier.name]) extra.push(identifier)
  return '<dl class="detail">' + [...fields, ...extra].map(field => {
    const value = field.name === 'recordCode' ? row.recordCode ?? getId(model, row) : row[field.name]
    const photo = field.type === 'Bytes' && value && typeof value === 'object' && 'imagePreview' in value && value.imagePreview === true
      ? '<img class="file-record-image" width="160" height="108" loading="lazy" decoding="async" alt="' +
        esc(field.name === 'logoData' && row.logoAlt || 'รูปที่บันทึกไว้ · ' + field.label) + '" src="' +
        esc(pathFor(model.name, getId(model, row)) + '/files/' + encode(field.name)) + '">' : ''
    const text = field.name === 'positionId' && model.name === 'Person' ? personnelPosition(row) :
      field.name === 'suspendedAt' && model.name === 'Person' ? (value ? 'ระงับหน้าที่ · ' + display.formatDate(String(value)) : 'ปฏิบัติหน้าที่') : format(value, field, true)
    return '<div' + (field.type === 'Json' || model.name === 'CompanyProfile' && ['summary', 'description', 'contactAddress'].includes(field.name) ? ' class="full"' : '') +
      '><dt>' + esc(field.label) + '</dt><dd>' + esc(text) + photo + '</dd></div>'
  }).join('') + '</dl>'
}

function personnelPosition(row: RecordData) {
  return row.positionLabel || (row.legacyStaff ? 'ทีมงานเดิม · รอจัดตำแหน่ง' : '—')
}

function dutyDialog(model: CatalogEntry, row: RecordData, refresh: () => Promise<void>) {
  const suspend = !row.suspendedAt
  const title = suspend ? 'ระงับหน้าที่' : 'คืนหน้าที่'
  const description = suspend ? 'รายชื่อจะถูกซ่อนจากส่วนทีมงานและบัญชีที่ผูกไว้จะถูกตัดสิทธิ์เข้าหลังบ้าน' :
    'บุคลากรจะกลับสู่สถานะปฏิบัติหน้าที่ บัญชีที่ผูกไว้สามารถเข้าสู่ระบบใหม่ตามสิทธิ์ของตำแหน่ง'
  formDialog({ api, dialog, showDialog, notify }, title, String(row[model.title] ?? ''),
    '<p class="full">' + description + '</p>', 'ยืนยัน' + title, async () => {
      await api('/api/manage/personnel-duty', 'PATCH', { id: getId(model, row), revision: row.dutyRevision ?? null, suspended: suspend })
      notify(suspend ? 'ระงับหน้าที่แล้ว' : 'คืนหน้าที่แล้ว', 'records')
      await refresh()
    })
}

async function details(model: CatalogEntry, id: string, refresh: () => Promise<void>) {
  const token = showDialog('รายละเอียด', model.label)
  const outlet = $('#dialog-body')
  outlet.innerHTML = '<div class="message" role="status">กำลังโหลดรายละเอียด</div>' + skeleton()
  try {
    const row = await api<RecordData>(pathFor(model.name, id))
    if (token !== dialogVersion || !dialog.open) return
    $('#dialog-title').textContent = String(row[model.title] || getId(model, row))
    const personnel = model.name === 'Person' && model.personnelForm && model.canEdit
    outlet.innerHTML = recordDetails(model, row) + '<div class="dialog-actions">' +
      (model.canDelete ? actionButton('trash', 'ลบ', { attributes: 'data-remove' }) : '') +
      (personnel ? actionButton('personnel-work', 'ข้อมูลบุคลากร', { attributes: 'data-personnel-edit' }) : '') +
      (model.canManagePersonnel ? actionButton(row.suspendedAt ? 'clear' : 'revoke', row.suspendedAt ? 'คืนหน้าที่' : 'ระงับหน้าที่', { attributes: 'data-duty' }) : '') +
      (model.canEdit ? actionButton('edit', personnel ? personnelProfileLabel(model) : 'แก้ไข', { className: 'primary', attributes: 'data-edit' }) : '') + '</div>'
    if (model.canEdit) $('[data-edit]', outlet).onclick = () => openEditor(model, row, refresh)
    if (personnel) $('[data-personnel-edit]', outlet).onclick = () => openPersonnelEditor(model, id, refresh)
    if (model.canDelete) $('[data-remove]', outlet).onclick = () => removeDialog(model, row, refresh)
    if (model.canManagePersonnel) $('[data-duty]', outlet).onclick = () => dutyDialog(model, row, refresh)
  } catch (error) { if (token === dialogVersion && dialog.open) noticeError(outlet, error, () => details(model, id, refresh)) }
}

async function renderCompanyProfile(model: CatalogEntry, isCurrent: () => boolean) {
  main.innerHTML = pageTitle(model.label, model.description) + '<section class="panel company-profile"></section>'
  const panel = $('.company-profile', main)
  let records: RecordData[] = []
  let loaded = false
  let sequence = 0

  function display() {
    if (!records.length) {
      panel.innerHTML = '<div class="message"><strong>ยังไม่มีข้อมูลบริษัท</strong>' +
        (model.canCreate ? '<p>เพิ่มข้อมูลครั้งแรก แล้วแก้ไขโปรไฟล์เดิมได้จากหน้านี้</p>' +
          actionButton('add', 'เพิ่มข้อมูลบริษัท', { className: 'primary', attributes: 'data-company-add' }) : '') + '</div>'
      panel.querySelector<HTMLButtonElement>('[data-company-add]')?.addEventListener('click', () => edit(null, '[data-company-add]'))
      return
    }
    panel.innerHTML = records.map((row, index) => {
      const editButton = model.canEdit ? actionButton('edit', 'แก้ไขข้อมูลบริษัท', {
        className: 'primary', attributes: 'data-company-edit="' + index + '"',
      }) : ''
      const name = records.length > 1 ? '<h2>' + esc(row[model.title] || getId(model, row)) + '</h2>' : ''
      return '<article class="company-record">' + (name || editButton ? '<div class="company-record-top">' + name + editButton + '</div>' : '') +
        recordDetails(model, row) + '</article>'
    }).join('')
    for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-company-edit]')) {
      button.onclick = () => edit(records[Number(button.dataset.companyEdit)], '[data-company-edit="' + button.dataset.companyEdit + '"]')
    }
  }

  function edit(row: RecordData | null, trigger: string) {
    const request = ++sequence
    const active = () => isCurrent() && sequence === request
    panel.innerHTML = '<div class="company-record-top"><h2>' + (row ? 'แก้ไขข้อมูลบริษัท' : 'เพิ่มข้อมูลบริษัท') +
      '</h2></div><div class="company-editor"></div>'
    return renderEditor(model, row, {
      outlet: $('.company-editor', panel), active,
      cancel: () => { sequence++; display(); panel.querySelector<HTMLElement>(trigger)?.focus() },
      saved: refresh,
    })
  }

  async function refresh() {
    const request = ++sequence
    const active = () => isCurrent() && sequence === request
    panel.setAttribute('aria-busy', 'true')
    if (!loaded) panel.innerHTML = '<div class="message" role="status">กำลังโหลดข้อมูลบริษัท</div>' +
      '<div class="detail" aria-hidden="true">' + '<div><span class="skeleton"></span></div>'.repeat(8) + '</div>'
    try {
      const path = pathFor(model.name) + '?size=100'
      const first = await api<RecordPage>(path)
      const next = [...first.rows]
      // Keep any profiles created by earlier versions visible on this same page.
      for (let page = 2; active() && next.length < first.total && page <= Math.ceil(first.total / first.size); page++) {
        const result = await api<RecordPage>(path + '&page=' + page)
        next.push(...result.rows)
      }
      if (!active()) return
      records = next
      loaded = true
      display()
    } catch (error) {
      if (!active()) return
      if (loaded) { display(); notify(messageOf(error)) }
      else noticeError(panel, error, refresh)
    } finally { if (active()) panel.setAttribute('aria-busy', 'false') }
  }

  await refresh()
}

async function renderRecords(model: CatalogEntry, isCurrent: () => boolean) {
  const status = model.fields.find(field => field.name === 'status')
  const searchable = model.fields.some(field => field.type === 'String' && !field.objectId && !field.choices && (model.columns.includes(field.name) || field.name === model.title))
  const columns = model.columns.map(name => model.fields.find(field => field.name === name) || { name, label: 'รหัสรายการ', type: undefined, choices: undefined })
  const personnel = model.name === 'Person' && model.personnelForm
  main.innerHTML = pageTitle(model.label, model.description, model.canCreate
    ? actionButton(personnel ? 'personnel-add' : 'add', personnel ? 'เพิ่มบุคลากร' : 'เพิ่มรายการ', { className: 'primary', attributes: 'id="add"' }) : '') +
    '<section class="panel"><form class="filters">' + (searchable ? '<input type="search" name="q" aria-label="ค้นหารายการ" placeholder="ค้นหารายการ">' +
      actionButton('search', 'ค้นหา', { type: 'submit' }) : '') +
    (status?.choices ? '<label>สถานะ <select name="filter"><option value="">ทั้งหมด</option>' +
      status.choices.map(choice => '<option value="' + choice + '">' + labels[choice] + '</option>').join('') + '</select></label>' : '') +
    '<span class="count" role="status"></span></form><div id="rows" class="table-wrap"></div><div class="pager"></div></section>'
  const filters = $<HTMLFormElement>('.filters', main)
  const rows = $('#rows')
  const pager = $('.pager', main)
  const count = $('.count', main)
  const table = (items: string) => '<table><thead><tr>' + columns.map(field => '<th scope="col">' + esc(field.label) + '</th>').join('') +
    '<th scope="col">จัดการ</th></tr></thead><tbody>' + items + '</tbody></table>'
  let page = 1
  let pending = 0
  let populated = false
  async function refresh() {
    if (!isCurrent()) return
    const request = ++pending
    const fields = new FormData(filters)
    const q = String(fields.get('q') ?? '')
    const filter = String(fields.get('filter') ?? '')
    rows.setAttribute('aria-busy', 'true')
    count.textContent = 'กำลังโหลดรายการ'
    if (!populated) rows.innerHTML = table(Array.from({ length: 5 }, () => '<tr aria-hidden="true">' +
      Array.from({ length: columns.length + 1 }, () => '<td><span class="skeleton"></span></td>').join('') + '</tr>').join(''))
    try {
      const result = await api<RecordPage>(pathFor(model.name) + '?' + new URLSearchParams({ q, filter, page: String(page) }))
      if (!isCurrent() || request !== pending) return
      if (page > 1 && !result.rows.length && result.total > 0) { page--; return refresh() }
      populated = true
      count.textContent = result.total + ' รายการ'
      rows.innerHTML = result.rows.length ? table(result.rows.map((row, index) => {
        const button = (image: string, label: string, action: string, className = '') =>
          actionButton(image, label, { iconOnly: true, className, attributes: 'data-row="' + index + '" data-row-action="' + action + '"' })
        return '<tr>' + columns.map(field => {
          if (model.name !== 'Person' || field.name !== 'positionId') return '<td>' + esc(format(row[field.name], field)) + '</td>'
          return '<td>' + esc(personnelPosition(row)) + (row.suspendedAt ? ' <span class="users-status" data-status="suspended">ระงับหน้าที่</span>' : '') + '</td>'
        }).join('') +
          '<td><div class="row-actions">' + button('eye', 'ดูรายละเอียด', 'details') +
          (model.canEdit ? button('edit', 'แก้ไข', 'edit') : '') +
          (model.canDelete ? button('trash', 'ลบ', 'remove', 'remove-action') : '') + '</div></td></tr>'
      }).join('')) :
        '<div class="message"><strong>' + (q || filter ? 'ไม่พบรายการที่ตรงกับตัวกรอง' : 'ยังไม่มีรายการ') + '</strong><p>' +
        (q || filter ? 'ลองเปลี่ยนคำค้นหรือสถานะ' : model.canCreate ? 'กดเพิ่มรายการเพื่อเริ่มบันทึกข้อมูล' : 'เมื่อมีข้อมูลจะแสดงที่นี่') + '</p></div>'
      rows.querySelectorAll<HTMLButtonElement>('[data-row]').forEach(button => {
        button.onclick = () => {
          const row = result.rows[Number(button.dataset.row)]
          if (button.dataset.rowAction === 'edit') return openEditor(model, row, refresh)
          if (button.dataset.rowAction === 'remove') return removeDialog(model, row, refresh)
          return details(model, getId(model, row), refresh)
        }
      })
      const pages = Math.max(1, Math.ceil(result.total / result.size))
      pager.innerHTML = result.total > result.size || page > 1
        ? actionButton('previous', 'ก่อนหน้า', { attributes: 'data-prev' + (page <= 1 ? ' disabled' : '') }) +
          '<span>หน้า ' + page + ' / ' + pages + '</span>' +
          actionButton('chevron', 'ถัดไป', { attributes: 'data-next' + (page >= pages ? ' disabled' : '') })
        : ''
      if (pager.firstChild) {
        $('[data-prev]', pager).onclick = () => { page--; refresh() }
        $('[data-next]', pager).onclick = () => { page++; refresh() }
      }
    } catch (error) {
      if (isCurrent() && request === pending) {
        if (populated) notify(messageOf(error))
        else noticeError(rows, error, refresh)
        count.textContent = 'โหลดรายการไม่สำเร็จ'
      }
    } finally { if (isCurrent() && request === pending) rows.setAttribute('aria-busy', 'false') }
  }
  if (model.canCreate) $('#add').onclick = () => openEditor(model, null, refresh)
  filters.onsubmit = event => { event.preventDefault(); page = 1; refresh() }
  if (status?.choices) $<HTMLSelectElement>('select[name=filter]', filters).onchange = () => { page = 1; refresh() }
  await refresh()
}

async function render() {
  const version = ++viewVersion
  const isCurrent = () => version === viewVersion
  const recovery = location.hash.match(/^#reset-password\/([A-Za-z0-9_-]{43})$/)
  if (recovery) {
    resetToken = recovery[1]
    history.replaceState(null, '', location.pathname + '#reset-password')
  }
  const route = location.hash.slice(1) || 'overview'
  const active = route === 'login' && role ? 'overview' : route
  const recoveryPage = active === 'reset-password' || active === 'forgot-password'
  if (active !== 'reset-password') resetToken = ''
  const notice = authNotice
  authNotice = undefined
  releaseSettings?.()
  releaseSettings = undefined
  deactivateMELogoAnimation()
  if (dialog.open) dialog.close()
  drawer.close()
  for (const disclosure of toolbarMenus) disclosure.open = false
  toolbarSearch.hidden = true
  main.setAttribute('aria-busy', 'true')
  document.body.classList.toggle('account-mode', !role || recoveryPage)
  try {
    if (!role || recoveryPage) {
      renderAccount(main, { session, mode: active, esc, api, ready: applySession, logout, authNotice: notice, resetToken, resetDone, afterReset })
      resetDone = false
      return
    }
    if (active === 'overview') {
      updateLocation(active, overviewLabel, '')
      return await renderOverview(isCurrent)
    }
    if (active === 'website-settings') {
      const settings = availableSettings()
      if (settings.length || management?.users) {
        updateLocation(active, settingsLabel, 'เว็บไซต์')
        return renderWebsiteSettings(settings)
      }
    }
    if (active === 'organization' && management?.users) {
      updateLocation(active, organizationLabel, 'ตั้งค่าเว็บไซต์')
      return await renderOrganization(main, { api, dialog, showDialog, notify: message => notify(message, 'accounts') })
    }
    if (active === 'profile' && session.account) {
      updateLocation(active, profileLabel, '')
      return await renderPersonalProfile(main, api, profile => {
        if (session.account?.email !== profile.email) return
        session.account = { ...session.account, firstName: profile.firstName, lastName: profile.lastName, avatarUrl: profile.avatarUrl }
        updateAccount()
      })
    }
    if (active === 'management-reports' && management?.reports) {
      updateLocation(active, managementLabels.reports, 'จัดการระบบ')
      return renderReports(main, api)
    }
    if (active === 'management-users' && management?.users) {
      updateLocation(active, managementLabels.users, 'จัดการระบบ')
      return renderUsers(main, { api, dialog, showDialog, notify: message => notify(message, 'accounts') })
    }
    if (active === 'management-settings' && management?.settings) {
      updateLocation(active, managementLabels.settings, 'Workspace')
      releaseSettings = renderSystemSettings(main, {
        api, admin: !!management.users, company: catalog.some(model => model.name === 'CompanyProfile'),
        canWrite: management.settingsWrite,
        preferences: display.preferences, save: savePreferences, subscribe: display.subscribe,
        selectAppearance: patch => savePreferences(patch, true), notify,
      })
      return
    }
    if (active === 'requests' && role === 'admin') {
      updateLocation(active, requestsLabel, 'ผู้ใช้และสิทธิ์')
      return await renderRequests(main, { api, esc, showDialog, dialog, notify, noticeError, skeleton, isCurrent })
    }
    const model = catalog.find(model => model.name === active)
    if (model) {
      updateLocation(active, model.label, model.group)
      if (model.name === 'CompanyProfile') await renderCompanyProfile(model, isCurrent)
      else await renderRecords(model, isCurrent)
    } else {
      updateLocation(active, 'หน้านี้ใช้ไม่ได้', '')
      main.innerHTML = pageTitle('หน้านี้ใช้ไม่ได้', 'บัญชีของคุณไม่สามารถเปิดหน้านี้')
    }
  } finally {
    if (isCurrent()) {
      main.setAttribute('aria-busy', 'false')
      toolbarSearch.hidden = !main.querySelector('input[type=search]')
    }
  }
}

async function applySession(next: Session) {
  const nextCatalog = next.role ? await api<{ models: CatalogEntry[]; management?: ManagementAccess }>('/api/catalog') : { models: [] }
  if (next.role && !role) overviewIntroPending = true
  clearTimeout(noticeTimer)
  $('#notice').textContent = ''
  latestNotice.textContent = emptyNotice
  noticeDot.hidden = true
  session = next
  role = next.role
  catalog = nextCatalog.models
  management = 'management' in nextCatalog ? nextCatalog.management : undefined
  preferenceEpoch++
  preferenceRevision = 0
  display.quickChange(undefined)
  display.restore()
  confirmedPreferences = display.preferences()
  if (management?.settings) {
    try {
      const saved = await api<SavedPreferences>('/api/manage/preferences')
      preferenceRevision = saved.revision
      if (saved.values) {
        confirmedPreferences = saved.values
        display.applyPreferences(saved.values)
        display.remember()
      }
    } catch (error) { notify(messageOf(error)) }
    if (management.settingsWrite) display.quickChange(patch => { void savePreferences(patch).catch(error => notify(messageOf(error))) })
  }
  const website = next.dataSource === 'website'
  for (const label of document.querySelectorAll('[data-environment]')) {
    label.textContent = website ? 'ฐานข้อมูลเว็บไซต์' : 'สภาพแวดล้อมทดสอบ'
  }
  $('#database-name').textContent = website
    ? next.accountSource === 'shared' ? 'MongoDB · บัญชีกลาง' : 'MongoDB · บัญชีในเครื่อง'
    : 'MongoDB · mongoDBTEST'
  if (role) renderNav()
  else nav.replaceChildren()
  updateAccount()
  if ((next.role || next.onboarding) && ['#login', '#request'].includes(location.hash)) {
    history.replaceState(null, '', location.pathname)
  }
  await render()
  if (next.onboarding || next.role) main.focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

async function init() {
  showAccountLoading(main)
  try { await applySession(await api<Session>('/api/session')) }
  catch (error) { main.setAttribute('aria-busy', 'false'); noticeError(main, error, init) }
}

async function afterReset() {
  resetDone = true
  history.replaceState(null, '', location.pathname + '#login')
  await applySession({ ...session, role: null, account: null, onboarding: false })
}

async function logout() {
  signout.disabled = true
  try {
    await api('/api/account/logout', 'POST')
    history.replaceState(null, '', location.pathname)
    await applySession({ ...session, role: null, account: null, onboarding: false })
  } catch (error) { notify(messageOf(error)) }
  finally { signout.disabled = false }
}
signout.onclick = logout
const closeDialog = $<HTMLButtonElement>('.x', dialog)
closeDialog.onclick = () => dialog.close()
dialog.addEventListener('cancel', event => {
  if (dialog.querySelector('form[aria-busy="true"]')) event.preventDefault()
})
dialog.addEventListener('close', () => { dialogVersion++ })
menu.onclick = () => {
  drawer.showModal()
  menu.setAttribute('aria-expanded', 'true')
  nav.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
}
$('#close-menu').onclick = () => drawer.close()
const headerIcons: [HTMLElement, string][] = [[closeDialog, 'close'], [menu, 'menu'], [$('#close-menu'), 'close'], [signout, 'signout']]
for (const [button, name] of headerIcons) {
  const svg = button.querySelector('svg')
  if (svg) svg.outerHTML = icon(name)
  else button.innerHTML = icon(name)
  button.dataset.actionTooltip = button.getAttribute('aria-label') ?? button.textContent?.trim()
}
drawer.addEventListener('close', () => menu.setAttribute('aria-expanded', String(drawer.open)))
drawer.addEventListener('click', event => { if (event.target === drawer) drawer.close() })
sidebar.addEventListener('click', event => {
  if (!drawer.open || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return
  const link = event.target.closest('a')
  if (!link) return
  drawer.close()
  if (link.hash === location.hash) main.focus()
})
mobile.addEventListener('change', placeSidebar)
placeSidebar()

toolbarSearch.onclick = () => main.querySelector<HTMLInputElement>('input[type=search]')?.focus()
noticeMenu.addEventListener('toggle', () => { if (noticeMenu.open) noticeDot.hidden = true })
document.addEventListener('click', event => {
  if (!(event.target instanceof Node)) return
  for (const disclosure of toolbarMenus) {
    if (!disclosure.contains(event.target)) disclosure.open = false
  }
})
for (const disclosure of toolbarMenus) {
  disclosure.addEventListener('focusout', event => {
    if (event.relatedTarget instanceof Node && !disclosure.contains(event.relatedTarget)) disclosure.open = false
  })
  disclosure.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !disclosure.open) return
    event.preventDefault()
    disclosure.open = false
    disclosure.querySelector('summary')?.focus()
  })
}
$('.skip').onclick = event => {
  event.preventDefault()
  main.focus()
}
window.addEventListener('hashchange', () => {
  void render()
  main.focus({ preventScroll: true })
  window.scrollTo(0, 0)
})
installActionTooltips()
init()
