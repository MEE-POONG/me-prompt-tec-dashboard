import { randomUUID } from 'node:crypto'
import { maxFileBytes } from './ui/contracts.ts'

const filesUrl = 'https://resource.me-prompt-technology.com/api/v1/files/'
const fileId = /^[a-f0-9]{24}$/
const extensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' } as const

export type ResourceImageMime = keyof typeof extensions
export type ResourceImage = { id: string; filename: string; mimeType: ResourceImageMime; size: number }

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

export function resourceImage(value: unknown): ResourceImage | undefined {
  if (!value || typeof value !== 'object') return
  const { id, filename, mimeType, size } = value as Record<string, unknown>
  if (typeof id !== 'string' || !fileId.test(id) || typeof filename !== 'string' || !resourceImageMime(mimeType) ||
      typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > maxFileBytes) return
  return { id, filename, mimeType, size }
}

type ImageUpload = {
  bytes: Uint8Array; filename: string; mimeType: ResourceImageMime
  modelName: string; recordId: string; fieldName: string
}

export type ResourceImages = ReturnType<typeof resourceImages>

export function resourceImages(settings: NodeJS.ProcessEnv, send: typeof fetch = fetch) {
  const key = settings.ME_RESOURCE_API_KEY?.trim()
  const projectCode = settings.ME_RESOURCE_PROJECT_CODE?.trim().toUpperCase()

  async function request(path: string, options: RequestInit, reference: string, timeout: number) {
    if (!key || !projectCode) throw new ResourceImageError(503, 'ยังไม่ได้ตั้งค่า ME Resource สำหรับหลังบ้าน')
    try {
      return await send(filesUrl + path, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(timeout),
        headers: { 'x-api-key': key, 'x-project-code': projectCode, 'x-request-id': reference },
      })
    } catch {
      throw new ResourceImageError(502, 'ยืนยันผลจาก ME Resource ไม่ได้ รหัสอ้างอิง ' + reference)
    }
  }

  return {
    async upload(input: ImageUpload): Promise<ResourceImage> {
      const reference = randomUUID()
      const candidate = input.filename.split(/[/\\]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, '').trim() || input.fieldName
      const filename = (candidate.replace(/\.[^.]+$/, '').slice(0, 100) || input.fieldName) + extensions[input.mimeType]
      const form = new FormData()
      form.set('projectCode', projectCode ?? '')
      form.set('modelName', input.modelName)
      form.set('recordId', input.recordId)
      form.set('fieldName', input.fieldName)
      form.set('visibility', 'PRIVATE')
      form.set('file', new File([new Uint8Array(input.bytes)], filename, { type: input.mimeType }))
      const response = await request('upload', { method: 'POST', body: form }, reference, 25_000)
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
      if (!file || file.mimeType !== input.mimeType || file.size !== input.bytes.byteLength || result.file.visibility !== 'PRIVATE' ||
          !['CLOUDFLARE_R2', 'LOCAL_PRIVATE'].includes(result.file.storageProvider)) {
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
    async remove(id: string) {
      if (!fileId.test(id)) throw new Error('รหัสไฟล์ Resource ไม่ถูกต้อง')
      const response = await request(id, { method: 'DELETE' }, randomUUID(), 8_000)
      if (response.status === 404) { await response.body?.cancel(); return }
      const result = await response.json().catch(() => null)
      if (!response.ok || result?.success !== true || result?.data?.status !== 'DELETED') throw new Error('ME Resource ยังไม่ยืนยันการลบไฟล์')
    },
  }
}
