import { fileLimitLabel, maxFileBytes, type CatalogEntry, type RecordData } from './contracts.js'
import { actionButton, drawFileImage, element as $, icon } from './dom.js'
import { fieldImages } from './record-fields.js'
import catalog from './website-preview-data.json' with { type: 'json' }

// The examples ship with the dashboard so opening a preview never depends on the public site.
// Refresh the snapshot with lab/sync-website-preview.ts when its supported keys change.
const sections = new Map(Object.entries(catalog.sections).map(([id, label]) => ['typography.' + id, label]))
const fonts = new Map(Object.entries(catalog.fonts))
type Language = 'th' | 'en'
export const previewButton = () => actionButton('website', 'ดูตัวอย่าง', { attributes: 'data-website-preview aria-haspopup="dialog"' })

function draft(form: HTMLFormElement, saved?: RecordData) {
  const fields = new FormData(form)
  const file = fields.get('data')
  const selected = file instanceof File && file.name ? file : undefined
  const row: RecordData = {
    key: saved?.key ?? fields.get('key'), th: fields.get('th'), en: fields.get('en'),
    data: selected || fields.has('clear-data') ? null : saved?.data,
  }
  const typography = String(fields.get('typography') ?? '').trim()
  try { row.typography = typography ? JSON.parse(typography) : null }
  catch { return { row, selected, error: 'รูปแบบตัวอักษรไม่ใช่ JSON ที่ถูกต้อง' } }
  return { row, selected }
}

function previewType(container: HTMLElement, value: unknown, language: Language) {
  const sample = document.createElement('div')
  sample.className = 'website-type'
  for (const role of ['heading', 'body'] as const) {
    const choice = value && typeof value === 'object' ? (value as RecordData)[role] : null
    if (!choice || typeof choice !== 'object' || !('font' in choice) || !('preset' in choice)) return false
    const preset = catalog[role].find(style => style.id === choice.preset)
    if (choice.font !== null && typeof choice.font !== 'string') return false
    const font = fonts.get(choice.font ?? preset?.font ?? 'noto-sans-thai')
    if (!font || (choice.preset !== null && !preset)) return false
    const heading = role === 'heading'
    const label = document.createElement('small')
    label.textContent = (heading ? 'หัวข้อ' : 'เนื้อหา') + ' · ' + (preset?.label ?? 'ค่าเริ่มต้น') + ' · ' + font
    const text = document.createElement(heading ? 'strong' : 'span')
    text.textContent = heading ? (language === 'th' ? 'รู้จักเรา' : 'About us') :
      (language === 'th' ? 'ออกแบบเทคโนโลยีให้คนทำงานร่วมกันได้ง่ายขึ้น' : 'Designing technology that helps people work together.')
    text.style.fontFamily = '"' + font + '", "Noto Sans Thai", sans-serif'
    if (preset) {
      text.style.fontWeight = String(preset.weight)
      text.style.lineHeight = String(preset.leading)
      text.style.letterSpacing = preset.tracking + 'em'
    }
    sample.append(label, text)
  }
  container.append(sample)
  return true
}

function previewFile(container: HTMLElement, file: File) {
  const frame = document.createElement('div')
  frame.className = 'website-image'
  frame.innerHTML = '<span class="skeleton" aria-hidden="true"></span>'
  frame.setAttribute('role', 'status')
  frame.setAttribute('aria-label', 'กำลังโหลดรูปตัวอย่าง')
  container.append(frame)
  const canvas = document.createElement('canvas')
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', file.name)
  const fail = (message: string) => {
    frame.removeAttribute('aria-label')
    frame.textContent = message
  }
  if (file.size > maxFileBytes) return fail('ขนาดไฟล์เกิน ' + fileLimitLabel)
  void drawFileImage(file, canvas, 1280, () => frame.isConnected).then(() => {
    if (frame.isConnected) frame.replaceWith(canvas)
  }).catch(() => fail('แสดงตัวอย่างไฟล์นี้ไม่ได้'))
}

