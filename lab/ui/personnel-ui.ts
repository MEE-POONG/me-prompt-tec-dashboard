import { maxFileBytes, type Api } from './contracts.js'
import { actionButton, element, escapeLabel, fileBase64, filePicker, icon, installFilePickers, messageOf } from './dom.js'
import { personnelLabels, personnelStatuses, personnelTypes, PersonnelValidationError, validatePersonnel,
  type PersonnelDetails, type PersonnelField, type PersonnelOptions, type PersonnelRecord } from './personnel-contracts.js'

type PersonnelEditor = {
  outlet: HTMLElement; api: Api; id?: string; active: () => boolean; cancel: () => void; saved: (code: string) => Promise<void>
}

const fieldTitle = (name: PersonnelField, required: boolean) => personnelLabels[name] + (required ? ' <span aria-hidden="true">*</span>' : '')
const textInput = (name: PersonnelField, details: PersonnelDetails | null, required = false, type = 'text', attributes = '') =>
  '<label><span>' + fieldTitle(name, required) + '</span><input type="' + type + '" name="' + name + '" value="' +
  escapeLabel(details?.[name] ?? '') + '"' + (required ? ' required' : '') + (attributes ? ' ' + attributes : '') + '></label>'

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
    (custom ? '' : ' hidden') + '><span>ชื่อ' + label + ' <span aria-hidden="true">*</span></span><input name="' + name + 'Custom" maxlength="120" value="' +
    escapeLabel(custom ? selected : '') + '"' + (custom ? ' required' : ' disabled') + '></label></div>'
}

const sectionTitle = (glyph: string, title: string) => '<h3>' + icon(glyph) + '<span>' + title + '</span></h3>'

function editorMarkup(person: PersonnelRecord | null, options: PersonnelOptions) {
  const details = person?.details ?? null
  return '<form class="personnel-editor"><div class="personnel-sections">' +
    '<section class="personnel-section">' + sectionTitle('personnel-user', 'ข้อมูลส่วนบุคคล') +
    '<div class="fields">' + (person?.photoUrl ? '<div class="full personnel-saved-photo"><img src="' + escapeLabel(person.photoUrl) +
      '" width="44" height="44" alt=""><span>รูปโปรไฟล์ที่บันทึกไว้</span></div>' : '') +
    filePicker({ name: 'profilePhoto', label: 'รูปโปรไฟล์', nullable: true }, person?.photoUrl ? 'รูปโปรไฟล์เดิม' : '') +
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
    selectField('type', personnelTypes, details?.type ?? '') + organizationField('department', options.departments, details?.department ?? '') +
    organizationField('position', options.positions, details?.position ?? '') + textInput('startDate', details, true, 'date') +
    selectField('status', personnelStatuses, details?.status ?? 'active') + '</div></section>' +
    '<div class="personnel-internship" data-internship><div class="personnel-internship-inner"><fieldset class="personnel-section">' +
    sectionTitle('personnel-study', 'ข้อมูลนักศึกษาฝึกงาน') + '<div class="fields">' +
    textInput('school', details, true, 'text', 'maxlength="180"') + textInput('major', details, true, 'text', 'maxlength="180"') +
    textInput('studentCode', details, true, 'text', 'maxlength="60"') + textInput('endDate', details, true, 'date') +
    '</div></fieldset></div></div></div><div class="form-error" role="alert"></div><div class="dialog-actions">' +
    actionButton('personnel-cancel', 'ยกเลิก', { attributes: 'data-personnel-cancel' }) +
    actionButton('personnel-save', 'บันทึกข้อมูล', { type: 'submit', className: 'primary' }) + '</div></form>'
}

export async function renderPersonnelEditor({ outlet, api, id, active, cancel, saved }: PersonnelEditor) {
  const base = '/api/records/Person'
  const path = base + (id ? '/' + encodeURIComponent(id) : '') + '?personnel=1'
  outlet.innerHTML = '<div class="message" role="status">กำลังเตรียมฟอร์มบุคลากร…</div>'
  let options: PersonnelOptions
  let record: PersonnelRecord | null
  try {
    [options, record] = await Promise.all([
      api<PersonnelOptions>(base + '?personnel=options'), id ? api<PersonnelRecord>(path) : Promise.resolve(null),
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
  outlet.innerHTML = editorMarkup(record, options)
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
  for (const group of form.querySelectorAll<HTMLElement>('[data-organization]')) {
    const select = element<HTMLSelectElement>('select', group)
    const custom = element('[data-organization-custom]', group)
    const input = element<HTMLInputElement>('input', custom)
    const sync = () => {
      const on = !!select.selectedOptions[0]?.hasAttribute('data-custom')
      custom.hidden = !on
      input.disabled = !on
      input.required = on
      select.required = !on
    }
    select.addEventListener('change', sync)
    sync()
  }
  installFilePickers(form)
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
      const result = await api<PersonnelRecord>(path, id ? 'PATCH' : 'POST', { details, submissionId, profilePhoto })
      if (active()) await saved(result.code)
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
