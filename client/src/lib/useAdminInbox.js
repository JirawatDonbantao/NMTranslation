// จำนวนข้อความที่ผู้ดูแลยังไม่จัดการ (เฟส 4.7) → ตัวเลขในเมนูบัญชี
// ถามตอนเปิดหน้า ทุก 5 นาที และเมื่อหน้าผู้ดูแลจัดการข้อความแล้ว (event nmt:inbox) · ไม่ใช่ผู้ดูแล = 0 ไม่ถาม
import { useEffect, useState } from 'react'
import { apiRequest } from '../api'

export const refreshInbox = () => window.dispatchEvent(new CustomEvent('nmt:inbox'))

export function useAdminInbox(enabled) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!enabled) return undefined
    let alive = true
    const load = () =>
      apiRequest('/admin/summary')
        .then((s) => alive && setCount(s.openFeedback ?? 0))
        .catch(() => {}) // ไม่สำคัญพอจะเตือน
    load()
    const timer = setInterval(load, 5 * 60_000)
    window.addEventListener('nmt:inbox', load)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('nmt:inbox', load)
    }
  }, [enabled])
  return enabled ? count : 0
}
