import { renderAccount, renderRequests, roleName, showAccountLoading } from './account-ui.js'
import { element as $, messageOf } from './dom.js'
import type { CatalogEntry, CatalogField, RecordData, RecordPage, Role, Session } from './contracts.js'

const main = $('#main')
const nav = $('#nav')
const dialog = $<HTMLDialogElement>('#dialog')
const signout = $<HTMLButtonElement>('#signout')
const menu = $('#menu')
const encode = (value: string) => encodeURIComponent(value)
const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => entities[char])
const pathFor = (name: string, id?: string | null) => '/api/records/' + name + (id == null ? '' : '/' + encode(id))
const dateFormat = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
const labels: Record<string, string> = {
  received: 'ได้รับแล้ว', reviewing: 'กำลังตรวจ', accepted: 'รับแล้ว', closed: 'ปิดแล้ว', pending: 'รอพิจารณา',
  approved: 'อนุมัติ', suspended: 'ระงับ', reviewed: 'ตรวจแล้ว', risk: 'มีความเสี่ยง', rejected: 'ไม่อนุมัติ',
  web: 'เว็บ', systems: 'ระบบ', integration: 'เชื่อมต่อระบบ', support: 'สนับสนุน', invite: 'เชิญบัญชี', reset: 'รีเซ็ตรหัสผ่าน',
}
let catalog: CatalogEntry[] = []
let role: Role | null = null
let session: Session = { role: null, onboarding: false, account: null, googleEnabled: false }
const googleFailed = new URL(location.href).searchParams.get('auth') === 'google'
if (googleFailed) history.replaceState(null, '', location.pathname + location.hash)
let viewVersion = 0
let dialogVersion = 0
let noticeTimer: ReturnType<typeof setTimeout> | undefined

async function api<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-MEPT-Lab': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.status === 204) return null as T
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'โหลดข้อมูลไม่สำเร็จ')
  return result
}

function notify(message: string) {
  clearTimeout(noticeTimer)
  $('#notice').textContent = message
  noticeTimer = setTimeout(() => { $('#notice').textContent = '' }, 3500)
}

function setMenu(open: boolean) {
  $('#sidebar').classList.toggle('open', open)
  menu.setAttribute('aria-expanded', String(open))
}

function noticeError(container: HTMLElement, error: unknown, retry?: () => void) {
  container.innerHTML = '<div class="message"><strong class="error" role="alert">' + esc(messageOf(error)) + '</strong>' + (retry ? '<p><button type="button">ลองอีกครั้ง</button></p>' : '') + '</div>'
  if (retry) $<HTMLButtonElement>('button', container).onclick = retry
}

function skeleton() {
  return '<div aria-hidden="true" class="message"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>'
}

function navFor(active: string) {
  const link = (key: string, text: string) => '<a href="#' + key + '"' + (key === active ? ' aria-current="page"' : '') + '>' + esc(text) + '</a>'
  const groups = Map.groupBy(catalog, model => model.group)
  const expanded = new Set([...nav.querySelectorAll<HTMLDetailsElement>('details[open]')].map(item => item.dataset.group))
  nav.innerHTML = link('overview', 'ภาพรวม') + [...groups].map(([group, models]) =>
    '<details data-group="' + esc(group) + '"' + (expanded.has(group) || models.some(model => model.name === active) || active === 'overview' && group === 'เว็บไซต์' ? ' open' : '') +
      '><summary>' + esc(group) + '</summary>' + models.map(model => link(model.name, model.label)).join('') + '</details>').join('')
    + (role === 'admin' ? '<div class="nav-accounts">' + link('requests', 'คำขอเข้าหลังบ้าน') + '</div>' : '')
}

function format(value: unknown, field?: Pick<CatalogField, 'choices'> & { type?: string }, full = false) {
  if (value == null || value === '') return '—'
  if (field?.choices && typeof value === 'string') return labels[value] || value
  if (field?.type === 'DateTime' && typeof value === 'string') return dateFormat.format(new Date(value))
  if (typeof value === 'boolean') return value ? 'ใช่' : 'ไม่ใช่'
  if (field?.type === 'Bytes' && typeof value === 'object' && 'byteLength' in value && typeof value.byteLength === 'number') {
    return Math.ceil(value.byteLength / 1024) + ' KB'
  }
  if (typeof value === 'object') return JSON.stringify(value, null, full ? 2 : 0)
  return String(value)
}

