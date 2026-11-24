import { useCallback, useState } from 'react'

// ย่อหน้าที่บันทึกไม่สำเร็จ (โต๊ะนักแปล) เก็บในหน่วยความจำของแท็บ: ออกไปหน้าอื่นแล้วกลับมายังอยู่ · ปิดแท็บ → เบราว์เซอร์ถามก่อน
// รายการ: { seriesId, chapterId, label, index, text }
let pending = []

window.addEventListener('beforeunload', (e) => {
  if (pending.length) e.preventDefault()
})

export function useUnsaved() {
  const [list, setList] = useState(pending)
  const update = useCallback((fn) => {
    pending = fn(pending)
    setList(pending)
  }, [])
  return [list, update]
}
