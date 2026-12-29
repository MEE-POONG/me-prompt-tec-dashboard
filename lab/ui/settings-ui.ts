import { themeNames } from './appearance.js'
import type { Api } from './contracts.js'
import { element, messageOf } from './dom.js'
import { defaultGeneral, preferenceOptions, type GeneralSettings, type Preferences } from './management-contracts.js'
import { html, renderAudit } from './users-ui.js'

type SettingsUI = {
  api: Api; admin: boolean; company: boolean; preferences: () => Preferences
  canWrite: boolean
  save: (value: Preferences) => Promise<void>; notify: (message: string) => void
  selectAppearance: (patch: Partial<Preferences>) => Promise<void>
  subscribe: (handler: () => void) => () => void
}
const workspaceThemes = [
  ['crystal', 'สว่าง สะอาด ทันสมัย'],
  ['midnight', 'น้ำเงินเข้มและแสงนีออน'],
  ['aurora', 'เขียวมรกตและม่วงลาเวนเดอร์'],
  ['sunset', 'โทนอบอุ่น ส้ม ชมพู ม่วง'],
] as const
const options: Record<string, string> = {
  full: 'Full Motion', reduced: 'Reduced Motion', off: 'Motion Off', standard: 'มาตรฐาน', compact: 'กระชับ',
  theme: 'ตามธีม', blue: 'ฟ้า', violet: 'ม่วง', rose: 'ชมพู', contrast: 'คอนทราสต์สูง', large: 'ใหญ่',
  th: 'ไทย', en: 'English', short: 'ย่อ', medium: 'ปานกลาง', long: 'เต็ม',
}
const submit = '<button class="primary" type="submit">บันทึกการตั้งค่า</button>'
const footer = '<div class="form-error" role="alert"></div><div class="panel-head">' + submit + '</div>'

function feedback(outlet: HTMLElement, problem: unknown) {
  outlet.innerHTML = '<div class="message error" role="alert">' + html(messageOf(problem)) + '</div>'
}

