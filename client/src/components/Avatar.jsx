import { useState } from 'react'
import { imageUrl } from '../lib/characterImage'
import { useApiImage } from '../lib/useApiImage'

const SIZES = { sm: 'size-9 text-base', md: 'size-12 text-xl', lg: 'size-24 text-4xl' }

// อักษรตัวแรกที่เป็นพยัญชนะ (แคสเตอร์ → ค)
const initialOf = (name) => Array.from(name.trim().replace(/^[เแโใไ]+/, ''))[0] ?? '?'

// รูปตัวละครทรงกลม · ไม่มีรูปหรือโหลดไม่ได้ = อักษรตัวแรก
function Avatar({ entry, size = 'md' }) {
  const url = useApiImage(imageUrl(entry))
  const [broken, setBroken] = useState(null) // ลิงก์ที่โหลดไม่ได้ (เปลี่ยนรูปใหม่แล้วลองใหม่เอง)
  const shape = `shrink-0 rounded-full ${SIZES[size]}`
  if (url && broken !== url) {
    return <img src={url} alt="" loading="lazy" onError={() => setBroken(url)} className={`${shape} bg-surface-2 object-cover`} />
  }
  return (
    <span aria-hidden="true" className={`flex items-center justify-center bg-translator-soft font-reading font-semibold text-translator ${shape}`}>
      {initialOf(entry.target)}
    </span>
  )
}

export default Avatar
