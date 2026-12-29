import { element, messageOf } from './dom.js'
import { accountPasswordMax, accountPasswordMin, googleNotices, googleRequestPath, type AccountRequest, type Api, type GoogleNotice, type Role, type Session } from './contracts.js'
import { MELogoAnimation } from './me-logo-animation.js'

const googleMark = '<span class="google-mark" aria-hidden="true">G</span>'
const heading = (title: string, lead: string) => '<h1>' + title + '</h1><p class="account-lead">' + lead + '</p>'
const divider = '<div class="form-divider" aria-hidden="true"><span>หรือ</span></div>'
const requestSubmitted = heading('ส่งคำขอแล้ว', 'เมื่อผู้ดูแลอนุมัติ ให้ตรวจอีเมลที่ใช้สมัครแล้วนำรหัสผ่านชั่วคราวมาเข้าสู่ระบบ') +
  '<p class="account-alt"><a class="button primary" href="#login">กลับหน้าเข้าสู่ระบบ</a></p>'
const recoverySubmitted = heading('รับคำขอแล้ว', 'หากบัญชีมีสิทธิ์กู้รหัสผ่าน ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปยังอีเมลที่ระบุ') +
  '<p class="account-alt"><a class="button primary" href="#login">กลับหน้าเข้าสู่ระบบ</a></p>'
const passwordField = (name: string, label: string, autocomplete: string, minlength = '') =>
  '<div class="account-field"><label for="account-' + name + '">' + label + '</label><div class="password-box"><input type="password" id="account-' + name +
  '" name="' + name + '" autocomplete="' + autocomplete + '" maxlength="' + accountPasswordMax + '" ' + minlength +
  ' placeholder="กรอก' + label + '" required><button type="button" class="reveal" aria-pressed="false" aria-label="แสดง' + label + '">แสดง</button></div></div>'
const emailField = (autocomplete: string) => '<label class="account-field"><span>อีเมล</span><input name="email" type="email" autocomplete="' +
  autocomplete + '" maxlength="254" placeholder="name@example.com" required></label>'
const submit = (text: string) => '<button class="primary account-submit" type="submit">' + text + '</button>'
const feedback = '<p class="account-error" role="alert"></p>'
const newPasswordFields = passwordField('password', 'รหัสผ่านใหม่', 'new-password', `minlength="${accountPasswordMin}"`) +
  `<p class="field-help">ใช้รหัสผ่านอย่างน้อย ${accountPasswordMin} ตัวอักษร</p>` + passwordField('confirm', 'ยืนยันรหัสผ่าน', 'new-password')
const roleText = { admin: 'ผู้ดูแลสูงสุด', editor: 'เจ้าหน้าที่เนื้อหา', viewer: 'ผู้ตรวจอ่าน' }
let loginIntroPlayed = false

export const roleName = (role: Role | null) => role ? roleText[role] : ''

export function showAccountLoading(main: HTMLElement) {
  main.innerHTML = '<section class="account-loading" aria-busy="true">' +
    '<svg class="account-loading-mark" viewBox="0 0 251 116" aria-hidden="true"><use href="#me-mark" width="251" height="116"/></svg>' +
    '<p role="status">กำลังตรวจสอบสถานะบัญชี</p></section>'
}

type AccountView = {
  session: Session
  mode: string
  esc: (value: unknown) => string
  api: Api
  ready: (session: Session) => Promise<void>
  logout: () => void
  authNotice?: GoogleNotice
  resetToken: string
  resetDone: boolean
  afterReset: () => Promise<void>
}

