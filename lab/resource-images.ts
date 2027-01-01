import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { fileLimitLabel, maxFileBytes } from './ui/contracts.ts'

const filesUrl = 'https://resource.me-prompt-technology.com/api/v1/files/'
export const companyLogoOrigin = 'https://imagedelivery.net'
const companyImagesAccount = 'QZ6TuL-3r02W7wQjQrv5DA'
const fileId = /^[a-f0-9]{24}$/
const cloudflareImageId = /^[A-Za-z0-9_-]{1,128}$/
const extensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' } as const

export type ResourceImageMime = keyof typeof extensions
export type ResourceImage = { id: string; filename: string; mimeType: ResourceImageMime; size: number; imageId?: string }

export function publicResourceImageUrl(imageId: string) {
  return `${companyLogoOrigin}/${companyImagesAccount}/${imageId}/public`
}

export class ResourceImageError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export function rasterMime(bytes: Uint8Array) {
  const header = Buffer.from(bytes.subarray(0, 12)).toString('latin1')
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (header.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'image/gif'
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp'
  if (header.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(header.slice(8, 12))) return 'image/avif'
}

export function resourceImageMime(type: unknown): type is ResourceImageMime {
  return typeof type === 'string' && Object.hasOwn(extensions, type)
}

export const isResourceFileId = (id: unknown): id is string => typeof id === 'string' && fileId.test(id)

export function resourceImage(value: unknown): ResourceImage | undefined {
  if (!value || typeof value !== 'object') return
  const { id, filename, mimeType, size, imageId } = value as Record<string, unknown>
  if (typeof id !== 'string' || !fileId.test(id) || typeof filename !== 'string' || !resourceImageMime(mimeType) ||
      typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > maxFileBytes) return
  if (imageId === undefined) return { id, filename, mimeType, size }
  if (typeof imageId === 'string' && cloudflareImageId.test(imageId)) return { id, filename, mimeType, size, imageId }
}

type ImageUpload = {
  bytes: Uint8Array; filename: string; mimeType: ResourceImageMime
  modelName: string; recordId: string; fieldName: string
  visibility?: 'PUBLIC' | 'PRIVATE'
}

async function preparePublicImage(input: ImageUpload, label: string) {
  const minimumSide = 1080
  let bytes: Buffer
  try {
    const image = sharp(input.bytes, { animated: true, limitInputPixels: 100_000_000 })
    const metadata = await image.metadata()
    const { width } = metadata.autoOrient
    const height = metadata.pageHeight ?? metadata.autoOrient.height
    if (width >= minimumSide && height >= minimumSide) return input

    // Keep the full image and cap the total size of animated frames for Cloudflare variants.
    const frames = metadata.pages ?? 1
    const maximumSide = Math.min(12_000, Math.floor(50_000_000 / (frames * minimumSide)))
    if (maximumSide < minimumSide) throw new ResourceImageError(422, label + 'มีเฟรมมากเกินกว่าจะปรับขนาด กรุณาใช้ไฟล์ที่มีเฟรมน้อยลง')
    bytes = await image.autoOrient().resize({
      width: Math.max(minimumSide, Math.min(maximumSide, Math.round(minimumSide * width / height))),
      height: Math.max(minimumSide, Math.min(maximumSide, Math.round(minimumSide * height / width))),
      fit: 'contain',
      background: '#00000000',
    }).webp({ quality: 90, effort: 3 }).toBuffer()
  } catch (error) {
    if (error instanceof ResourceImageError) throw error
    throw new ResourceImageError(422, 'อ่าน' + label + 'ไม่ได้ กรุณาเลือกไฟล์ภาพที่เปิดได้')
  }
  if (bytes.byteLength > maxFileBytes) throw new ResourceImageError(413, label + 'หลังปรับขนาดเกิน ' + fileLimitLabel + ' กรุณาใช้ไฟล์ที่มีขนาดเล็กลง')
  return { bytes, mimeType: 'image/webp' as const }
}

export type ResourceImages = ReturnType<typeof resourceImages>

export async function removeUnattachedImage(resource: ResourceImages, uploaded: ResourceImage, readAttached: () => Promise<unknown>) {
  try {
    // A lost transaction acknowledgement can still leave the new image attached.
    if (resourceImage(await readAttached())?.id !== uploaded.id) await resource.remove(uploaded.id)
  } catch { console.warn('ME_RESOURCE_CLEANUP_UNCONFIRMED', uploaded.id) }
}

export function resourceImages(settings: NodeJS.ProcessEnv, send: typeof fetch = fetch) {
  const key = settings.ME_RESOURCE_API_KEY?.trim()
  const projectCode = settings.ME_RESOURCE_PROJECT_CODE?.trim().toUpperCase()

  async function request(path: string, options: RequestInit, reference: string, timeout: number) {
    if (!key || !projectCode) throw new ResourceImageError(503, 'ยังไม่ได้ตั้งค่า ME Resource สำหรับหลังบ้าน')
    try {
      const headers = new Headers(options.headers)
      headers.set('x-api-key', key)
      headers.set('x-project-code', projectCode)
      headers.set('x-request-id', reference)
      return await send(filesUrl + path, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(timeout), headers,
      })
    } catch {
      throw new ResourceImageError(502, 'ยืนยันผลจาก ME Resource ไม่ได้ รหัสอ้างอิง ' + reference)
    }
  }

