import { fileLimitLabel, maxFileBytes, type CatalogField } from './contracts.js'

export function element<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error('ไม่พบองค์ประกอบ ' + selector)
  return found
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ'
}

export async function fileBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

export function showAccountAvatar(outlet: HTMLElement, name: string, url?: string | null) {
  outlet.textContent = Array.from(name.trim())[0]?.toUpperCase() ?? 'M'
  if (!url) return
  const image = document.createElement('img')
  image.alt = ''
  image.decoding = 'async'
  image.addEventListener('error', () => image.remove(), { once: true })
  image.src = url
  outlet.append(image)
}

// The UI build adds the generated SVG icons to the application bundle.
declare const reactIcons: Record<string, string>
export const icon = (name: string) => reactIcons[name] || reactIcons.settings

export const escapeLabel = (label: string) => label.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function actionButton(name: string, label: string, {
  type = 'button', className = '', attributes = '', iconOnly = false,
} = {}) {
  const text = escapeLabel(label)
  return '<button type="' + type + '" class="action-button ' + className + (iconOnly ? ' icon-only' : '') +
    '" aria-label="' + text + '" data-action-tooltip="' + text + '"' + (attributes ? ' ' + attributes : '') + '>' +
    icon(name) + (iconOnly ? '' : '<span>' + text + '</span>') + '</button>'
}

const fileHelp = 'ขนาดไม่เกิน ' + fileLimitLabel + ' ต่อไฟล์'
const fileNumber = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1 })

export function filePicker(field: Pick<CatalogField, 'name' | 'label' | 'nullable'>, savedFile: string) {
  const key = escapeLabel(field.name)
  const id = 'field-' + key
  const publicLogo = field.name === 'logoData'
  const portrait = field.name === 'profilePhoto'
  const visibility = publicLogo ? 'โลโก้ที่บันทึกจะแสดงบนเว็บไซต์สาธารณะ' :
    portrait ? 'รูปที่อัปโหลดผ่าน ME Resource เปิดได้สำหรับผู้ที่มีลิงก์' : ''
  const saved = savedFile ? '<small>ไฟล์ที่บันทึกไว้ · ' + escapeLabel(savedFile) + '</small>' : ''
  const clear = savedFile && field.nullable
    ? '<label class="check"><input name="clear-' + key + '" type="checkbox"> ล้างไฟล์เดิม</label>' : ''
  return '<div class="file-field full"><label class="field-label" for="' + id + '" id="' + id + '-label">' + escapeLabel(field.label) + '</label>' +
    '<div class="file-picker" data-file-picker><input class="file-picker-input" type="file" name="' + key + '" id="' + id +
    '"' + (portrait ? ' accept="image/jpeg,image/png,image/webp"' : '') + ' aria-labelledby="' + id + '-label" aria-describedby="' + id + '-help' + (visibility ? ' ' + id + '-visibility' : '') + '">' +
    '<label class="file-picker-target" for="' + id + '"><span class="file-picker-visual" aria-hidden="true">' +
    '<span data-upload-icon>' + icon(portrait ? 'personnel-upload' : 'upload') + '</span><span data-file-icon hidden>' + icon(portrait ? 'personnel-image' : 'file') + '</span><canvas hidden></canvas></span>' +
    '<span class="file-picker-copy" role="status" aria-atomic="true"><strong data-file-name>ลากไฟล์มาวางที่นี่</strong>' +
    '<small id="' + id + '-help" data-file-meta>' + fileHelp + '</small></span><span class="file-picker-action" data-file-action>เลือกไฟล์</span></label>' +
    actionButton(portrait ? 'personnel-cancel' : 'close', 'นำไฟล์ที่เลือกออก', { className: 'file-picker-remove', iconOnly: true, attributes: 'data-remove-file hidden' }) +
    '</div>' + (visibility ? '<small id="' + id + '-visibility">' + visibility + '</small>' : '') + saved + clear + '</div>'
}

function fileSizeLabel(bytes: number) {
  if (bytes < 1024) return fileNumber.format(bytes) + ' ไบต์'
  if (bytes < 1024 * 1024) return fileNumber.format(bytes / 1024) + ' KB'
  return fileNumber.format(bytes / (1024 * 1024)) + ' MB'
}

export async function drawFileImage(file: File, canvas: HTMLCanvasElement, maxSide: number, active: () => boolean) {
  // The app only permits HTTP(S) image sources. Decode drafts without a URL or upload.
  const bitmap = await createImageBitmap(file)
  try {
    if (!active()) return
    const context = canvas.getContext('2d')
    if (!context) throw new Error('แสดงตัวอย่างรูปนี้ไม่ได้')
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } finally { bitmap.close() }
}