export function renderAccount(main: HTMLElement, { session, mode, esc, api, ready, logout, authNotice, resetToken, resetDone, afterReset }: AccountView) {
  const forgot = mode === 'forgot-password'
  const reset = mode === 'reset-password'
  const setup = session.onboarding && !forgot && !reset
  const request = !setup && mode === 'request'
  const sent = request && authNotice === googleNotices.requestSent
  const requestNotice = authNotice === googleNotices.requestNeeded
    ? 'บัญชี Google นี้ยังไม่มีสิทธิ์เข้าหลังบ้าน กรุณาส่งคำขอด้วยอีเมลเดียวกับบัญชี Google'
    : authNotice === googleNotices.requestFailed ? 'ส่งคำขอด้วย Google ไม่สำเร็จ ลองอีกครั้งหรือกรอกอีเมลเพื่อส่งคำขอ' : ''
  const requestForm = sent ? requestSubmitted
    : heading('ขอสิทธิ์เข้าหลังบ้าน', 'ส่งอีเมลให้ผู้ดูแลตรวจ เมื่ออนุมัติแล้วระบบจะส่งรหัสผ่านชั่วคราวทางอีเมล') +
      (requestNotice ? '<p class="google-notice" role="alert">' + requestNotice + '</p>' : '') +
      '<form class="account-form">' + emailField('email') + feedback + submit('ส่งคำขอ') + '</form>' +
      (session.googleEnabled ? divider + '<a class="google-button" href="' + googleRequestPath + '">' + googleMark + ' ขอสิทธิ์ด้วย Google</a>' : '') +
      '<p class="account-alt">มีบัญชีแล้ว <a href="#login">เข้าสู่ระบบ</a></p>'
  const form = setup
    ? heading('ตั้งค่าบัญชีครั้งแรก', 'ตั้งรหัสผ่านใหม่และกรอกชื่อ–นามสกุลเพื่อเข้าหลังบ้าน') +
      '<p class="verified-email">' + esc(session.account?.email) + '</p><form class="account-form">' +
      '<div class="name-fields"><label class="account-field">ชื่อ<input name="firstName" maxlength="80" autocomplete="given-name" placeholder="เช่น สมหญิง" required></label>' +
      '<label class="account-field">นามสกุล<input name="lastName" maxlength="80" autocomplete="family-name" placeholder="เช่น ใจดี" required></label></div>' +
      passwordField('password', 'รหัสผ่านใหม่', 'new-password', `minlength="${accountPasswordMin}"`) +
      `<p class="field-help">อย่างน้อย ${accountPasswordMin} ตัวอักษร และต้องต่างจากรหัสผ่านชั่วคราว</p>` +
      passwordField('confirm', 'ยืนยันรหัสผ่าน', 'new-password') + feedback + submit('บันทึกและเข้าหลังบ้าน') +
      '</form><p class="account-alt"><button class="inline-link" data-logout>ออกจากระบบ</button></p>'
    : request
      ? requestForm
      : heading('เข้าสู่ระบบ', 'ใช้บัญชีที่ได้รับอนุมัติเพื่อเข้าพื้นที่จัดการข้อมูล') +
        (authNotice === googleNotices.loginFailed ? '<p class="google-notice" role="alert">เข้าสู่ระบบด้วย Google ไม่สำเร็จ ตรวจอีเมลและสิทธิ์ของบัญชี แล้วลองใหม่</p>' : '') +
        '<form class="account-form">' + emailField('username') + passwordField('password', 'รหัสผ่าน', 'current-password') + feedback + submit('เข้าสู่ระบบ') + '</form>' +
        '<p class="account-alt"><a href="#forgot-password">ลืมรหัสผ่าน?</a></p>' +
        divider +
        (session.googleEnabled
          ? '<a class="google-button" href="/api/admin/auth/google">' + googleMark + ' เข้าสู่ระบบด้วย Google</a>'
          : '<button class="google-button" disabled>' + googleMark + ' เข้าสู่ระบบด้วย Google</button><p class="field-help google-help">Google ยังไม่ได้เปิดสำหรับเครื่องทดสอบนี้</p>') +
        '<p class="account-alt">ยังไม่มีสิทธิ์ <a href="#request">ส่งคำขอเข้าระบบ</a></p>'
  const recoveryForm = forgot
    ? heading('ลืมรหัสผ่าน', 'กรอกอีเมลบัญชีหลังบ้านเพื่อรับลิงก์ตั้งรหัสผ่านใหม่') +
      '<form class="account-form">' + emailField('email') + feedback + submit('ส่งลิงก์ทางอีเมล') + '</form>' +
      '<p class="account-alt"><a href="#login">กลับหน้าเข้าสู่ระบบ</a></p>'
    : resetToken
      ? heading('ตั้งรหัสผ่านใหม่', 'ตั้งรหัสผ่านสำหรับบัญชีหลังบ้านจากลิงก์ยืนยันในอีเมล') +
        '<form class="account-form">' + newPasswordFields + feedback + submit('บันทึกรหัสผ่านใหม่') + '</form>' +
        '<p class="account-alt"><a href="#forgot-password">ขอลิงก์ใหม่</a></p>'
      : heading('เปิดลิงก์จากอีเมล', 'ใช้ลิงก์ยืนยันที่ส่งไปยังอีเมลของคุณ หรือขอลิงก์อีกครั้ง') +
        '<p class="account-alt"><a class="button primary" href="#forgot-password">ขอลิงก์ใหม่</a></p>'
  const signIn = !setup && !request && !forgot && !reset
  const loginFeedback = signIn && resetDone ? '<p class="google-notice" role="status">ตั้งรหัสผ่านใหม่แล้ว กรุณาเข้าสู่ระบบอีกครั้ง</p>' : ''
  main.innerHTML = '<section class="access-layout"><div class="access-cover">' +
    '<div class="access-brand" lang="en"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 251 116"><use href="#me-mark" width="251" height="116"/></svg></span>' +
    '<span class="brand-copy"><strong>ME PROMPT TECNOLOGY</strong><small>Digital Control Center</small></span></div>' +
    '<div class="me-logo-stage"></div><div class="access-copy"><p lang="en">Digital<br>Control Center</p>' +
    '<p>พื้นที่จัดการข้อมูลของทีม</p></div><p class="access-foot"><i aria-hidden="true"></i> สภาพแวดล้อมทดสอบ</p></div>' +
    '<div class="access-body"><article class="access-form">' + loginFeedback + (forgot || reset ? recoveryForm : form) + '</article></div></section>'
  const playIntro = signIn && !loginIntroPlayed
  loginIntroPlayed ||= playIntro
  MELogoAnimation(element('.me-logo-stage', main), { playIntro })
  const outlet = element('.access-form', main)
  if (sent || reset && !resetToken) {
    element('a', outlet).focus()
    return
  }
  const inputForm = element<HTMLFormElement>('form', outlet)
  for (const toggle of outlet.querySelectorAll<HTMLButtonElement>('.reveal')) toggle.onclick = () => {
    const field = toggle.previousElementSibling
    if (!(field instanceof HTMLInputElement)) return
    const visible = field.type === 'password'
    field.type = visible ? 'text' : 'password'
    toggle.textContent = visible ? 'ซ่อน' : 'แสดง'
    toggle.setAttribute('aria-pressed', String(visible))
  }
  outlet.querySelector('[data-logout]')?.addEventListener('click', logout)
  inputForm.onsubmit = async event => {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(inputForm))
    const error = element('.account-error', inputForm)
    error.textContent = ''
    if ((setup || reset) && data.password !== data.confirm) { error.textContent = 'รหัสผ่านที่ยืนยันไม่ตรงกัน'; element('input[name=confirm]', inputForm).focus(); return }
    delete data.confirm
    const button = event.submitter ?? element<HTMLButtonElement>('button[type=submit]', inputForm)
    if (!(button instanceof HTMLButtonElement)) return
    const original = button.textContent
    button.disabled = true
    button.textContent = 'กำลังดำเนินการ'
    inputForm.setAttribute('aria-busy', 'true')
    try {
      const path = setup ? 'setup' : request ? 'request' : forgot ? 'forgot-password' : reset ? 'reset-password' : 'login'
      if (reset) data.token = resetToken
      const result = await api<Session>('/api/account/' + path, 'POST', data)
      if (request || forgot) {
        outlet.innerHTML = forgot ? recoverySubmitted : requestSubmitted
        element('a', outlet).focus()
      } else if (reset) await afterReset()
      else await ready(result)
    } catch (cause) { error.textContent = messageOf(cause) }
    finally { button.disabled = false; button.textContent = original; inputForm.removeAttribute('aria-busy') }
  }
}