function renderPreferences(outlet: HTMLElement, ui: SettingsUI) {
  const current = ui.preferences()
  const dropdown = (key: keyof typeof preferenceOptions, label: string) => '<label>' + label + '<select name="' + key + '">' +
    preferenceOptions[key].map(value => '<option value="' + value + '"' + (value === current[key] ? ' selected' : '') + '>' +
      options[value] + '</option>').join('') + '</select></label>'
  const check = (key: 'logoMotion' | 'pageMotion' | 'dashboardMotion' | 'recordNotices' | 'accountNotices', label: string) =>
    '<label class="check"><input type="checkbox" name="' + key + '"' + (current[key] ? ' checked' : '') + '>' + label + '</label>'
  outlet.innerHTML = '<form><div class="panel-head"><h2>การแสดงผลและรูปแบบวันที่</h2></div><div class="fields">' +
    dropdown('accent', 'สีเน้น') + dropdown('sidebar', 'แถบเมนู') + dropdown('density', 'ความหนาแน่น') +
    dropdown('text', 'ขนาดข้อความ') + dropdown('language', 'ภาษาที่ใช้แสดงวันและเวลา') + dropdown('dateStyle', 'รูปแบบวันที่') +
    dropdown('timeStyle', 'รูปแบบเวลา') + '<label>เขตเวลา <input name="timeZone" list="management-time-zones" maxlength="80" placeholder="ตามอุปกรณ์" value="' +
    html(current.timeZone) + '"><datalist id="management-time-zones"><option value="Asia/Bangkok"><option value="UTC"><option value="Asia/Singapore">' +
    '<option value="Asia/Tokyo"><option value="Europe/London"><option value="America/New_York"></datalist></label>' +
    '<div class="settings-preview full" aria-label="ตัวอย่างหน้าตาและรูปแบบ"><div><strong>ME PROMPT TECNOLOGY</strong><p>ตัวอย่างการแสดงผล</p></div><span></span></div></div>' +
    '<div class="panel-head"><h2>การเคลื่อนไหว</h2></div><div class="fields">' +
    check('logoMotion', 'แอนิเมชันโลโก้ ME') + check('pageMotion', 'แอนิเมชันเปลี่ยนหน้า') + check('dashboardMotion', 'แอนิเมชันบนแดชบอร์ด') + '</div>' +
    '<div class="panel-head"><h2>การแจ้งเตือนในแอป</h2></div><div class="fields">' + check('recordNotices', 'ผลการจัดการข้อมูล') +
    check('accountNotices', 'ผลการจัดการบัญชี') + '<p class="full">ข้อผิดพลาดและข้อความความปลอดภัยจะแสดงตามปกติ</p></div>' + (ui.canWrite ? footer : '') + '</form>'
  const form = element<HTMLFormElement>('form', outlet)
  const preview = element('.settings-preview', form)
  const format = element('span', preview)
  const read = () => {
    const values = Object.fromEntries(new FormData(form))
    return {
      ...current, ...values,
      logoMotion: values.logoMotion === 'on', pageMotion: values.pageMotion === 'on', dashboardMotion: values.dashboardMotion === 'on',
      recordNotices: values.recordNotices === 'on', accountNotices: values.accountNotices === 'on',
    } as Preferences
  }
  function draw() {
    const values = read()
    const accents: Record<string, string> = { blue: '#428fe8', violet: '#9267eb', rose: '#df669b' }
    preview.style.setProperty('--preview-accent', accents[values.accent] ?? 'var(--nav-signal)')
    preview.dataset.sidebar = values.sidebar
    preview.dataset.density = values.density
    preview.dataset.text = values.text
    try {
      format.textContent = new Intl.DateTimeFormat(values.language === 'en' ? 'en-GB' : 'th-TH', {
        dateStyle: values.dateStyle, timeStyle: values.timeStyle, timeZone: values.timeZone || undefined,
      }).format(new Date())
    } catch { format.textContent = 'เขตเวลาไม่ถูกต้อง' }
  }
  form.oninput = draw
  draw()
  if (!ui.canWrite) {
    for (const control of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) control.disabled = true
    return
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const button = element<HTMLButtonElement>('[type=submit]', form)
    const result = element('.form-error', form)
    result.textContent = ''
    button.disabled = true
    try {
      const values = read()
      await ui.save({ ...values, theme: ui.preferences().theme, motion: ui.preferences().motion })
      ui.notify('บันทึกการตั้งค่าแล้ว')
    }
    catch (cause) { result.textContent = messageOf(cause) }
    finally { button.disabled = false }
  }
}

