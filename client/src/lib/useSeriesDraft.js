import { useCallback, useState } from 'react'

// ฟอร์มตั้งค่าเรื่องที่แก้ค้าง (ต่อเรื่อง) เก็บในหน่วยความจำของแท็บ: ไปหน้าอื่นแล้วกลับมายังอยู่
// ปิดแท็บ/โหลดใหม่ทั้งที่ยังไม่บันทึก → เบราว์เซอร์ถามก่อน
const drafts = new Map()

window.addEventListener('beforeunload', (e) => {
  if (drafts.size) e.preventDefault()
})

export function useSeriesDraft(seriesId) {
  const [draft, setDraft] = useState(() => drafts.get(seriesId) ?? null)
  const set = useCallback(
    (value) => {
      if (value) drafts.set(seriesId, value)
      else drafts.delete(seriesId)
      setDraft(value)
    },
    [seriesId]
  )
  return [draft, set]
}
