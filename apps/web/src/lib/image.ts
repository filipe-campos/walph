// Images from the camera or the gallery, made small enough for the relay (frames are capped at 8 MB) before they go
// into a prompt.
import type { ClaudeImage } from '@shared/types'

/** Longest edge Claude uses; more pixels only cost upload time. */
const MAX_EDGE = 1568
/** Smaller files that already fit go as they are, keeping their format (animated GIFs, sharp PNGs). */
const PASS_THROUGH_BYTES = 1_500_000
const JPEG_QUALITY = 0.85
const MEDIA_TYPES: readonly ClaudeImage['mediaType'][] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

const mediaTypeOf = (type: string): ClaudeImage['mediaType'] | undefined => MEDIA_TYPES.find((m) => m === type)

/** The size scaled down to fit `max` on its longest edge (never up). */
export function fitWithin(width: number, height: number, max = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** The base64 part of a `data:` URL. */
export const dataUrlPayload = (url: string): string => url.slice(url.indexOf(',') + 1)

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(blob)
  })
}

async function reencode(bitmap: ImageBitmap, width: number, height: number): Promise<ClaudeImage | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  // JPEG has no alpha: a transparent PNG would turn black.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
  return blob ? { mediaType: 'image/jpeg', data: dataUrlPayload(await toDataUrl(blob)) } : null
}

/** The file as a prompt image, or `null` when the browser cannot decode it. */
export async function prepareImage(file: File): Promise<ClaudeImage | null> {
  const mediaType = mediaTypeOf(file.type)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height)
    const fits = width === bitmap.width && height === bitmap.height
    if (mediaType && fits && file.size <= PASS_THROUGH_BYTES) {
      return { mediaType, data: dataUrlPayload(await toDataUrl(file)) }
    }
    return await reencode(bitmap, width, height)
  } finally {
    bitmap.close()
  }
}