const pageTitle = (title: string, explanation: string, actions = '') =>
  '<header class="page-head"><div><h1>' + esc(title) + '</h1><p>' + esc(explanation) + '</p></div>' + actions + '</header>'

async function renderOverview(isCurrent: () => boolean) {
  const options = [
    ['projects', 'Project', 'ผลงานที่เผยแพร่', 'นับรายการที่ถึงวันเผยแพร่แล้ว'],
    ['applications', 'InternshipApplication', 'ใบสมัครใหม่', 'นับสถานะได้รับแล้ว'],
    ['software', 'AiExpressSoftware', 'ซอฟต์แวร์กำลังตรวจ', 'นับสถานะกำลังตรวจ'],
    ['prompts', 'AiExpressPrompt', 'พรอมต์รอพิจารณา', 'นับสถานะรอพิจารณา'],
  ].filter(([, target]) => catalog.some(model => model.name === target))
  const shortcuts = ['Project', 'WebsiteContent', 'InternshipApplication', 'AiExpressSoftware', 'AdminMember']
    .map(name => catalog.find(model => model.name === name)).filter(model => model !== undefined)
  main.innerHTML = '<section class="hero"><h1>พื้นที่จัดการข้อมูล</h1><p>ดูสถานะงานและจัดการข้อมูลเว็บไซต์ ใบสมัคร และคลัง AI Express</p></section>' +
    '<div id="metrics" class="metrics" aria-label="ตัวชี้วัดภาพรวม" aria-busy="true">' + options.map(([, , name, help]) =>
      '<article class="metric"><span>' + name + '</span><strong class="skeleton" aria-hidden="true"></strong><small>' + help + '</small></article>').join('') + '</div>' +
    '<section class="panel"><div class="panel-head"><h2>เปิดงานที่ดูแล</h2>' + (role === 'admin' ? '<button id="examples">เพิ่มข้อมูลตัวอย่าง</button>' : '') +
    '</div><div class="shortcuts">' + shortcuts.map(model => '<a class="shortcut" href="#' + model.name + '"><span>' + esc(model.label) + ' ↗</span><small>' +
      esc(model.description) + '</small></a>').join('') + '</div></section>'
  const refresh = async () => {
    const outlet = $('#metrics')
    try {
      const metrics = await api<Record<string, number | null>>('/api/overview')
      if (!isCurrent()) return
      outlet.innerHTML = options.filter(([key]) => metrics[key] != null).map(([key, target, name, help]) =>
        '<a class="metric" href="#' + target + '"><span>' + name + '</span><strong>' + metrics[key] + '</strong><small>' + help + '</small></a>').join('')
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
  $('#dialog-body').innerHTML = ''
  if (!dialog.open) dialog.showModal()
  return dialogVersion
}

function localInput(date: unknown) {
  if (typeof date !== 'string' || !date) return ''
  const value = new Date(date)
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

async function openEditor(model: CatalogEntry, row: RecordData | null, refresh: () => Promise<void>) {
  const editing = !!row
  const token = showDialog(editing ? 'แก้ไขรายการ' : 'เพิ่มรายการ', model.label)
  const outlet = $('#dialog-body')
  const fields = model.fields.filter(field => !(field.id && (editing || field.generated)))
  const known = fields.filter(field => field.relation && catalog.some(target => target.name === field.relation))
  outlet.innerHTML = '<div class="message" role="status">กำลังเตรียมแบบฟอร์ม</div>' + skeleton()
  const choices = await Promise.all(known.map(async field => {
    try {
      const target = catalog.find(target => target.name === field.relation)
      if (!target) return []
      const { rows } = await api<RecordPage>(pathFor(target.name) + '?size=100')
      return rows.map(row => ({ id: row[target.identifier], label: row[target.title] || row[target.identifier] }))
    } catch { return [] }
  }))
  if (token !== dialogVersion || !dialog.open) return
  const fieldMarkup = (field: CatalogField, index: number) => {
    const value = row?.[field.name] ?? (!editing ? field.default : null)
    const required = !editing && field.required && !field.allowEmpty ? ' required' : ''
    const key = field.name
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
    } else if (field.type === 'Bytes') {
      widget = '<input type="file"' + name + '>'
      help = value ? 'มีไฟล์เดิม ' + format(value, field) : 'ขนาดไฟล์ไม่เกิน 2 MB'
      if (value && field.nullable) help += '<label class="check"><input name="clear-' + key + '" type="checkbox"> ล้างไฟล์เดิม</label>'
    } else {
      const type = field.type === 'Int' ? 'number' : field.type === 'DateTime' ? 'datetime-local' : field.email ? 'email' : field.url ? 'url' : 'text'
      const list = known.indexOf(field)
      const options = list >= 0 ? choices[list] : []
      widget = '<input type="' + type + '"' + name + required + ' value="' + esc(type === 'datetime-local' ? localInput(value) : value) + '"' +
        (options.length ? ' list="choose-' + index + '"' : '') + '>'
      if (options.length) widget += '<datalist id="choose-' + index + '">' + options.map(item => '<option value="' + esc(item.id) + '" label="' + esc(item.label) + '"></option>').join('') + '</datalist>'
      if (field.relation) help = 'เลือกจากรายการ หรือกรอกรหัสที่อยู่ในฐานทดสอบ'
    }
    const binHelp = field.type === 'Bytes' && value && field.nullable
    if (binHelp) {
      return '<div class="full"><label class="field-label" for="field-' + key + '">' + title + '</label>' + widget +
        '<small>มีไฟล์เดิม ' + format(value, field) + '</small><label class="check"><input name="clear-' + key + '" type="checkbox"> ล้างไฟล์เดิม</label></div>'
    }
    return '<label class="' + (full ? 'full' : '') + '"><span>' + title + '</span>' + widget + (help ? '<small>' + help + '</small>' : '') + '</label>'
  }
  outlet.innerHTML = '<form id="editor"><div class="fields">' + fields.map(fieldMarkup).join('') +
    '</div><div class="form-error" role="alert"></div><div class="dialog-actions"><button type="button" data-cancel>ยกเลิก</button><button class="primary" type="submit">บันทึก</button></div></form>'
  const form = $<HTMLFormElement>('#editor')
  $<HTMLButtonElement>('[data-cancel]', form).onclick = () => dialog.close()
  form.querySelector<HTMLElement>('input:not([type=checkbox]),select,textarea')?.focus()
  form.onsubmit = async event => {
    event.preventDefault()
    const save = event.submitter ?? $<HTMLButtonElement>('button[type=submit]', form)
    if (!(save instanceof HTMLButtonElement)) return
    save.disabled = true
    save.textContent = 'กำลังบันทึก'
    $('.form-error', form).textContent = ''
    try {
      const data: RecordData = {}
      for (const field of fields) {
        const input = form.elements.namedItem(field.name)
        if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement)) continue
        let value: unknown = input.value
        if (field.type === 'Boolean') value = input instanceof HTMLInputElement && input.checked
        if (field.type === 'Bytes') {
          const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined
          const clear = form.elements.namedItem('clear-' + field.name)
          if (!file && !(clear instanceof HTMLInputElement && clear.checked)) continue
          if (file) {
            if (file.size > 2_097_152) throw new Error(field.label + ' ขนาดเกิน 2 MB')
            const bytes = new Uint8Array(await file.arrayBuffer())
            let binary = ''
            for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
            value = btoa(binary)
          } else value = null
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
        if (editing && JSON.stringify(value) === JSON.stringify(previous)) continue
        data[field.name] = value
      }
      if (editing && !Object.keys(data).length) { notify('ยังไม่มีข้อมูลที่เปลี่ยน'); return }
      await api(pathFor(model.name, row && getId(model, row)), editing ? 'PATCH' : 'POST', data)
      if (token === dialogVersion) dialog.close()
      notify(editing ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มรายการแล้ว')
      await refresh()
    } catch (error) { $('.form-error', form).textContent = messageOf(error) }
    finally { save.disabled = false; save.textContent = 'บันทึก' }
  }
}

function getId(model: CatalogEntry, row: RecordData) { return String(row[model.identifier] ?? row.id ?? '') }

function removeDialog(model: CatalogEntry, row: RecordData, refresh: () => Promise<void>) {
  showDialog('ยืนยันการลบ', model.label)
  const outlet = $('#dialog-body')
  outlet.innerHTML = '<div class="confirm"><p>ลบ <strong>' + esc(row[model.title] || getId(model, row)) + '</strong> ออกจากฐานข้อมูลทดสอบ?</p></div>' +
    '<div class="form-error" role="alert"></div><div class="dialog-actions"><button data-cancel>ยกเลิก</button><button class="danger">ลบรายการ</button></div>'
  $<HTMLButtonElement>('[data-cancel]', outlet).onclick = () => dialog.close()
  $('[data-cancel]', outlet).focus()
  const remove = $<HTMLButtonElement>('.danger', outlet)
  remove.onclick = async () => {
    remove.disabled = true
    try { await api(pathFor(model.name, getId(model, row)), 'DELETE'); dialog.close(); notify('ลบรายการแล้ว'); await refresh() }
    catch (error) { $('.form-error', outlet).textContent = messageOf(error) }
    finally { remove.disabled = false }
  }
}

async function details(model: CatalogEntry, id: string, refresh: () => Promise<void>) {
  const token = showDialog('รายละเอียด', model.label)
  const outlet = $('#dialog-body')
  outlet.innerHTML = '<div class="message" role="status">กำลังโหลดรายละเอียด</div>' + skeleton()
  try {
    const row = await api<RecordData>(pathFor(model.name, id))
    if (token !== dialogVersion || !dialog.open) return
    $('#dialog-title').textContent = String(row[model.title] || getId(model, row))
    const extra: { name: string; label: string; type?: string }[] = row.updatedAt ? [{ name: 'updatedAt', label: 'แก้ไขล่าสุด', type: 'DateTime' }] : []
    if (row.statusChangedAt) extra.push({ name: 'statusChangedAt', label: 'วันเปลี่ยนสถานะ', type: 'DateTime' })
    if (model.name === 'AdminSession') extra.unshift({ name: 'id', label: 'รหัสรายการ' })
    outlet.innerHTML = '<dl class="detail">' + [...model.fields, ...extra].map(field =>
      '<div' + (field.type === 'Json' ? ' class="full"' : '') + '><dt>' + esc(field.label) + '</dt><dd>' +
        esc(format(row[field.name], field, true)) + '</dd></div>').join('') + '</dl><div class="dialog-actions">' +
      (model.canDelete ? '<button data-remove>ลบ</button>' : '') + (model.canEdit ? '<button class="primary" data-edit>แก้ไข</button>' : '') + '</div>'
    if (model.canEdit) $('[data-edit]', outlet).onclick = () => openEditor(model, row, refresh)
    if (model.canDelete) $('[data-remove]', outlet).onclick = () => removeDialog(model, row, refresh)
  } catch (error) { if (token === dialogVersion && dialog.open) noticeError(outlet, error, () => details(model, id, refresh)) }
}

async function renderRecords(model: CatalogEntry, isCurrent: () => boolean) {
  const status = model.fields.find(field => field.name === 'status')
  const searchable = model.fields.some(field => field.type === 'String' && !field.objectId && !field.choices && (model.columns.includes(field.name) || field.name === model.title))
  const columns = model.columns.map(name => model.fields.find(field => field.name === name) || { name, label: 'รหัสรายการ', type: undefined, choices: undefined })
  main.innerHTML = pageTitle(model.label, model.description, model.canCreate ? '<button id="add" class="primary">+ เพิ่มรายการ</button>' : '') +
    '<section class="panel"><form class="filters">' + (searchable ? '<input type="search" name="q" aria-label="ค้นหารายการ" placeholder="ค้นหารายการ"><button>ค้นหา</button>' : '') +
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
      rows.innerHTML = result.rows.length ? table(result.rows.map((row, index) =>
        '<tr>' + columns.map(field => '<td>' + esc(format(row[field.name], field)) + '</td>').join('') +
        '<td><button data-row="' + index + '">ดูรายละเอียด</button></td></tr>').join('')) :
        '<div class="message"><strong>' + (q || filter ? 'ไม่พบรายการที่ตรงกับตัวกรอง' : 'ยังไม่มีรายการ') + '</strong><p>' +
        (q || filter ? 'ลองเปลี่ยนคำค้นหรือสถานะ' : model.canCreate ? 'กดเพิ่มรายการเพื่อเริ่มบันทึกข้อมูล' : 'เมื่อมีข้อมูลจะแสดงที่นี่') + '</p></div>'
      rows.querySelectorAll<HTMLButtonElement>('[data-row]').forEach(button => {
        button.onclick = () => details(model, getId(model, result.rows[Number(button.dataset.row)]), refresh)
      })
      const pages = Math.max(1, Math.ceil(result.total / result.size))
      pager.innerHTML = result.total > result.size || page > 1 ? '<button data-prev' + (page <= 1 ? ' disabled' : '') +
        '>ก่อนหน้า</button><span>หน้า ' + page + ' / ' + pages + '</span><button data-next' + (page >= pages ? ' disabled' : '') + '>ถัดไป</button>' : ''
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
  const active = location.hash.slice(1) || 'overview'
  if (dialog.open) dialog.close()
  setMenu(false)
  main.setAttribute('aria-busy', 'true')
  document.body.classList.toggle('account-mode', !role)
  try {
    if (!role) {
      renderAccount(main, { session, mode: active, esc, api, ready: applySession, logout, googleFailed })
      return
    }
    navFor(active)
    $('#signed-in-name').textContent = [session.account?.firstName, session.account?.lastName].filter(Boolean).join(' ')
    $('#signed-in-name').title = roleName(role)
    if (active === 'overview') return await renderOverview(isCurrent)
    if (active === 'requests' && role === 'admin') {
      return await renderRequests(main, { api, esc, showDialog, dialog, notify, noticeError, skeleton, isCurrent })
    }
    const model = catalog.find(model => model.name === active)
    if (model) await renderRecords(model, isCurrent)
    else main.innerHTML = pageTitle('หน้านี้ใช้ไม่ได้', 'บัญชีของคุณไม่สามารถเปิดหน้านี้')
  } finally { if (isCurrent()) main.setAttribute('aria-busy', 'false') }
}

async function applySession(next: Session) {
  const nextCatalog = next.role ? (await api<{ models: CatalogEntry[] }>('/api/catalog')).models : []
  session = next
  role = next.role
  catalog = nextCatalog
  if ((next.role || next.onboarding) && ['#login', '#request'].includes(location.hash)) {
    history.replaceState(null, '', location.pathname)
  }
  await render()
  if (next.onboarding || next.role) main.focus()
}

async function init() {
  showAccountLoading(main)
  try { await applySession(await api<Session>('/api/session')) }
  catch (error) { main.setAttribute('aria-busy', 'false'); noticeError(main, error, init) }
}

async function logout() {
  signout.disabled = true
  try {
    await api('/api/account/logout', 'POST')
    history.replaceState(null, '', location.pathname)
    await applySession({ role: null, account: null, onboarding: false, googleEnabled: session.googleEnabled })
  } catch (error) { notify(messageOf(error)) }
  finally { signout.disabled = false }
}
signout.onclick = logout
$('.x', dialog).onclick = () => dialog.close()
dialog.addEventListener('close', () => { dialogVersion++ })
menu.onclick = () => setMenu(menu.getAttribute('aria-expanded') !== 'true')
nav.addEventListener('click', event => { if (event.target instanceof Element && event.target.closest('a')) setMenu(false) })
window.addEventListener('hashchange', () => { render(); main.focus() })
init()
