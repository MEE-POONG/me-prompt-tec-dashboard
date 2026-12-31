import { managedProjectImageId, managedProjectImagePrefix, referencedProjectImages, type CatalogEntry, type CatalogField, type RecordData } from './contracts.js'
import { escapeLabel, icon } from './dom.js'

const examples: Record<string, string> = {
  slug: 'เช่น me-workspace ใช้อักษรอังกฤษตัวเล็ก ตัวเลข และขีดกลาง',
  recordCode: 'เช่น INTERN-2027-01 หรือเว้นว่างให้ระบบสร้าง',
  key: 'เช่น home.hero.title',
  displayName: 'เช่น สมหญิง ใจดี',
  title: 'เช่น ระบบจัดการงานของทีม',
  role: 'เช่น ออกแบบประสบการณ์ผู้ใช้',
  roleEn: 'เช่น UX Designer',
  label: 'เช่น ส่งต่องาน',
  labelEn: 'เช่น Handoff',
  biography: 'เล่าประสบการณ์ ความถนัด หรือหน้าที่ของบุคลากร',
  summary: 'สรุปเนื้อหาสำคัญใน 1–2 ประโยค',
  th: 'กรอกข้อความที่จะแสดงบนหน้าเว็บภาษาไทย',
  en: 'กรอกข้อความที่จะแสดงบนหน้าเว็บภาษาอังกฤษ',
  english: '{"name":"English name"}',
  contentBlocks: '[{"type":"image","url":"https://example.com/image.jpg","alt":"ภาพตัวอย่าง"}]',
  coverAlt: 'เช่น ภาพหน้าจอแสดงผลของระบบ',
  logoAlt: 'เช่น ตราสัญลักษณ์รุ่นฝึกงาน',
  photoAlt: 'เช่น ภาพถ่ายบุคลากร',
  imageAlt: 'อธิบายสิ่งที่แสดงในภาพ',
  contactPhone: 'เช่น 02-123-4567',
  contactAddress: 'บ้านเลขที่ ถนน เขตหรืออำเภอ จังหวัด และรหัสไปรษณีย์',
  filename: 'เช่น team-photo.jpg',
  mime: 'เช่น image/jpeg',
  applicantName: 'กรอกชื่อและนามสกุลผู้สมัคร',
  school: 'เช่น มหาวิทยาลัยเชียงใหม่',
  privacyNoticeVersion: 'เช่น 2027-01',
  repo: 'เช่น organization/repository',
  reviewSha: 'กรอกรหัส commit ที่นำมาตรวจ',
  version: 'เช่น v1.2.0',
  prompt: 'กรอกคำสั่งหรือคำถามที่ใช้กับ AI',
  result: 'กรอกข้อความผลลัพธ์ที่ได้จาก AI',
}

const imageFields: Record<string, string> = { photoUrl: 'photoAlt', coverUrl: 'coverAlt', logoUrl: 'logoAlt' }
const imageExtension = /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i

export function fieldPlaceholder(model: CatalogEntry, field: CatalogField) {
  if (model.name === 'WebsiteContent' && field.name === 'key') return 'เช่น story.start สำหรับปุ่มเริ่มสำรวจ'
  if (field.relation) return 'เลือก' + field.label
  if (field.email) return 'เช่น name@example.com'
  if (field.url) return 'เช่น https://example.com/' + (imageFields[field.name] ? 'image.jpg' : 'page')
  if (field.name === 'title' && model.name === 'Person') return 'เช่น นักพัฒนาซอฟต์แวร์'
  return examples[field.name] ?? (field.type === 'Int' ? 'กรอก' + field.label + 'เป็นตัวเลข เช่น 1' :
    field.type === 'Json' ? 'กรอกข้อมูล ' + field.label + ' เป็น JSON เช่น {}' : 'กรอก' + field.label)
}

export function imageUrl(value: unknown) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (!/^(?:https?:\/\/|\/(?![\\/]))/i.test(text)) return ''
  try {
    const parsed = new URL(text, location.origin)
    if (parsed.username || parsed.password) return ''
    const imageId = managedProjectImageId(text)
    return imageId ? new URL('/api/records/ProjectImage/' + imageId + '/files/data', location.origin).href : parsed.href
  } catch { return '' }
}

export function recordImage(src: string, alt: string, className = '') {
  return '<span class="record-image ' + className + '" data-record-image' + (src ? ' data-image-state="loading"' : ' hidden') + '>' +
    '<span class="skeleton" aria-hidden="true"></span><img' + (src ? ' src="' + escapeLabel(src) + '"' : '') + ' alt="' + escapeLabel(alt) +
    '" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="record-image-error" role="img" aria-label="โหลดรูปไม่สำเร็จ">' +
    icon('personnel-image') + '<span>โหลดรูปไม่ได้</span></span></span>'
}