type RequestView = {
  api: Api
  esc: (value: unknown) => string
  showDialog: (title: string, meta: string) => void
  dialog: HTMLDialogElement
  notify: (message: string) => void
  noticeError: (container: HTMLElement, error: unknown, retry?: () => void) => void
  skeleton: () => string
  isCurrent: () => boolean
}

export async function renderRequests(main: HTMLElement, { api, esc, showDialog, dialog, notify, noticeError, skeleton, isCurrent }: RequestView) {
  main.innerHTML = '<header class="page-head"><div><h1>คำขอเข้าหลังบ้าน</h1><p>กำหนดสิทธิ์และอนุมัติคำขอ ระบบจะส่งรหัสผ่านชั่วคราวไปยังอีเมลที่อนุญาตให้ทดสอบ</p></div></header>' +
    '<section class="panel"><div class="filters"><label>สถานะ <select id="requests-filter"><option value="pending">รออนุมัติ</option><option value="">ทั้งหมด</option></select></label>' +
    '<span class="count" role="status"></span></div><div id="requests-list"></div><div class="pager"></div></section>'
  const list = element('#requests-list', main)
  const filter = element<HTMLSelectElement>('#requests-filter', main)
  const count = element('.count', main)
  const pager = element('.pager', main)
  let page = 1
  let loaded = false
  let version = 0
  function confirm(row: AccountRequest) {
    showDialog(row.expired ? 'ส่งรหัสผ่านชั่วคราวอีกครั้ง' : 'อนุมัติคำขอ', row.email)
    const outlet = element('#dialog-body', dialog)
    outlet.innerHTML = '<form><div class="confirm account-confirm"><p>ระบบจะส่งรหัสผ่านชั่วคราวให้บัญชีนี้</p>' +
      (row.expired ? '<p>คงสิทธิ์ ' + roleName(row.role) + '</p>' : '<label>สิทธิ์เริ่มต้น <select name="role"><option value="viewer">ผู้ตรวจอ่าน</option><option value="editor">เจ้าหน้าที่เนื้อหา</option></select></label>') +
      '</div><p class="form-error" role="alert"></p><div class="dialog-actions"><button type="button" data-cancel>ยกเลิก</button><button type="submit" class="primary">' +
      (row.expired ? 'ส่งรหัสอีกครั้ง' : 'อนุมัติและส่งอีเมล') + '</button></div></form>'
    const form = element<HTMLFormElement>('form', outlet)
    const cancel = element<HTMLButtonElement>('[data-cancel]', form)
    const close = element<HTMLButtonElement>('.x', dialog)
    const feedback = element('.form-error', form)
    const isOpen = () => dialog.open && form.isConnected
    cancel.onclick = () => dialog.close()
    cancel.focus()
    form.onsubmit = async event => {
      event.preventDefault()
      const button = event.submitter ?? element<HTMLButtonElement>('button[type=submit]', form)
      if (!(button instanceof HTMLButtonElement) || button.disabled) return
      const label = button.textContent
      button.disabled = cancel.disabled = close.disabled = true
      button.textContent = 'กำลังส่งอีเมล'
      form.setAttribute('aria-busy', 'true')
      feedback.textContent = ''
      try {
        await api('/api/account/requests', 'POST', { email: row.email, role: new FormData(form).get('role') || row.role })
        if (isOpen()) dialog.close()
        notify('ส่งรหัสผ่านชั่วคราวแล้ว')
      } catch (error) {
        if (isOpen()) feedback.textContent = messageOf(error)
        else notify(messageOf(error))
      } finally {
        if (form.isConnected) close.disabled = false
        button.disabled = cancel.disabled = false
        button.textContent = label
        form.removeAttribute('aria-busy')
      }
      if (isCurrent()) await load()
    }
  }
  async function load(): Promise<void> {
    const request = ++version
    list.setAttribute('aria-busy', 'true')
    count.textContent = 'กำลังโหลดคำขอ'
    if (!loaded) list.innerHTML = skeleton()
    try {
      const result = await api<{ rows: AccountRequest[]; total: number }>('/api/account/requests?' + new URLSearchParams({ page: String(page), status: filter.value }))
      if (!isCurrent() || request !== version) return
      if (page > 1 && !result.rows.length) { page--; return load() }
      loaded = true
      count.textContent = result.total + ' รายการ'
      const statusLabel = (row: AccountRequest) => row.approvalMail === 'sending' && !row.canRetry ? 'กำลังส่งอีเมล' :
        row.approvalMail === 'failed' ? 'ส่งอีเมลไม่สำเร็จ' :
        row.expired ? 'รหัสชั่วคราวหมดอายุ' : row.status === 'pending' ? 'รออนุมัติ' : row.onboardingRequired ? 'รอตั้งค่าบัญชี' : 'เปิดใช้แล้ว'
      list.innerHTML = result.rows.length ? '<div class="request-grid">' + result.rows.map((row, index) => {
        const actionable = (row.status === 'pending' || row.expired) && row.canRetry
        const displayName = [row.firstName, row.lastName].filter(Boolean).join(' ')
        return '<article class="request-row"><div><strong>' + esc(row.email) + '</strong>' +
          '<p>' + esc(displayName || new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.requestedAt))) + '</p></div>' +
          '<span class="request-status">' + statusLabel(row) + '</span><div>' + (actionable
            ? row.mailAllowed ? '<button data-row="' + index + '">' + (row.expired ? 'ส่งรหัสอีกครั้ง' : 'ตรวจและอนุมัติ') + '</button>'
              : '<small>อีเมลนี้ยังส่งทดสอบไม่ได้</small>'
            : row.status === 'approved' ? roleName(row.role) : '') + '</div></article>'
      }).join('') + '</div>' : '<div class="message"><strong>ยังไม่มีคำขอในสถานะนี้</strong></div>'
      list.querySelectorAll<HTMLButtonElement>('[data-row]').forEach(button => { button.onclick = () => confirm(result.rows[Number(button.dataset.row)]) })
      const totalPages = Math.max(1, Math.ceil(result.total / 30))
      pager.innerHTML = totalPages > 1 ? '<button data-prev ' + (page <= 1 ? 'disabled' : '') + '>ก่อนหน้า</button><span>หน้า ' + page + ' / ' + totalPages +
        '</span><button data-next ' + (page >= totalPages ? 'disabled' : '') + '>ถัดไป</button>' : ''
      pager.querySelector('[data-prev]')?.addEventListener('click', () => { page--; load() })
      pager.querySelector('[data-next]')?.addEventListener('click', () => { page++; load() })
    } catch (error) {
      if (isCurrent() && request === version) {
        count.textContent = 'โหลดคำขอไม่สำเร็จ'
        if (loaded) notify(messageOf(error))
        else noticeError(list, error, load)
      }
    } finally { if (isCurrent() && request === version) list.setAttribute('aria-busy', 'false') }
  }
  filter.onchange = () => { page = 1; load() }
  await load()
}