  return {
    async upload(input: ImageUpload): Promise<ResourceImage> {
      const reference = randomUUID()
      const publicLogo = input.modelName === 'CompanyProfile' && input.fieldName === 'logoData'
      const publicImage = publicLogo || input.visibility === 'PUBLIC'
      const { bytes, mimeType } = publicImage ? await preparePublicImage(input, publicLogo ? 'โลโก้' : 'รูปโปรไฟล์') : input
      const candidate = input.filename.split(/[/\\]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, '').trim() || input.fieldName
      const filename = (candidate.replace(/\.[^.]+$/, '').slice(0, 100) || input.fieldName) + extensions[mimeType]
      const form = new FormData()
      form.set('projectCode', projectCode ?? '')
      form.set('modelName', input.modelName)
      form.set('recordId', input.recordId)
      form.set('fieldName', input.fieldName)
      const visibility = publicImage ? 'PUBLIC' : 'PRIVATE'
      form.set('visibility', visibility)
      form.set('file', new File([new Uint8Array(bytes)], filename, { type: mimeType }))
      const headers = publicImage ? { 'x-resource-image-response': 'id' } : undefined
      const response = await request('upload', { method: 'POST', body: form, headers }, reference, publicImage ? 75_000 : 25_000)
      const result = await response.json().catch(() => null)
      if (response.status !== 201) {
        const code = typeof result?.error?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(result.error.code) ? result.error.code : ''
        const suffix = ' รหัสอ้างอิง ' + reference
        if (code === 'IP_NOT_ALLOWED') throw new ResourceImageError(503, 'ME Resource ยังไม่อนุญาต IP ของเครื่องนี้' + suffix)
        if ([400, 413, 415, 422].includes(response.status)) {
          throw new ResourceImageError(response.status === 413 ? 413 : 422, 'ME Resource รับรูปนี้ไม่ได้' + (code ? ' ' + code : '') + suffix)
        }
        throw new ResourceImageError(response.status < 500 ? 503 : 502, 'อัปโหลดไปยัง ME Resource ไม่สำเร็จ' + (code ? ' ' + code : '') + suffix)
      }
      const file = resourceImage(result?.file)
      const storage = result?.file?.storageProvider
      const validStorage = publicImage ? file?.imageId && storage === 'CLOUDFLARE_IMAGES'
        : !file?.imageId && ['CLOUDFLARE_R2', 'LOCAL_PRIVATE'].includes(storage)
      if (!file || file.mimeType !== mimeType || file.size !== bytes.byteLength || result.file.visibility !== visibility || !validStorage) {
        throw new ResourceImageError(502, 'ยืนยันรูปที่อัปโหลดกับ ME Resource ไม่ได้ รหัสอ้างอิง ' + reference)
      }
      return file
    },
    async read(file: ResourceImage) {
      const response = await request(file.id + '/content', {}, randomUUID(), 10_000)
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== file.mimeType ||
          Number(response.headers.get('content-length')) !== file.size) {
        await response.body?.cancel()
        throw new ResourceImageError(response.status === 404 ? 404 : 502, 'อ่านรูปจาก ME Resource ไม่สำเร็จ')
      }
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.byteLength !== file.size || rasterMime(bytes) !== file.mimeType) throw new ResourceImageError(502, 'ข้อมูลรูปจาก ME Resource ไม่ตรงกับไฟล์ที่บันทึก')
      return bytes
    },
    async readLegacy(id: string) {
      if (!isResourceFileId(id)) throw new ResourceImageError(404, 'ไม่พบรูปภาพ')
      const response = await request(id + '/content', {}, randomUUID(), 10_000)
      const size = Number(response.headers.get('content-length'))
      const mime = response.headers.get('content-type')?.split(';')[0]
      if (!response.ok || !resourceImageMime(mime) || !Number.isSafeInteger(size) || size < 1 || size > maxFileBytes || !response.body) {
        await response.body?.cancel()
        throw new ResourceImageError(response.status === 404 ? 404 : 502, 'อ่านรูปจาก ME Resource ไม่สำเร็จ')
      }
      const reader = response.body.getReader()
      const bytes = Buffer.alloc(size)
      let length = 0
      let exceeded = false
      try {
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          if (length + part.value.byteLength > size) { exceeded = true; break }
          bytes.set(part.value, length)
          length += part.value.byteLength
        }
      } finally { await reader.cancel().catch(() => {}) }
      if (exceeded || length !== size || rasterMime(bytes) !== mime) throw new ResourceImageError(502, 'ข้อมูลรูปจาก ME Resource ไม่ถูกต้อง')
      return bytes
    },
    async remove(id: string) {
      if (!fileId.test(id)) throw new Error('รหัสไฟล์ Resource ไม่ถูกต้อง')
      const response = await request(id, { method: 'DELETE' }, randomUUID(), 8_000)
      if (response.status === 404) { await response.body?.cancel(); return }
      const result = await response.json().catch(() => null)
      if (!response.ok || result?.success !== true || result?.data?.status !== 'DELETED') throw new Error('ME Resource ยังไม่ยืนยันการลบไฟล์')
    },
  }
}