export function personProfile(name: string, subtitle: string, row: RecordData) {
  const primary = imageUrl(row.profileAvatarUrl)
  const secondary = imageUrl(row.photoUrl)
  const src = primary || secondary
  const image = src ? '<img src="' + escapeLabel(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"' +
    (primary && secondary && primary !== secondary ? ' data-fallback="' + escapeLabel(secondary) + '"' : '') + '>' : ''
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '–'
  return '<span class="person-profile"><span class="person-avatar" aria-hidden="true" data-initial="' + escapeLabel(initial) + '">' + image + '</span>' +
    '<span class="person-copy"><strong>' + escapeLabel(name) + '</strong>' + (subtitle ? '<small>' + escapeLabel(subtitle) + '</small>' : '') + '</span></span>'
}

export function installRecordImages() {
  function update(event: Event) {
    const image = event.target
    if (!(image instanceof HTMLImageElement)) return
    const parent = image.parentElement
    if (parent?.classList.contains('person-avatar')) {
      if (event.type === 'error' && image.dataset.fallback) {
        image.src = image.dataset.fallback
        delete image.dataset.fallback
        return
      }
      image.toggleAttribute('data-loaded', event.type === 'load')
    }
    if (parent?.matches('[data-record-image]') && image.hasAttribute('src')) {
      parent.dataset.imageState = event.type === 'load' ? 'loaded' : 'error'
    }
  }
  document.addEventListener('load', update, true)
  document.addEventListener('error', update, true)
}

export const isImageInput = (name: string) => Object.hasOwn(imageFields, name) || name === 'resultUrl'

export function recordImageUrl(model: CatalogEntry, field: string, value: unknown, row?: RecordData) {
  if (field === 'resultUrl' && (typeof value !== 'string' || !imageExtension.test(value))) return ''
  if (field === 'logoUrl' && model.name === 'CompanyProfile' && row?.logoData && typeof value === 'string' && value.startsWith('/api/public/company/logo/')) {
    return '/api/records/CompanyProfile/' + encodeURIComponent(String(row.id)) + '/files/logoData'
  }
  return imageUrl(value)
}

export function projectAttachments(row: RecordData) {
  if (!Array.isArray(row.projectImageIds)) return []
  const usedImages = referencedProjectImages(row)
  return row.projectImageIds.map((value: unknown) => {
    const id = String(value)
    const src = '/api/records/ProjectImage/' + encodeURIComponent(id) + '/files/data'
    return { id, src, url: managedProjectImagePrefix + id, used: usedImages.has(id) }
  })
}

export function projectImages(row: RecordData, size = '') {
  const extra = projectAttachments(row).filter(image => !image.used)
  const blocks = Array.isArray(row.contentBlocks) ? row.contentBlocks : []
  const sources = new Set([...blocks.filter(block => block?.type === 'image').map(block => imageUrl(block.url)), ...extra.map(image => image.src)].filter(Boolean))
  const cover = imageUrl(row.coverUrl)
  return [...sources].filter(src => src !== cover).map(src => recordImage(src, String(row.title ?? ''), size)).join('')
}

export function fieldImages(model: CatalogEntry, field: string, row: RecordData, label: string, size = '') {
  const value = row[field]
  if (isImageInput(field)) {
    const src = recordImageUrl(model, field, value, row)
    const alt = String(row[model.title] || label)
    return src ? recordImage(src, alt, size) : ''
  }
  if (field === 'contentBlocks' && Array.isArray(value)) {
    return value.map((block: unknown) => {
      if (!block || typeof block !== 'object' || !('type' in block) || block.type !== 'image' || !('url' in block)) return ''
      const src = imageUrl(block.url)
      return src ? recordImage(src, String(row[model.title] || label), size) : ''
    }).join('')
  }
  if (value && typeof value === 'object' && 'imagePreview' in value && value.imagePreview === true) {
    const id = row[model.identifier] ?? row.id
    const path = '/api/records/' + model.name + '/' + encodeURIComponent(String(id)) + '/files/' + field
    return recordImage(path, String(row[model.title] || label), size)
  }
  return ''
}

export function installImageInputs(form: HTMLFormElement, model: CatalogEntry, row: RecordData | null) {
  for (const input of form.querySelectorAll<HTMLInputElement>('input[data-image-input]')) {
    const preview = input.parentElement?.querySelector<HTMLElement>('[data-record-image]')
    const image = preview?.querySelector('img')
    if (!preview || !image) continue
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      const src = recordImageUrl(model, input.name, input.value, row ?? undefined)
      if (!src) {
        preview.hidden = true
        image.removeAttribute('src')
      } else if (image.getAttribute('src') !== src) {
        preview.hidden = false
        preview.dataset.imageState = 'loading'
        image.src = src
      }
    }
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 250) })
    update()
  }
}
