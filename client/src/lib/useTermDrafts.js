import { useCallback, useState } from 'react'

// ศัพท์ที่แก้ค้าง (ยังไม่บันทึก) เก็บในหน่วยความจำของแท็บ: เปิดคำอื่นหรือไปหน้าอื่นแล้วกลับมายังอยู่
// key = `${seriesId}:${entryId | 'new' | 'paste'}` · value = { form, dirty }
const drafts = new Map()

window.addEventListener('beforeunload', (e) => {
  if ([...drafts.values()].some((d) => d.dirty)) e.preventDefault()
})

export function useTermDrafts(seriesId) {
  const [, redraw] = useState(0)
  const get = useCallback((id) => drafts.get(`${seriesId}:${id}`) ?? null, [seriesId])
  const set = useCallback(
    (id, value) => {
      const key = `${seriesId}:${id}`
      if (value) drafts.set(key, value)
      else drafts.delete(key)
      redraw((n) => n + 1)
    },
    [seriesId]
  )
  return { get, set }
}