export function showWebsitePreview(outlet: HTMLElement, model: CatalogEntry, rows: RecordData[], {
  form, browse = false,
}: { form?: HTMLFormElement; browse?: boolean } = {}) {
  const editing = form && draft(form, rows[0])
  const modal = document.createElement('dialog')
  modal.className = 'website-preview'
  modal.setAttribute('aria-labelledby', 'website-preview-title')
  modal.innerHTML = '<header><div><p data-source></p><h2 id="website-preview-title">ตัวอย่างเนื้อหาเว็บไซต์</h2></div>' +
    '<button type="button" class="x" aria-label="ปิดตัวอย่าง">' + icon('close') + '</button></header>' +
    '<div class="website-body"><div class="website-controls">' +
    (browse ? '<select aria-label="เลือกเนื้อหาที่จะดู"></select>' : '') +
    '<div role="group" aria-label="ภาษาตัวอย่าง"><button type="button" data-language="th">ไทย</button>' +
    '<button type="button" lang="en" data-language="en">English</button></div></div>' +
    '<div aria-live="polite"><p class="website-position"></p><div class="website-stage"></div><p class="website-note"></p></div></div>' +
    (form ? '<div class="dialog-actions">' + actionButton('previous', 'กลับไปแก้ไข', { attributes: 'data-back' }) + '</div>' : '')
  const select = modal.querySelector('select')
  if (select) {
    const addGroup = (label: string, options: string[]) => {
      const group = document.createElement('optgroup')
      group.label = label
      for (const text of options) group.append(new Option(text))
      select.append(group)
    }
    if (rows.length) addGroup('รายการที่บันทึกไว้ในหน้านี้', rows.map(row => String(row.key)))
    addGroup('ตัวอย่างข้อความเริ่มต้น', catalog.text.map(item => item.label + ' · ' + item.key))
    select.onchange = render
  }
  let language: Language = 'th'
  const languages = modal.querySelectorAll<HTMLButtonElement>('[data-language]')
  for (const button of languages) button.onclick = () => {
    language = button.dataset.language === 'en' ? 'en' : 'th'
    render()
  }
  $('.x', modal).onclick = () => modal.close()
  modal.querySelector('[data-back]')?.addEventListener('click', () => modal.close())
  modal.addEventListener('close', () => modal.remove(), { once: true })
  outlet.append(modal)
  render()
  modal.showModal()

  function render() {
    const index = select?.selectedIndex ?? 0
    const example = browse && index >= rows.length
    const row: RecordData = editing?.row ?? rows[index] ?? catalog.text[index - rows.length]
    const key = String(row.key ?? '')
    const text = catalog.text.find(item => item.key === key)
    const media = catalog.media.find(item => item.key === key)
    const section = sections.get(key)
    const stage = $('.website-stage', modal)
    const notes: string[] = []
    $('[data-source]', modal).textContent = form ? 'ฉบับร่าง · ยังไม่ได้บันทึก' : example ? 'ตัวอย่างจากค่าเริ่มต้นของเว็บ' : 'รายการที่บันทึกไว้'
    const position = text ? text.category + ' · ' + text.label : media?.label ?? section
    $('.website-position', modal).textContent = [position, key || 'ยังไม่ได้ระบุคีย์'].filter(Boolean).join('  /  ')
    if (!position) notes.push('เว็บไซต์ใช้เฉพาะคีย์ที่รองรับ โปรดตรวจสอบคีย์ก่อนบันทึก')
    else if ((!text && (row.th || row.en)) || (!media && (editing?.selected || row.data)) || (!section && row.typography != null)) {
      notes.push('คีย์นี้ใช้กับ' + (text ? 'ข้อความเท่านั้น' : media ? 'รูปภาพเท่านั้น' : 'รูปแบบตัวอักษรเท่านั้น'))
    }
    $('[role=group]', modal).hidden = !!media && !row.th && !row.en && !row.typography
    for (const button of languages) button.setAttribute('aria-pressed', String(button.dataset.language === language))
    stage.replaceChildren()
    stage.lang = language
    const copy = String(row[language] || text?.[language] || '')
    if (copy) {
      if (!row[language]) notes.push('ยังไม่ได้กรอกภาษานี้ จึงแสดงข้อความเริ่มต้น')
      if (key === 'story.start' || key === 'story.skip') {
        stage.innerHTML = '<strong class="website-intro" lang="en">ME <span>Connected</span></strong>'
      }
      const button = text?.label.startsWith('ปุ่ม')
      const kind = button ? 'button' : text?.label.startsWith('เมนู') ? 'menu' : text?.long ? 'copy' : 'title'
      const item = document.createElement('span')
      item.className = 'website-' + kind
      item.textContent = copy
      if (button) item.insertAdjacentHTML('beforeend', icon('arrow'))
      stage.append(item)
    }
    const image = fieldImages(model, 'data', row, media?.label ?? 'ภาพประกอบ', 'website-image')
    if (editing?.selected) previewFile(stage, editing.selected)
    else if (image) stage.insertAdjacentHTML('beforeend', image)
    else if (row.data) notes.push('แสดงตัวอย่างไฟล์นี้ไม่ได้')
    if (editing?.error) notes.push(editing.error)
    else if (row.typography != null) {
      notes.push(previewType(stage, row.typography, language) ? 'ตัวอย่างใช้ฟอนต์ที่มีในเครื่อง' : 'ตรวจรูปแบบตัวอักษรของหัวข้อและเนื้อหาอีกครั้ง')
    }
    if (!stage.childElementCount) stage.textContent = media ? 'ยังไม่มีรูปภาพให้ดู' : 'ยังไม่มีเนื้อหาสำหรับภาษานี้'
    $('.website-note', modal).textContent = notes.join(' · ') || 'แสดงเฉพาะส่วนนี้ หน้าเว็บจริงอาจจัดวางต่างกัน'
  }
}
