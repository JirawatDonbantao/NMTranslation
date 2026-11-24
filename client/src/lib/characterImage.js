// รูปตัวละคร: ตัดเป็นสี่เหลี่ยมจัตุรัสในเบราว์เซอร์แล้วส่งเป็น data URL (แสดงเป็นวงกลม)
import { API_BASE, apiRequest } from '../api'

const AVATAR_SIZE = 320

export const imageUrl = (entry) => (entry?.imageVersion ? `${API_BASE}/glossary/${entry.id}/image?v=${entry.imageVersion}` : null)

// crop = { x, y, size } ในพิกัดของรูปจริง
export function cropImage(image, { x, y, size }) {
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  const ctx = canvas.getContext('2d')
  // รูปโปร่งใสแปลงเป็น jpeg แล้วพื้นดำ → รองพื้นขาวไว้ก่อน
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, x, y, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  const webp = canvas.toDataURL('image/webp', 0.85)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85)
}

export const saveImage = (entryId, dataUrl) => apiRequest(`/glossary/${entryId}/image`, dataUrl ? { method: 'PUT', body: { dataUrl } } : { method: 'DELETE' })
