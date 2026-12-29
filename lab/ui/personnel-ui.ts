import { actionButton, element, fileBase64, icon, messageOf, reportFormError, showAccountAvatar, type Notify } from './dom.js'
import { fileLimitLabel, maxFileBytes, type Api } from './contracts.js'
import { profileSkillLimit, type Department, type Organization, type PersonalProfile, type Position } from './management-contracts.js'
import { enforceGrantView, formDialog, grantTable, html, readGrants, type ManagementDialog } from './users-ui.js'

const organizationPath = '/api/manage/organization'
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
    formDialog(ui, department ? 'แก้ไขแผนก' : 'เพิ่มแผนก', '', '<label class="full">ชื่อแผนก <input name="name" maxlength="80" required value="' +
      html(department?.name) + '"></label>', 'บันทึกแผนก', async data => {
      const saved = await ui.api<{ id: string }>('/api/manage/departments', department ? 'PATCH' : 'POST', { ...department, name: data.get('name') })
      selected = saved.id
      ui.notify(department ? 'บันทึกแผนกแล้ว' : 'เพิ่มแผนกแล้ว', 'success')
      await load()
    })
  }

  function positionForm(department: Department, position?: Position) {
    if (!directory) return
    const { departments, resources } = directory
    const current = position?.departmentId ?? department.id
    const form = formDialog(ui, position ? 'แก้ไขตำแหน่งและสิทธิ์' : 'เพิ่มตำแหน่ง', department.name,
      '<label>ชื่อที่ใช้ในแผนก <input name="name" required maxlength="80" value="' + html(position?.name) + '"></label>' +
      '<label>แผนก <select name="departmentId" required>' + departments.map(dept => '<option value="' + html(dept.id) +
        '"' + (dept.id === current ? ' selected' : '') + '>' + html(dept.name) + '</option>').join('') + '</select></label>' +
      '<div class="full position-grants"><h3>สิทธิ์ตามหน้าและการทำงาน</h3><p>สิทธิ์ที่เลือกจะมีผลกับทุกบัญชีที่ผูกกับตำแหน่งนี้</p>' +
      grantTable(resources, 'editor', position?.grants ?? []) + '</div>', 'บันทึกตำแหน่งและสิทธิ์', async data => {
        const departmentId = String(data.get('departmentId'))
        await ui.api('/api/manage/positions', position ? 'PATCH' : 'POST', {
          ...(position && { id: position.id, revision: position.revision }), name: data.get('name'), departmentId, grants: readGrants(data, resources),
        })
        selected = departmentId
        ui.notify(position ? 'บันทึกตำแหน่งและสิทธิ์แล้ว' : 'เพิ่มตำแหน่งแล้ว', 'success')
        await load()
      })
    enforceGrantView(form)
  }

  function remove(kind: 'departments' | 'positions', row: Department) {
    const label = kind === 'departments' ? 'แผนก' : 'ตำแหน่ง'
    formDialog(ui, 'ลบ' + label, row.name, '<p class="full">ยืนยันลบ' + label + ' <strong>' + html(row.name) + '</strong>?</p>', 'ยืนยันการลบ', async () => {
      await ui.api('/api/manage/' + kind, 'DELETE', { id: row.id, revision: row.revision })
      ui.notify('ลบ' + label + 'แล้ว', 'success')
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
        if (directory) ui.notify(messageOf(cause), 'error')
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

export async function renderPersonalProfile(main: HTMLElement, api: Api, updateAccount: (profile: PersonalProfile) => void, notify: Notify) {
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
      '" value="' + html(profile[key]) + '" autocomplete="' + autocomplete + '" maxlength="80" required></label>'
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
        const previousAvatar = avatarUrl
        revision = result.revision
        avatarUrl = result.avatarUrl
        savedName = result.firstName + ' ' + result.lastName
        discardFile(undefined)
        updateAccount(result)
        saved.textContent = 'บันทึกแล้ว'
        let message = 'บันทึกโปรไฟล์แล้ว'
        if (avatar === null) message = 'ลบรูปโปรไฟล์แล้ว'
        else if (avatar !== undefined) message = previousAvatar ? 'เปลี่ยนรูปโปรไฟล์แล้ว' : 'เพิ่มรูปโปรไฟล์แล้ว'
        notify(message, 'success', saved)
      } catch (cause) {
        saved.textContent = ''
        reportFormError(cause, notify, error)
      }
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
