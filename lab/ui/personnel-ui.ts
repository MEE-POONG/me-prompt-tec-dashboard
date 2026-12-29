import { fileLimitLabel, maxFileBytes, type Api } from './contracts.js'
import { actionButton, element, escapeLabel, fileBase64, filePicker, icon, installFilePickers, messageOf, showAccountAvatar } from './dom.js'
import { profileSkillLimit, type Department, type Organization, type PersonalProfile, type Position } from './management-contracts.js'
import { needsWorkDetails, personnelLabels, personnelStatuses, personnelTypes, PersonnelValidationError, validatePersonnel,
  type PersonnelDetails, type PersonnelField, type PersonnelOptions, type PersonnelRecord, type PersonnelType } from './personnel-contracts.js'
import { imageUrl, recordImage } from './record-fields.js'
import { enforceGrantView, formDialog, grantTable, html, readGrants, type ManagementDialog } from './users-ui.js'

type PersonnelEditor = {
  outlet: HTMLElement; api: Api; id?: string; active: () => boolean; cancel: () => void; saved: (record: PersonnelRecord) => Promise<void>
  assignment?: { linkAccount: boolean }
  initialType?: PersonnelType
}

const organizationPath = '/api/manage/organization'
export const unassignedLegacy = 'legacy-staff'

export function personnelPositionField({ departments, positions }: Organization, value?: unknown, legacy = false) {
  const hint = positions.length ? 'เลือกตำแหน่งจากแผนกที่สังกัด' : 'สร้างตำแหน่งได้ในเมนูแผนก ตำแหน่ง และสิทธิ์'
  const options = departments.map(department => {
    const group = positions.filter(position => position.departmentId === department.id)
    return group.length ? '<optgroup label="' + html(department.name) + '">' + group.map(position =>
      '<option value="' + html(position.id) + '"' + (position.id === value ? ' selected' : '') + '>' + html(position.name) + '</option>').join('') + '</optgroup>' : ''
  }).join('')
  return '<label><span id="position-label">ตำแหน่งหลังบ้าน</span>' +
    '<select name="positionId" id="field-positionId" aria-labelledby="position-label" aria-describedby="position-hint"><option value="">ไม่มีตำแหน่ง</option>' +
    (legacy ? '<option value="' + unassignedLegacy + '" selected>คงสถานะทีมงานเดิม</option>' : '') +
    (value && !positions.some(position => position.id === value) ? '<option value="' + html(value) + '" selected>ตำแหน่งเดิม</option>' : '') +
    options + '</select><small id="position-hint">' + hint + '</small></label>'
}

export function personnelAccountField(email?: unknown) {
  return '<label class="full"><span id="personnel-account-label">อีเมลบัญชีหลังบ้าน</span><input name="accountEmail" type="email" maxlength="254"' +
    ' placeholder="เช่น name@example.com"' +
    ' aria-labelledby="personnel-account-label" aria-describedby="personnel-account-hint" value="' + html(email) +
    '"><small id="personnel-account-hint">เมื่อผูกบัญชีแล้ว สิทธิ์เข้าถึงจะอ้างอิงจากตำแหน่งที่เลือก</small></label>'
}

export function installPersonnelPositionHint(form: HTMLFormElement) {
  const select = form.querySelector<HTMLSelectElement>('#field-positionId')
  const hint = form.querySelector<HTMLElement>('#position-hint')
  const defaultHint = hint?.textContent ?? ''
  const update = () => {
    if (!select || !hint) return
    const group = select.selectedOptions[0]?.parentElement
    hint.textContent = group instanceof HTMLOptGroupElement ? 'แผนก ' + group.label : defaultHint
  }
  select?.addEventListener('change', update)
  update()
  return update
}

