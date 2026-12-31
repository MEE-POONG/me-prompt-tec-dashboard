import { fileLimitLabel, maxAlbumUploads, maxFileBytes, type RecordData } from './contracts.js'
import { escapeLabel, fileBase64 } from './dom.js'

export function projectDescriptionEditor(value: unknown) {
  return '<div class="full project-writing"><label class="field-label" for="field-description">รายละเอียด</label>' +
    '<div class="writing-toolbar" role="group" aria-label="จัดรูปแบบรายละเอียด">' +
    '<button type="button" data-writing="heading">หัวข้อ</button><button type="button" data-writing="bold"><strong>ตัวหนา</strong></button>' +
    '<button type="button" data-writing="italic"><em>ตัวเอียง</em></button><button type="button" data-writing="list">รายการหัวข้อย่อย</button>' +
    '<button type="button" data-writing="preview" aria-pressed="false">ดูตัวอย่าง</button></div>' +
    '<textarea name="description" id="field-description" rows="7" maxlength="20000" placeholder="เล่ารายละเอียดของผลงาน">' +
    escapeLabel(String(value ?? '')) + '</textarea><div class="writing-preview" hidden></div></div>'
}

export function renderProjectWriting(value: unknown) {
  const inline = (line: string) => escapeLabel(line).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  return String(value ?? '').split(/\r?\n/).map(line => {
    if (line.startsWith('## ')) return '<h3>' + inline(line.slice(3)) + '</h3>'
    if (line.startsWith('- ')) return '<div class="writing-bullet">• ' + inline(line.slice(2)) + '</div>'
    return line ? '<p>' + inline(line) + '</p>' : '<br>'
  }).join('')
}

export function installProjectWriting(form: HTMLFormElement) {
  const editor = form.querySelector<HTMLTextAreaElement>('#field-description')
  const preview = form.querySelector<HTMLElement>('.writing-preview')
  if (!editor || !preview) return
  const show = () => { if (!preview.hidden) preview.innerHTML = renderProjectWriting(editor.value) }
  editor.addEventListener('input', show)
  for (const button of form.querySelectorAll<HTMLButtonElement>('[data-writing]')) button.onclick = () => {
    if (button.dataset.writing === 'preview') {
      preview.hidden = !preview.hidden
      button.setAttribute('aria-pressed', String(!preview.hidden))
      show()
      return
    }
    const { selectionStart: start, selectionEnd: end, value } = editor
    const selected = value.slice(start, end)
    const lineStart = value.lastIndexOf('\n', start - 1) + 1
    if (button.dataset.writing === 'heading' || button.dataset.writing === 'list') {
      const prefix = button.dataset.writing === 'heading' ? '## ' : '- '
      const lines = value.slice(lineStart, end) || (prefix === '## ' ? 'หัวข้อ' : 'รายการ')
      editor.setRangeText(lines.split('\n').map(line => prefix + line).join('\n'), lineStart, end, 'select')
    } else {
      const marker = button.dataset.writing === 'bold' ? '**' : '*'
      const text = selected || (marker === '**' ? 'ข้อความตัวหนา' : 'ข้อความตัวเอียง')
      editor.setRangeText(marker + text + marker, start, end)
      editor.setSelectionRange(start + marker.length, start + marker.length + text.length)
    }
    editor.focus()
    show()
  }
  return show
}

export function projectAlbumPicker() {
  return '<label class="album-picker"><span>เพิ่มภาพในอัลบั้ม</span><input name="albumFiles" type="file" multiple accept="image/jpeg,image/png,image/webp">' +
    '<small>เลือก JPG, PNG หรือ WebP ได้ครั้งละ ' + maxAlbumUploads + ' รูป ขนาดไม่เกิน ' + fileLimitLabel + ' ต่อรูป</small></label>' +
    '<div class="album-pending" role="status"></div>'
}

export function installAlbumPicker(form: HTMLFormElement) {
  const picker = form.querySelector<HTMLInputElement>('input[name=albumFiles]')
  const preview = form.querySelector<HTMLElement>('.album-pending')
  const refresh = () => {
    if (!picker || !preview) return
    const files = [...(picker.files ?? [])]
    const error = files.length > maxAlbumUploads ? 'เลือกได้ครั้งละไม่เกิน ' + maxAlbumUploads + ' รูป' :
      files.some(file => !file.size || file.size > maxFileBytes) ? 'รูปแต่ละไฟล์ต้องมีขนาดไม่เกิน ' + fileLimitLabel : ''
    picker.setCustomValidity(error)
    preview.textContent = error || files.map(file => file.name).join(', ')
  }
  picker?.addEventListener('change', refresh)
  return {
    refresh,
    async read(data: RecordData) {
      const files = [...(picker?.files ?? [])]
      if (files.length) {
        if (!picker?.checkValidity()) throw new Error(picker?.validationMessage)
        data.albumFiles = await Promise.all(files.map(fileBase64))
      }
      const removed = [...form.querySelectorAll<HTMLInputElement>('input[name=removeAlbumImages]:checked')].map(input => input.value)
      if (removed.length) data.removeAlbumImages = removed
    },
  }
}