export function installFilePickers(form: HTMLFormElement) {
  for (const picker of form.querySelectorAll<HTMLElement>('[data-file-picker]')) {
    const input = element<HTMLInputElement>('input[type=file]', picker)
    const name = element('[data-file-name]', picker)
    const meta = element('[data-file-meta]', picker)
    const action = element('[data-file-action]', picker)
    const uploadIcon = element('[data-upload-icon]', picker)
    const fileIcon = element('[data-file-icon]', picker)
    const canvas = element<HTMLCanvasElement>('canvas', picker)
    const remove = element<HTMLButtonElement>('[data-remove-file]', picker)

    async function preview(file: File) {
      const active = () => picker.isConnected && input.files?.[0] === file
      try {
        await drawFileImage(file, canvas, 320, active)
        if (!active()) return
        fileIcon.hidden = true
        canvas.hidden = false
        picker.setAttribute('data-image-preview', '')
      } catch {
        if (active()) meta.textContent += ' · แสดงตัวอย่างรูปนี้ไม่ได้'
      }
    }

    function update() {
      const file = input.files?.[0]
      const error = file && file.size > maxFileBytes ? 'ขนาดไฟล์เกิน ' + fileLimitLabel : ''
      const extension = file?.name.match(/\.([a-z0-9]{1,10})$/i)?.[1].toUpperCase()
      picker.toggleAttribute('data-selected', !!file)
      picker.toggleAttribute('data-invalid', !!error)
      picker.removeAttribute('data-image-preview')
      canvas.hidden = true
      canvas.width = canvas.height = 1
      input.setCustomValidity(error)
      input.setAttribute('aria-invalid', String(!!error))
      name.textContent = file?.name ?? 'ลากไฟล์มาวางที่นี่'
      name.title = file?.name ?? ''
      meta.textContent = file ? [extension, fileSizeLabel(file.size), error].filter(Boolean).join(' · ') : fileHelp
      action.textContent = file ? 'เปลี่ยนไฟล์' : 'เลือกไฟล์'
      uploadIcon.hidden = !!file
      fileIcon.hidden = !file
      remove.hidden = !file
      if (!error && file?.type.startsWith('image/')) void preview(file)
    }

    input.addEventListener('change', update)
    remove.onclick = () => { input.value = ''; update(); input.focus() }
    picker.ondragover = event => {
      const transfer = event.dataTransfer
      if (!transfer?.types.includes('Files')) return
      event.preventDefault()
      transfer.dropEffect = input.disabled ? 'none' : 'copy'
      picker.classList.toggle('is-dragging', !input.disabled)
    }
    picker.ondragleave = event => {
      if (!(event.relatedTarget instanceof Node && picker.contains(event.relatedTarget))) picker.classList.remove('is-dragging')
    }
    picker.ondrop = event => {
      picker.classList.remove('is-dragging')
      const files = event.dataTransfer?.files
      if (!files?.length) return
      event.preventDefault()
      if (input.disabled) return
      if (files.length > 1) { meta.textContent = 'เลือกได้ครั้งละ 1 ไฟล์'; return }
      input.files = files
      update()
    }
  }
}

export function installActionTooltips() {
  const tooltip = document.createElement('span')
  tooltip.className = 'action-tooltip'
  tooltip.setAttribute('aria-hidden', 'true')
  let active: HTMLElement | undefined
  const control = (node: EventTarget | null) => node instanceof Element
    ? node.closest<HTMLElement>('[data-action-tooltip]') : null
  const hide = () => { tooltip.remove(); active = undefined }
  const show = (button: HTMLElement | null) => {
    const label = button?.dataset.actionTooltip
    if (!button || !label || button.matches(':disabled') || button === active) return
    active = button
    tooltip.textContent = label
    const modal = button.closest<HTMLDialogElement>('dialog[open]')
    const layer = modal ?? document.body
    layer.append(tooltip)
    const frame = modal?.getBoundingClientRect()
    const originX = modal && frame ? frame.left + modal.clientLeft : 0
    const originY = modal && frame ? frame.top + modal.clientTop : 0
    const width = modal?.clientWidth ?? window.innerWidth
    const height = modal?.clientHeight ?? window.innerHeight
    const bounds = button.getBoundingClientRect()
    const left = bounds.left - originX + (bounds.width - tooltip.offsetWidth) / 2
    const above = bounds.top - originY - tooltip.offsetHeight - 7
    const top = above >= 6 ? above : bounds.bottom - originY + 7
    tooltip.style.left = Math.max(6, Math.min(left, width - tooltip.offsetWidth - 6)) + 'px'
    tooltip.style.top = Math.max(6, Math.min(top, height - tooltip.offsetHeight - 6)) + 'px'
  }
  document.addEventListener('pointerover', event => { if (event.pointerType !== 'touch') show(control(event.target)) })
  document.addEventListener('pointerout', event => {
    if (active && control(event.target) === active && control(event.relatedTarget) !== active) hide()
  })
  document.addEventListener('focusin', event => {
    const button = control(event.target)
    if (button?.matches(':focus-visible')) show(button)
  })
  document.addEventListener('focusout', event => { if (control(event.target) === active) hide() })
  document.addEventListener('click', hide, true)
  document.addEventListener('scroll', hide, true)
  document.addEventListener('close', event => {
    if (event.target instanceof HTMLDialogElement && event.target.contains(tooltip)) hide()
  }, true)
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide() })
  window.addEventListener('resize', hide)
}