const personnelExamples: Partial<Record<PersonnelField, string>> = {
  prefix: 'เช่น นาย นาง หรือ นางสาว', nickname: 'เช่น นุ่น', firstName: 'เช่น สมหญิง', lastName: 'เช่น ใจดี',
  phone: 'เช่น 081-234-5678', email: 'เช่น name@example.com', department: 'เช่น ทีมพัฒนาเว็บไซต์',
  position: 'เช่น นักออกแบบผลิตภัณฑ์', school: 'เช่น มหาวิทยาลัยเชียงใหม่', major: 'เช่น วิทยาการคอมพิวเตอร์',
  studentCode: 'เช่น 660123456',
}
const workFields = new Set<PersonnelField>(['department', 'position', 'startDate'])
const requiredMark = (name: PersonnelField) => ' <span aria-hidden="true"' + (workFields.has(name) ? ' data-work-required' : '') + '>*</span>'
const fieldTitle = (name: PersonnelField, required: boolean) => personnelLabels[name] + (required ? requiredMark(name) : '')
const textInput = (name: PersonnelField, details: PersonnelDetails | null, required = false, type = 'text', attributes = '') =>
  '<label><span>' + fieldTitle(name, required) + '</span><input type="' + type + '" name="' + name + '" value="' +
  escapeLabel(details?.[name] ?? '') + '"' + (required ? ' required' : '') + (attributes ? ' ' + attributes : '') +
  (type === 'date' ? ' aria-describedby="hint-' + name + '"><small id="hint-' + name + '">เลือก' + personnelLabels[name] + 'จากปฏิทิน</small>' :
    ' placeholder="' + (personnelExamples[name] ?? 'กรอก' + personnelLabels[name]) + '">') + '</label>'

