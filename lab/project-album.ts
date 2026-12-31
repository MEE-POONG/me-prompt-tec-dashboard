import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { managedProjectImageId, managedProjectImagePrefix, maxAlbumUploads, maxFileBase64Length, maxFileBytes, maxProjectBlocks, referencedProjectImages, type RecordData } from './ui/contracts.ts'

const invalid = (message: string): never => { throw Object.assign(new Error(message), { status: 422 }) }

export async function prepareAlbumUploads(input: unknown) {
  if (!Array.isArray(input) || input.length > maxAlbumUploads) return invalid('เพิ่มได้ครั้งละไม่เกิน ' + maxAlbumUploads + ' รูป')
  const images: { id: string; data: Buffer }[] = []
  for (const value of input) {
    if (typeof value !== 'string' || value.length > maxFileBase64Length || value.length % 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return invalid('ไฟล์ภาพไม่ถูกต้อง')
    const bytes = Buffer.from(value, 'base64')
    if (bytes.length > maxFileBytes) return invalid('รูปแต่ละไฟล์ต้องไม่เกิน 5 MB')
    try {
      const image = sharp(bytes, { limitInputPixels: 40_000_000 })
      const { format } = await image.metadata()
      if (!format || !['jpeg', 'png', 'webp'].includes(format)) return invalid('อัลบั้มรองรับ JPG, PNG และ WebP')
      const data = await image.autoOrient().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer()
      images.push({ id: randomUUID(), data })
    } catch (error) {
      if (error instanceof Error && 'status' in error) throw error
      return invalid('อ่านรูปในอัลบั้มไม่ได้ กรุณาเลือกไฟล์ภาพที่เปิดได้')
    }
  }
  return images
}

export function albumRemovals(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > maxProjectBlocks || input.some(id =>
    typeof id !== 'string' || !managedProjectImageId(managedProjectImagePrefix + id))) return invalid('รายการรูปที่นำออกไม่ถูกต้อง')
  return [...new Set(input)]
}

export const albumImageBlock = (id: string) => ({ type: 'image', url: managedProjectImagePrefix + id, alt: '', alt_en: '' })

export function changeAlbum(row: RecordData, images: { id: string }[], removals: string[]) {
  const cover = referencedProjectImages({ coverUrl: row.coverUrl })
  if (removals.some(id => cover.has(id))) return invalid('กรุณาเปลี่ยนภาพปกก่อนนำรูปปกออกจากอัลบั้ม')
  const existing = Array.isArray(row.contentBlocks) ? row.contentBlocks : []
  const remaining = existing.filter(block => typeof block?.url !== 'string' ||
    !removals.some(id => referencedProjectImages({ coverUrl: block.url }).has(id)))
  const contentBlocks = [...remaining, ...images.map(image => albumImageBlock(image.id))]
  if (contentBlocks.length > maxProjectBlocks) return invalid('ผลงานหนึ่งรายการเก็บบล็อกเดิมและรูปได้รวมไม่เกิน ' + maxProjectBlocks + ' รายการ')
  return contentBlocks
}