async function renderGeneral(outlet: HTMLElement, ui: SettingsUI) {
  outlet.innerHTML = '<div class="panel-head"><div><h2>ข้อมูลบริษัท</h2><p>ชื่อ โลโก้ คำอธิบาย และข้อมูลติดต่อ</p></div>' +
    (ui.company ? '<a class="button" href="#CompanyProfile">เปิดข้อมูลบริษัท</a>' : '') + '</div><div class="company-social"></div>'
  const social = element('.company-social', outlet)
  social.innerHTML = '<div class="message" role="status">กำลังโหลดช่องทางบริษัท</div>'
  try {
    let { values, revision } = await ui.api<{ values: GeneralSettings | null; revision: number }>('/api/manage/general')
    const defaults = values ?? defaultGeneral
    const links = defaults.social
    const globalSelect = (key: 'language' | 'dateStyle' | 'timeStyle', label: string) => '<label>' + label + '<select name="' + key + '"' +
      (ui.admin ? '' : ' disabled') + '>' + preferenceOptions[key].map(value => '<option value="' + value + '"' +
        (defaults[key] === value ? ' selected' : '') + '>' + options[value] + '</option>').join('') + '</select></label>'
    social.innerHTML = '<form><div class="panel-head"><div><h2>ช่องทางสื่อสังคม</h2><p>ช่องทางที่บันทึกไว้ในระบบหลังบ้าน</p></div>' +
      (ui.admin ? '<button type="button" data-add>เพิ่มช่องทาง</button>' : '') + '</div><div class="settings-social-rows"></div>' +
      '<div class="panel-head"><div><h2>ค่าเริ่มต้นของวันและเวลา</h2><p>ใช้กับบัญชีที่ยังไม่ได้ตั้งค่าการแสดงผลส่วนตัว</p></div></div><div class="fields">' +
      globalSelect('language', 'ภาษาเริ่มต้น') + globalSelect('dateStyle', 'รูปแบบวันที่') + globalSelect('timeStyle', 'รูปแบบเวลา') +
      '<label>เขตเวลาเริ่มต้น <input name="timeZone" maxlength="80" placeholder="Asia/Bangkok" value="' + html(defaults.timeZone) +
      '"' + (ui.admin ? '' : ' readonly') + '></label></div>' +
      (ui.admin ? footer : '') + '</form>'
    const form = element<HTMLFormElement>('form', social)
    const list = element('.settings-social-rows', form)
    function add(label = '', href = '') {
      const row = document.createElement('div')
      row.className = 'fields social-row'
      row.innerHTML = '<label>ชื่อช่องทาง <input name="label" maxlength="48" required placeholder="เช่น เว็บไซต์บริษัท" value="' + html(label) + '"' + (ui.admin ? '' : ' readonly') +
        '></label><label>URL <input name="href" type="url" maxlength="500" required placeholder="เช่น https://example.com/" value="' + html(href) + '"' + (ui.admin ? '' : ' readonly') +
        '></label>' + (ui.admin ? '<button class="danger" type="button">นำช่องทางออก</button>' : '')
      row.querySelector('button')?.addEventListener('click', () => {
        row.remove()
        if (!list.querySelector('.social-row')) list.innerHTML = '<div class="message">ยังไม่มีช่องทางที่บันทึกไว้</div>'
      })
      list.querySelector('.message')?.remove()
      list.append(row)
    }
    if (links.length) links.forEach(link => add(link.label, link.href))
    else list.innerHTML = '<div class="message">ยังไม่มีช่องทางที่บันทึกไว้</div>'
    if (!ui.admin) return
    element<HTMLButtonElement>('[data-add]', form).onclick = () => {
      if (list.querySelectorAll('.social-row').length < 8) add()
      else element('.form-error', form).textContent = 'เพิ่มช่องทางได้สูงสุด 8 รายการ'
    }
    form.onsubmit = async event => {
      event.preventDefault()
      const button = element<HTMLButtonElement>('[type=submit]', form)
      const result = element('.form-error', form)
      result.textContent = ''
      button.disabled = true
      try {
        const social = [...list.querySelectorAll('.social-row')].map(row => ({
          label: element<HTMLInputElement>('[name=label]', row).value, href: element<HTMLInputElement>('[name=href]', row).value,
        }))
        const entry = new FormData(form)
        const saved = await ui.api<{ revision: number }>('/api/manage/general', 'PATCH', {
          values: { social, language: entry.get('language'), dateStyle: entry.get('dateStyle'), timeStyle: entry.get('timeStyle'), timeZone: entry.get('timeZone') }, revision,
        })
        revision = saved.revision
        ui.notify('บันทึกช่องทางบริษัทแล้ว')
      } catch (cause) { result.textContent = messageOf(cause) }
      finally { button.disabled = false }
    }
  } catch (cause) { feedback(social, cause) }
}