function selectField(name: PersonnelField, labels: Record<string, string>, value: string) {
  return '<label><span>' + fieldTitle(name, true) + '</span><select name="' + name + '" required><option value="">เลือก' + personnelLabels[name] + '</option>' +
    Object.entries(labels).map(([key, label]) => '<option value="' + key + '"' + (key === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label>'
}

function organizationField(name: 'department' | 'position', values: string[], selected: string) {
  const label = personnelLabels[name]
  const custom = !values.length || !!selected && !values.includes(selected)
  return '<div class="personnel-organization" data-organization="' + name + '"><label><span>' + fieldTitle(name, true) +
    '</span><select name="' + name + '" required><option value="">เลือก' + label + '</option>' + values.map(value =>
      '<option value="' + escapeLabel(value) + '"' + (value === selected ? ' selected' : '') + '>' + escapeLabel(value) + '</option>').join('') +
    '<option value="" data-custom' + (custom ? ' selected' : '') + '>ระบุ' + label + '</option></select></label><label data-organization-custom' +
    (custom ? '' : ' hidden') + '><span>ชื่อ' + label + requiredMark(name) + '</span><input name="' + name + 'Custom" maxlength="120" placeholder="' + personnelExamples[name] + '" value="' +
    escapeLabel(custom ? selected : '') + '"' + (custom ? ' required' : ' disabled') + '></label></div>'
}

const sectionTitle = (glyph: string, title: string) => '<h3>' + icon(glyph) + '<span>' + title + '</span></h3>'

function editorMarkup(person: PersonnelRecord | null, options: PersonnelOptions, assignmentFields: string, initialType?: PersonnelType) {
  const details = person?.details ?? null
  const storedPhoto = imageUrl(person?.photoUrl)
  const websitePhoto = imageUrl(person?.websitePhotoUrl)
  return '<form class="personnel-editor"><div class="personnel-sections">' +
    '<section class="personnel-section">' + sectionTitle('personnel-user', 'ข้อมูลส่วนบุคคล') +
    '<div class="fields">' + (storedPhoto ? '<div class="full personnel-saved-photo">' + recordImage(storedPhoto, 'รูปโปรไฟล์ที่บันทึกไว้', 'record-avatar-large') + '<span>รูปโปรไฟล์ที่บันทึกไว้</span></div>' : '') +
    (websitePhoto && websitePhoto !== storedPhoto ? '<div class="full personnel-saved-photo">' + recordImage(websitePhoto, 'รูปจาก URL บนเว็บไซต์', 'record-avatar-large') + '<span>รูปจาก URL บนเว็บไซต์</span></div>' : '') +
    filePicker({ name: 'profilePhoto', label: 'รูปโปรไฟล์', nullable: true }, storedPhoto ? 'รูปโปรไฟล์เดิม' : '') +
    textInput('prefix', details, false, 'text', 'autocomplete="honorific-prefix" maxlength="40"') +
    textInput('nickname', details, false, 'text', 'autocomplete="nickname" maxlength="60"') +
    textInput('firstName', details, true, 'text', 'autocomplete="given-name" maxlength="120"') +
    textInput('lastName', details, true, 'text', 'autocomplete="family-name" maxlength="120"') +
    textInput('birthDate', details, false, 'date', 'autocomplete="bday"') +
    textInput('phone', details, false, 'tel', 'autocomplete="tel" maxlength="32"') +
    textInput('email', details, false, 'email', 'autocomplete="email" maxlength="254"') + '</div></section>' +
    '<section class="personnel-section">' + sectionTitle('personnel-work', 'ข้อมูลการทำงาน') + '<div class="fields">' +
    '<label><span>รหัสบุคลากร</span><input id="personnel-code" readonly value="' + escapeLabel(person?.code ?? '') +
    '" placeholder="ระบบจะสร้างเมื่อบันทึก"' + (person?.code ? ' lang="en"' : '') + '></label>' +
    selectField('type', personnelTypes, details?.type ?? initialType ?? '') + organizationField('department', options.departments, details?.department ?? '') +
    organizationField('position', options.positions, details?.position ?? '') + textInput('startDate', details, true, 'date') +
    selectField('status', personnelStatuses, details?.status ?? 'active') + '</div></section>' +
    '<div class="personnel-internship" data-internship><div class="personnel-internship-inner"><fieldset class="personnel-section">' +
    sectionTitle('personnel-study', 'ข้อมูลนักศึกษาฝึกงาน') + '<div class="fields">' +
    textInput('school', details, true, 'text', 'maxlength="180"') + textInput('major', details, true, 'text', 'maxlength="180"') +
    textInput('studentCode', details, true, 'text', 'maxlength="60"') + textInput('endDate', details, true, 'date') +
    '</div></fieldset></div></div>' + assignmentFields + '</div><div class="form-error" role="alert"></div><div class="dialog-actions">' +
    actionButton('personnel-cancel', 'ยกเลิก', { attributes: 'data-personnel-cancel' }) +
    actionButton('personnel-save', 'บันทึกข้อมูล', { type: 'submit', className: 'primary' }) + '</div></form>'
}

export async function renderPersonnelEditor({ outlet, api, id, active, cancel, saved, assignment, initialType }: PersonnelEditor) {
  const base = '/api/records/Person'
  const path = base + (id ? '/' + encodeURIComponent(id) : '') + '?personnel=1'
  outlet.innerHTML = '<div class="message" role="status">กำลังเตรียมฟอร์มบุคลากร…</div>' +
    '<div class="fields profile-skeleton" aria-hidden="true">' + '<span class="skeleton"></span>'.repeat(8) + '</div>'
  let options: PersonnelOptions
  let record: PersonnelRecord | null
  let organization: Organization | null
  try {
    [options, record, organization] = await Promise.all([
      api<PersonnelOptions>(base + '?personnel=options'), id ? api<PersonnelRecord>(path) : Promise.resolve(null),
      assignment ? api<Organization>(organizationPath) : Promise.resolve(null),
    ])
  } catch (error) {
    if (active()) {
      outlet.innerHTML = '<p class="message error" role="alert"></p><div class="dialog-actions">' +
        actionButton('personnel-cancel', 'ยกเลิก', { attributes: 'data-personnel-cancel' }) + '</div>'
      element('.message', outlet).textContent = messageOf(error)
      element('[data-personnel-cancel]', outlet).onclick = cancel
    }
    return
  }
  if (!active()) return
  const assignmentFields = organization ? '<section class="personnel-section">' + sectionTitle('accounts', 'สิทธิ์บัญชีหลังบ้าน') +
    '<div class="fields">' + personnelPositionField(organization) + (assignment?.linkAccount ? personnelAccountField() : '') + '</div></section>' : ''
  outlet.innerHTML = editorMarkup(record, options, assignmentFields, initialType)
  const form = element<HTMLFormElement>('form', outlet)
  const submit = element<HTMLButtonElement>('button[type=submit]', form)
  const cancelButton = element<HTMLButtonElement>('[data-personnel-cancel]', form)
  const closeButton = form.closest('dialog')?.querySelector<HTMLButtonElement>('.x')
  const feedback = element('.form-error', form)
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement
  const type = field('type')
  const internship = element('[data-internship]', form)
  const internshipFields = element<HTMLFieldSetElement>('fieldset', internship)
  const toggleInternship = () => {
    const on = type.value === 'intern'
    internship.toggleAttribute('data-active', on)
    internship.setAttribute('aria-hidden', String(!on))
    internship.inert = !on
    internshipFields.disabled = !on
  }
  type.addEventListener('change', toggleInternship)
  toggleInternship()
  const startDate = field('startDate') as HTMLInputElement
  const endDate = field('endDate') as HTMLInputElement
  const constrainEndDate = () => { endDate.min = startDate.value }
  startDate.addEventListener('input', constrainEndDate)
  constrainEndDate()
  const syncWorkFields = [() => {
    startDate.required = needsWorkDetails(type.value)
    for (const mark of form.querySelectorAll<HTMLElement>('[data-work-required]')) mark.hidden = !startDate.required
  }]
  for (const group of form.querySelectorAll<HTMLElement>('[data-organization]')) {
    const select = element<HTMLSelectElement>('select', group)
    const custom = element('[data-organization-custom]', group)
    const input = element<HTMLInputElement>('input', custom)
    const sync = () => {
      const on = !!select.selectedOptions[0]?.hasAttribute('data-custom')
      custom.hidden = !on
      input.disabled = !on
      input.required = on && needsWorkDetails(type.value)
      select.required = !on && needsWorkDetails(type.value)
    }
    select.addEventListener('change', sync)
    syncWorkFields.push(sync)
  }
  const updateWorkFields = () => syncWorkFields.forEach(sync => sync())
  type.addEventListener('change', updateWorkFields)
  updateWorkFields()
  installFilePickers(form)
  installPersonnelPositionHint(form)
  cancelButton.onclick = cancel
  const submissionId = id ? undefined : crypto.randomUUID()
  field('firstName').focus()

  form.onsubmit = async event => {
    event.preventDefault()
    if (submit.disabled) return
    feedback.textContent = ''
    const data = Object.fromEntries(new FormData(form))
    for (const name of ['department', 'position']) {
      if (typeof data[name + 'Custom'] === 'string') data[name] = data[name + 'Custom']
    }
    let details: PersonnelDetails
    try { details = validatePersonnel(data) }
    catch (error) {
      feedback.textContent = messageOf(error)
      if (error instanceof PersonnelValidationError) (Object.hasOwn(data, error.field + 'Custom') ? field(error.field + 'Custom') : field(error.field))?.focus()
      return
    }
    const picked = data.profilePhoto
    if (picked instanceof File && picked.size && (picked.size > maxFileBytes || picked.type && !['image/jpeg', 'image/png', 'image/webp'].includes(picked.type))) {
      feedback.textContent = 'รูปโปรไฟล์รองรับ JPG, PNG และ WebP ขนาดไม่เกิน 5 MB'
      field('profilePhoto').focus()
      return
    }
    const label = element('span', submit)
    const buttons = closeButton ? [submit, cancelButton, closeButton] : [submit, cancelButton]
    buttons.forEach(button => { button.disabled = true })
    form.setAttribute('aria-busy', 'true')
    label.textContent = 'กำลังบันทึก…'
    submit.setAttribute('aria-label', 'กำลังบันทึก')
    try {
      const profilePhoto = picked instanceof File && picked.size ? await fileBase64(picked) : data['clear-profilePhoto'] ? null : undefined
      const positionId = data.positionId || undefined
      const accountEmail = typeof data.accountEmail === 'string' ? data.accountEmail.trim() || undefined : undefined
      const result = await api<PersonnelRecord>(path, id ? 'PATCH' : 'POST', { details, submissionId, profilePhoto, positionId, accountEmail })
      if (active()) await saved(result)
    } catch (error) { if (active()) feedback.textContent = messageOf(error) }
    finally {
      if (active()) {
        buttons.forEach(button => { button.disabled = false })
        form.removeAttribute('aria-busy')
        label.textContent = 'บันทึกข้อมูล'
        submit.setAttribute('aria-label', 'บันทึกข้อมูล')
      }
    }
  }
}

const title = (heading: string, description: string, actions = '') =>
  '<header class="page-head"><div><h1>' + heading + '</h1><p>' + description + '</p></div>' + actions + '</header>'

function loadError(outlet: HTMLElement, cause: unknown, retry: () => void) {
  outlet.innerHTML = '<div class="message"><p class="error" role="alert">' + html(messageOf(cause)) +
    '</p><button type="button">ลองอีกครั้ง</button></div>'
  element<HTMLButtonElement>('button', outlet).onclick = retry
}

export async function renderOrganization(main: HTMLElement, ui: ManagementDialog) {
  main.innerHTML = title('แผนก ตำแหน่ง และสิทธิ์', 'กำหนดเมนูที่บัญชีในแต่ละตำแหน่งเปิดดูหรือจัดการได้',
    actionButton('add', 'เพิ่มแผนก', { className: 'primary', attributes: 'data-add-department disabled' })) +
    '<section class="panel organization-panel" aria-label="แผนกและตำแหน่ง"></section>'
  const outlet = element('.organization-panel', main)
  const addDepartment = element<HTMLButtonElement>('[data-add-department]', main)
  let directory: Organization | undefined
  let selected = ''

  function departmentForm(department?: Department) {
    formDialog(ui, department ? 'แก้ไขแผนก' : 'เพิ่มแผนก', '', '<label class="full">ชื่อแผนก <input name="name" maxlength="80" required placeholder="เช่น ทีมพัฒนาเว็บไซต์" value="' +
      html(department?.name) + '"></label>', 'บันทึกแผนก', async data => {
      const saved = await ui.api<{ id: string }>('/api/manage/departments', department ? 'PATCH' : 'POST', { ...department, name: data.get('name') })
      selected = saved.id
      ui.notify('บันทึกแผนกแล้ว')
      await load()
    })
  }

  function positionForm(department: Department, position?: Position) {
    if (!directory) return
    const { departments, resources } = directory
    const current = position?.departmentId ?? department.id
    const form = formDialog(ui, position ? 'แก้ไขตำแหน่งและสิทธิ์' : 'เพิ่มตำแหน่ง', department.name,
      '<label>ชื่อที่ใช้ในแผนก <input name="name" required maxlength="80" placeholder="เช่น นักออกแบบผลิตภัณฑ์" value="' + html(position?.name) + '"></label>' +
      '<label>แผนก <select name="departmentId" required>' + departments.map(dept => '<option value="' + html(dept.id) +
        '"' + (dept.id === current ? ' selected' : '') + '>' + html(dept.name) + '</option>').join('') + '</select></label>' +
      '<div class="full position-grants"><h3>สิทธิ์ตามหน้าและการทำงาน</h3><p>สิทธิ์ที่เลือกจะมีผลกับทุกบัญชีที่ผูกกับตำแหน่งนี้</p>' +
      grantTable(resources, 'editor', position?.grants ?? []) + '</div>', 'บันทึกตำแหน่งและสิทธิ์', async data => {
        const departmentId = String(data.get('departmentId'))
        await ui.api('/api/manage/positions', position ? 'PATCH' : 'POST', {
          ...(position && { id: position.id, revision: position.revision }), name: data.get('name'), departmentId, grants: readGrants(data, resources),
        })
        selected = departmentId
        ui.notify('บันทึกตำแหน่งและสิทธิ์แล้ว')
        await load()
      })
    enforceGrantView(form)
  }

  function remove(kind: 'departments' | 'positions', row: Department) {
    const label = kind === 'departments' ? 'แผนก' : 'ตำแหน่ง'
    formDialog(ui, 'ลบ' + label, row.name, '<p class="full">ยืนยันลบ' + label + ' <strong>' + html(row.name) + '</strong>?</p>', 'ยืนยันการลบ', async () => {
      await ui.api('/api/manage/' + kind, 'DELETE', { id: row.id, revision: row.revision })
      ui.notify('ลบ' + label + 'แล้ว')
      await load()
    })
  }

  function draw() {
    if (!directory) return
    const { departments, positions } = directory
    const department = departments.find(row => row.id === selected) ?? departments[0]
    if (!department) {
      outlet.innerHTML = '<div class="message"><strong>ยังไม่มีแผนก</strong><p>เพิ่มแผนกเพื่อเริ่มสร้างตำแหน่งและกำหนดสิทธิ์</p></div>'
      return
    }
    selected = department.id
    const rows = positions.filter(row => row.departmentId === selected)
    outlet.innerHTML = '<div class="filters organization-filters"><label>แผนก <select data-department>' + departments.map(row =>
      '<option value="' + html(row.id) + '"' + (row.id === selected ? ' selected' : '') + '>' + html(row.name) + '</option>').join('') + '</select></label>' +
      actionButton('edit', 'แก้ไขแผนก', { attributes: 'data-edit-department' }) +
      actionButton('trash', 'ลบแผนก', { attributes: 'data-remove-department' }) + '</div>' +
      '<div class="panel-head"><h2>ตำแหน่งในแผนก</h2>' + actionButton('add', 'เพิ่มตำแหน่ง', { className: 'primary', attributes: 'data-add-position' }) + '</div>' +
      (rows.length ? '<div class="table-wrap"><table><thead><tr><th scope="col">ตำแหน่ง</th><th scope="col">สิทธิ์</th><th scope="col">จัดการ</th></tr></thead><tbody>' +
        rows.map((row, index) => '<tr><th scope="row">' + html(row.name) + '</th><td>' + (row.grants.length ? row.grants.length + ' เมนู' : 'ยังไม่ได้ให้สิทธิ์') +
          '</td><td><div class="row-actions">' + actionButton('edit', 'แก้ไขตำแหน่งและสิทธิ์', { attributes: 'data-edit-position="' + index + '"' }) +
          actionButton('trash', 'ลบตำแหน่ง', { iconOnly: true, attributes: 'data-remove-position="' + index + '"' }) + '</div></td></tr>').join('') +
        '</tbody></table></div>' : '<div class="message">ยังไม่มีตำแหน่งในแผนกนี้</div>')
    const select = element<HTMLSelectElement>('[data-department]', outlet)
    select.onchange = () => {
      selected = select.value
      draw()
      element('[data-department]', outlet).focus()
    }
    element<HTMLButtonElement>('[data-edit-department]', outlet).onclick = () => departmentForm(department)
    element<HTMLButtonElement>('[data-remove-department]', outlet).onclick = () => remove('departments', department)
    element<HTMLButtonElement>('[data-add-position]', outlet).onclick = () => positionForm(department)
    for (const button of outlet.querySelectorAll<HTMLButtonElement>('[data-edit-position]')) button.onclick = () => positionForm(department, rows[Number(button.dataset.editPosition)])
    for (const button of outlet.querySelectorAll<HTMLButtonElement>('[data-remove-position]')) button.onclick = () => remove('positions', rows[Number(button.dataset.removePosition)])
  }

  async function load() {
    outlet.setAttribute('aria-busy', 'true')
    if (!directory) outlet.innerHTML = '<p class="sr-only" role="status">กำลังโหลดแผนกและตำแหน่ง</p>' +
      '<div class="personnel-skeleton" aria-hidden="true"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>'
    try {
      directory = await ui.api<Organization>(organizationPath)
      if (!outlet.isConnected) return
      addDepartment.disabled = false
      draw()
    } catch (cause) {
      if (outlet.isConnected) {
        if (directory) ui.notify(messageOf(cause))
        else loadError(outlet, cause, load)
      }
    } finally { outlet.setAttribute('aria-busy', 'false') }
  }

  addDepartment.onclick = () => departmentForm()
  await load()
}

const photoMarkup = '<div class="profile-photo"><div class="profile-avatar-frame"><span class="account-avatar profile-avatar" data-profile-avatar aria-hidden="true"></span>' +
  '<canvas width="256" height="256" role="img" aria-label="ตัวอย่างรูปโปรไฟล์" hidden></canvas></div><div class="profile-photo-copy"><h3>รูปโปรไฟล์</h3>' +
  '<p id="profile-avatar-help">JPG, PNG, WebP หรือ GIF ขนาดไม่เกิน ' + fileLimitLabel + '</p>' +
  '<div class="profile-photo-actions"><input type="file" id="profile-avatar-file" class="sr-only profile-photo-input" aria-label="เลือกรูปโปรไฟล์" ' +
  'aria-describedby="profile-avatar-help" accept="image/jpeg,image/png,image/webp,image/gif">' +
  '<label class="button profile-photo-pick" for="profile-avatar-file">' + icon('upload') + '<span data-photo-action>เลือกรูป</span></label>' +
  '<button type="button" data-delete-avatar hidden>ลบรูป</button><button type="button" data-undo-avatar hidden>คืนรูปเดิม</button></div>' +
  '<p class="profile-photo-note" role="status"></p></div></div>'

export async function renderPersonalProfile(main: HTMLElement, api: Api, updateAccount: (profile: PersonalProfile) => void) {
  main.innerHTML = title('โปรไฟล์ของฉัน', 'จัดการรูปโปรไฟล์ ชื่อ ทักษะ และรหัสผ่านสำหรับบัญชีหลังบ้าน') +
    '<div class="personal-profile"><section class="panel" data-profile></section><section class="panel" data-profile-security></section></div>'
  const outlet = element('[data-profile]', main)
  const security = element('[data-profile-security]', main)
  const loading = '<p class="sr-only" role="status">กำลังโหลดโปรไฟล์</p>' +
    '<div class="profile-photo profile-photo-loading" aria-hidden="true"><span class="skeleton profile-avatar-frame"></span>' +
    '<div><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div></div>' +
    '<div class="fields profile-skeleton" aria-hidden="true">' +
    '<span class="skeleton"></span><span class="skeleton"></span><span class="skeleton full"></span><span class="skeleton full"></span></div>'

  function draw(profile: PersonalProfile) {
    const nameField = (key: 'firstName' | 'lastName', label: string, autocomplete: string) => '<label>' + label + ' <input name="' + key +
      '" value="' + html(profile[key]) + '" autocomplete="' + autocomplete + '" placeholder="' + personnelExamples[key] + '" maxlength="80" required></label>'
    const skillField = (key: 'codingSkills' | 'skills', label: string, example: string) => '<label class="full">' + label + ' <textarea name="' + key +
      '" rows="4" maxlength="' + profileSkillLimit + '" placeholder="' + example + '">' + html(profile[key]) + '</textarea></label>'
    outlet.innerHTML = '<div class="panel-head"><h2>ข้อมูลส่วนตัว</h2></div><form>' + photoMarkup + '<div class="fields">' + nameField('firstName', 'ชื่อ', 'given-name') +
      nameField('lastName', 'นามสกุล', 'family-name') + '<label>อีเมล <input type="email" readonly value="' + html(profile.email) + '"></label>' +
      '<label>แผนก / ตำแหน่ง <input readonly value="' + html(profile.department && profile.position ? profile.department + ' / ' + profile.position : 'ยังไม่ได้กำหนดตำแหน่ง') + '"></label>' +
      skillField('codingSkills', 'ความสามารถด้านการเขียนโค้ด', 'เช่น TypeScript, React, MongoDB และการออกแบบ API') +
      skillField('skills', 'ทักษะและความสามารถอื่น ๆ', 'เช่น ออกแบบ UI, นำเสนองาน และภาษาอังกฤษ') + '</div>' +
      '<div class="form-error" role="alert"></div><div class="dialog-actions"><span role="status" data-saved></span>' +
      actionButton('save', 'บันทึกโปรไฟล์', { className: 'primary', type: 'submit' }) + '</div></form>'
    security.innerHTML = '<div class="panel-head"><h2>ความปลอดภัย</h2></div><div class="profile-security-content"><p>' +
      (profile.recoveryAllowed ? 'รับลิงก์ตั้งรหัสผ่านใหม่ทางอีเมลบัญชีของคุณ' : 'ระบบยังไม่ได้เปิดส่งอีเมลกู้รหัสผ่านให้บัญชีนี้') + '</p>' +
      (profile.recoveryAllowed ? '<button type="button" data-recover>ส่งลิงก์เปลี่ยนรหัสผ่าน</button>' : '') +
      '<p class="form-error" role="alert"></p><p data-sent role="status"></p></div>'
    const form = element<HTMLFormElement>('form', outlet)
    const save = element<HTMLButtonElement>('[type=submit]', form)
    const saved = element('[data-saved]', form)
    const error = element('.form-error', form)
    const upload = element<HTMLInputElement>('#profile-avatar-file', form)
    const canvas = element<HTMLCanvasElement>('canvas', form)
    const remove = element<HTMLButtonElement>('[data-delete-avatar]', form)
    const undo = element<HTMLButtonElement>('[data-undo-avatar]', form)
    const avatarNote = element('.profile-photo-note', form)
    let avatarUrl = profile.avatarUrl
    let savedName = profile.firstName + ' ' + profile.lastName
    let avatarDraft: File | null | undefined
    let previewVersion = 0
    let revision = profile.revision

    function updatePhoto() {
      const hasPreview = avatarDraft instanceof File
      canvas.hidden = !hasPreview
      showAccountAvatar(element('[data-profile-avatar]', form), savedName, avatarDraft === null ? null : avatarUrl)
      element('[data-photo-action]', form).textContent = hasPreview || avatarUrl && avatarDraft !== null ? 'เปลี่ยนรูป' : 'เลือกรูป'
      remove.hidden = avatarDraft === null || (!hasPreview && !avatarUrl)
      undo.hidden = avatarDraft === undefined
    }

    function setPhotoDraft(next: File | null | undefined, note: string) {
      avatarDraft = next
      avatarNote.textContent = note
      avatarNote.classList.remove('error')
      updatePhoto()
    }

    function discardFile(next: null | undefined) {
      previewVersion++
      upload.value = ''
      save.disabled = false
      setPhotoDraft(next, next === null ? 'รูปเดิมจะถูกลบเมื่อบันทึกโปรไฟล์' : '')
    }

    upload.onchange = async () => {
      const file = upload.files?.[0]
      if (!file) return
      const version = ++previewVersion
      const invalid = (text: string) => {
        discardFile(undefined)
        avatarNote.textContent = text
        avatarNote.classList.add('error')
      }
      if (file.size > maxFileBytes) return invalid('รูปโปรไฟล์ขนาดเกิน ' + fileLimitLabel)
      if (!/\.(?:jpe?g|png|webp|gif)$/i.test(file.name)) return invalid('กรุณาเลือกไฟล์ JPG, PNG, WebP หรือ GIF')
      setPhotoDraft(undefined, 'กำลังเตรียมตัวอย่างรูป…')
      save.disabled = true
      let bitmap: ImageBitmap | undefined
      try {
        bitmap = await createImageBitmap(file)
        if (!form.isConnected || version !== previewVersion) return
        const context = canvas.getContext('2d')
        if (!context) return invalid('แสดงตัวอย่างรูปไม่ได้ กรุณาลองอีกครั้ง')
        const crop = Math.min(bitmap.width, bitmap.height)
        context.clearRect(0, 0, canvas.width, canvas.height)
        context.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, canvas.width, canvas.height)
        setPhotoDraft(file, 'เลือกรูปแล้ว กดบันทึกโปรไฟล์เพื่อใช้รูปนี้')
      } catch { if (form.isConnected && version === previewVersion) invalid('เปิดไฟล์รูปไม่ได้ กรุณาเลือกไฟล์อื่น') }
      finally { bitmap?.close(); if (version === previewVersion) save.disabled = false }
    }
    remove.onclick = () => discardFile(avatarUrl ? null : undefined)
    undo.onclick = () => discardFile(undefined)
    updatePhoto()

    form.onsubmit = async event => {
      event.preventDefault()
      if (save.disabled) return
      const data = Object.fromEntries(new FormData(form))
      save.disabled = true
      upload.disabled = remove.disabled = undo.disabled = true
      form.setAttribute('aria-busy', 'true')
      error.textContent = ''
      saved.textContent = 'กำลังบันทึก…'
      try {
        const avatar = avatarDraft instanceof File ? await fileBase64(avatarDraft) : avatarDraft
        const result = await api<PersonalProfile>('/api/manage/me', 'PATCH', { ...data, revision, account: profile.email, avatar })
        revision = result.revision
        avatarUrl = result.avatarUrl
        savedName = result.firstName + ' ' + result.lastName
        discardFile(undefined)
        updateAccount(result)
        saved.textContent = 'บันทึกแล้ว'
      } catch (cause) { saved.textContent = ''; error.textContent = messageOf(cause) }
      finally { save.disabled = upload.disabled = remove.disabled = undo.disabled = false; form.removeAttribute('aria-busy') }
    }
    const recover = security.querySelector<HTMLButtonElement>('[data-recover]')
    if (recover) recover.onclick = async () => {
      recover.disabled = true
      const feedback = element('.form-error', security)
      const sent = element('[data-sent]', security)
      feedback.textContent = ''
      sent.textContent = 'กำลังส่งคำขอ…'
      try {
        await api('/api/account/forgot-password', 'POST', { email: profile.email })
        sent.textContent = 'รับคำขอแล้ว กรุณาตรวจกล่องอีเมล'
      } catch (cause) { sent.textContent = ''; feedback.textContent = messageOf(cause) }
      finally { recover.disabled = false }
    }
  }

  async function load() {
    outlet.setAttribute('aria-busy', 'true')
    outlet.innerHTML = loading
    security.innerHTML = '<div class="personnel-skeleton" aria-hidden="true"><span class="skeleton"></span><span class="skeleton"></span></div>'
    try {
      const profile = await api<PersonalProfile>('/api/manage/me')
      if (outlet.isConnected) draw(profile)
    } catch (cause) { if (outlet.isConnected) { loadError(outlet, cause, load); security.replaceChildren() } }
    finally { outlet.setAttribute('aria-busy', 'false') }
  }
  await load()
}
