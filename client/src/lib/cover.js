// รูปปกเรื่อง: ย่อในเบราว์เซอร์เป็น 300×400 (ตัดให้เต็มกรอบ 3:4) แล้วส่งเป็น data URL · ไม่ต้องลง package
import { API_BASE, apiRequest } from '../api'

const WIDTH = 300
const HEIGHT = 400
const MAX_SOURCE_BYTES = 15 * 1024 * 1024

export const coverUrl = (series) =>
  series?.coverVersion ? `${API_BASE}/series/${series.id}/cover?v=${series.coverVersion}` : null

export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      resolve(image) // ไม่ปล่อยลิงก์ตรงนี้: หน้าจัดรูปยังต้องแสดงรูปจากลิงก์เดิม (ผู้เรียกปล่อยเอง)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('เปิดไฟล์รูปนี้ไม่ได้ ลองรูป .jpg / .png / .webp'))
    }
    image.src = url
  })
}

export function checkImageFile(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('เลือกไฟล์รูปภาพ (.jpg / .png / .webp)')
  if (file.size > MAX_SOURCE_BYTES) throw new Error('ไฟล์รูปใหญ่เกิน 15MB')
}

// คืน data URL ของรูปที่ย่อแล้ว (webp ถ้าเบราว์เซอร์รองรับ ไม่งั้น jpeg)
export async function resizeCover(file) {
  checkImageFile(file)
  const image = await loadImage(file)
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  // ตัดส่วนเกินให้เต็มกรอบ 3:4 โดยยึดกึ่งกลาง
  const scale = Math.max(WIDTH / image.naturalWidth, HEIGHT / image.naturalHeight)
  const w = image.naturalWidth * scale
  const h = image.naturalHeight * scale
  ctx.drawImage(image, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h)
  URL.revokeObjectURL(image.src)
  const webp = canvas.toDataURL('image/webp', 0.85)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85)
}

// บันทึกการเปลี่ยนรูปปกจากฟอร์ม: coverChange = data URL ใหม่ | 'remove' | undefined (ไม่เปลี่ยน) → คืนข้อมูลเรื่องล่าสุด หรือ null
export async function saveCoverChange(seriesId, coverChange) {
  if (!coverChange) return null
  if (coverChange === 'remove') return apiRequest(`/series/${seriesId}/cover`, { method: 'DELETE' })
  return apiRequest(`/series/${seriesId}/cover`, { method: 'PUT', body: { dataUrl: coverChange } })
}