async function renderSecurity(outlet: HTMLElement, ui: SettingsUI) {
  outlet.innerHTML = '<div class="message" role="status">กำลังโหลดข้อมูลความปลอดภัย</div>'
  try {
    const { lastLoginAt, sessions, policy } = await ui.api<{
      lastLoginAt?: string; sessions: { expiresAt: string }[]
      policy: { passwordMin: number; passwordMax: number; sessionHours: number; temporaryHours: number; mailConfigured: boolean; googleConfigured: boolean }
    }>('/api/manage/security')
    const date = (value?: string) => value ? new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
    outlet.innerHTML = '<div class="panel-head"><h2>ความปลอดภัยของบัญชี</h2></div><dl class="detail"><div><dt>ความยาวรหัสผ่าน</dt><dd>' +
      policy.passwordMin + '–' + policy.passwordMax + ' ตัวอักษร</dd></div><div><dt>อายุเซสชัน</dt><dd>' + policy.sessionHours +
      ' ชั่วโมง</dd></div><div><dt>รหัสผ่านชั่วคราว</dt><dd>' + policy.temporaryHours + ' ชั่วโมง</dd></div><div><dt>เข้าสู่ระบบล่าสุด</dt><dd>' +
      html(date(lastLoginAt)) + '</dd></div><div><dt>สมัครและเข้าสู่ระบบด้วย Google</dt><dd>' + (policy.googleConfigured ? 'เปิดใช้งาน' : 'ยังไม่เปิด') +
      '</dd></div><div><dt>อีเมลสำหรับการอนุมัติและกู้บัญชี</dt><dd>' + (policy.mailConfigured ? 'เปิดใช้งานกับผู้รับที่อนุญาต' : 'ยังไม่เปิด') +
      '</dd></div><div><dt>การยืนยันสองขั้นตอนของระบบหลังบ้าน</dt><dd>ยังไม่มีการตั้งค่าในระบบ</dd></div></dl>' +
      '<div class="panel-head"><h2>เซสชันที่ยังใช้งานได้</h2></div>' +
      (sessions.length ? '<div class="table-wrap"><table><thead><tr><th scope="col">วันหมดอายุ</th></tr></thead><tbody>' +
        sessions.map(session => '<tr><td>' + html(date(session.expiresAt)) + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="message">ไม่มีเซสชัน</div>') +
      '<div class="panel-head"><h2>ประวัติความปลอดภัย</h2></div><div data-history></div>'
    renderAudit(element('[data-history]', outlet), ui.api)
  } catch (cause) { feedback(outlet, cause) }
}

async function renderNotifications(outlet: HTMLElement, ui: SettingsUI) {
  outlet.innerHTML = '<div class="message" role="status">กำลังโหลดการแจ้งเตือน</div>'
  try {
    const { rows } = await ui.api<{ rows: { id: string; action: string; occurredAt: string; unread: boolean }[] }>('/api/manage/notices')
    const text: Record<string, string> = {
      approve: 'บัญชีได้รับอนุมัติ', reset: 'ส่งรหัสผ่านชั่วคราวแล้ว', passwordChanged: 'ตั้งรหัสผ่านใหม่แล้ว',
      accountUpdate: 'ข้อมูลหรือสิทธิ์ของบัญชีถูกแก้ไข', sessionRevoke: 'เพิกถอนเซสชันของบัญชี',
    }
    outlet.innerHTML = '<div class="panel-head"><div><h2>การแจ้งเตือนบัญชี</h2><p>รายการล่าสุดสูงสุด 20 รายการ</p></div>' +
      (rows.some(row => row.unread) ? '<button type="button" data-read>ทำเครื่องหมายว่าอ่านแล้วทั้งหมด</button>' : '') + '</div>' +
      (rows.length ? '<div class="table-wrap"><table><thead><tr><th scope="col">เหตุการณ์</th><th scope="col">เวลา</th><th scope="col">สถานะ</th></tr></thead><tbody>' +
        rows.map(row => '<tr><td>' + html(text[row.action] ?? row.action) + '</td><td>' + html(new Date(row.occurredAt).toLocaleString('th-TH')) + '</td><td>' +
          (row.unread ? 'ยังไม่ได้อ่าน' : 'อ่านแล้ว') + '</td></tr>').join('') + '</tbody></table></div>' :
        '<div class="message">ยังไม่มีการแจ้งเตือนบัญชี</div>')
    const button = outlet.querySelector<HTMLButtonElement>('[data-read]')
    if (button) button.onclick = async () => {
      button.disabled = true
      try {
        await ui.api('/api/manage/notices', 'POST', { seen: rows[0].occurredAt })
        if (outlet.isConnected) await renderNotifications(outlet, ui)
      } catch (cause) {
        ui.notify(messageOf(cause))
        button.disabled = false
      }
    }
  } catch (cause) { feedback(outlet, cause) }
}

function themeCard([key, description]: typeof workspaceThemes[number]) {
  return '<label class="workspace-theme-option"><input type="radio" name="workspace-theme" value="' + key + '">' +
    '<span class="workspace-theme-card"><span class="workspace-theme-mini" data-preview="' + key + '" aria-hidden="true">' +
    '<span class="mini-sidebar"></span><span class="mini-hero"></span><span class="mini-content"></span></span>' +
    '<strong lang="en">' + themeNames[key] + '</strong><small>' + description + '</small></span></label>'
}

export function renderSystemSettings(main: HTMLElement, ui: SettingsUI) {
  main.innerHTML = '<header class="page-head overview-head workspace-settings-title"><div><h1 lang="en">Workspace settings<span>.</span></h1>' +
    '<p>ปรับแต่งธีมและภาพเคลื่อนไหวให้เข้ากับสไตล์การทำงานของคุณ</p></div></header>' +
    '<section class="panel workspace-settings-panel" aria-labelledby="workspace-appearance"><div class="workspace-panel-title"><div>' +
    '<h2 id="workspace-appearance" lang="en">Appearance</h2><p>เลือกธีมสีที่เหมาะกับคุณ</p></div>' +
    '<svg class="icon" aria-hidden="true"><use href="#icon-theme"/></svg></div>' +
    '<fieldset class="workspace-themes" aria-labelledby="workspace-appearance">' + workspaceThemes.map(themeCard).join('') +
    '<label class="workspace-theme-system"><input type="radio" name="workspace-theme" value="system"> ใช้ธีมตามอุปกรณ์</label></fieldset>' +
    '<div class="workspace-motion"><div><h2 lang="en">Motion experience</h2><p>ควบคุมความเคลื่อนไหวของ ME Prism และองค์ประกอบต่าง ๆ</p></div>' +
    '<select id="workspace-motion-select" aria-label="ระดับภาพเคลื่อนไหว" lang="en">' + preferenceOptions.motion.map(motion =>
      '<option value="' + motion + '">' + options[motion] + '</option>').join('') +
    '</select></div><p class="workspace-save-status" role="status"></p></section>' +
    '<details class="panel workspace-more"><summary>การตั้งค่าเพิ่มเติม</summary><div class="management-tabs"><button type="button" data-tab="general">ทั่วไป</button>' +
    '<button type="button" data-tab="display">การแสดงผล</button><button type="button" data-tab="security">ความปลอดภัย</button>' +
    '<button type="button" data-tab="notices">การแจ้งเตือน</button></div><div data-settings></div></details>'

  const choices = element<HTMLFieldSetElement>('.workspace-themes', main)
  const motion = element<HTMLSelectElement>('#workspace-motion-select', main)
  const status = element('.workspace-save-status', main)
  let changeId = 0
  const sync = () => {
    const preferences = ui.preferences()
    for (const input of choices.querySelectorAll<HTMLInputElement>('input')) input.checked = input.value === preferences.theme
    motion.value = preferences.motion
  }
  async function select(patch: Partial<Preferences>) {
    const id = ++changeId
    status.textContent = 'กำลังบันทึก…'
    try {
      await ui.selectAppearance(patch)
      if (id === changeId) status.textContent = 'บันทึกแล้ว'
    } catch (error) { if (id === changeId) status.textContent = messageOf(error) }
  }
  choices.disabled = motion.disabled = !ui.canWrite
  choices.onchange = event => {
    const radio = event.target
    if (!(radio instanceof HTMLInputElement) || !radio.checked) return
    const theme = preferenceOptions.theme.find(value => value === radio.value)
    if (theme && theme !== ui.preferences().theme) void select({ theme })
  }
  motion.onchange = () => {
    const next = preferenceOptions.motion.find(value => value === motion.value)
    if (next) void select({ motion: next })
  }
  sync()
  const unsubscribe = ui.subscribe(sync)
  const tabs = [...main.querySelectorAll<HTMLButtonElement>('[data-tab]')]
  const outlet = element('[data-settings]', main)
  function open(tab: HTMLButtonElement) {
    tabs.forEach(item => item.setAttribute('aria-pressed', String(item === tab)))
    const part = document.createElement('div')
    outlet.replaceChildren(part)
    if (tab.dataset.tab === 'display') renderPreferences(part, ui)
    else if (tab.dataset.tab === 'security') void renderSecurity(part, ui)
    else if (tab.dataset.tab === 'notices') void renderNotifications(part, ui)
    else void renderGeneral(part, ui)
  }
  for (const tab of tabs) tab.onclick = () => open(tab)
  const more = element<HTMLDetailsElement>('.workspace-more', main)
  more.addEventListener('toggle', () => {
    if (more.open && !outlet.childElementCount) open(tabs[0])
  })
  return unsubscribe
}
