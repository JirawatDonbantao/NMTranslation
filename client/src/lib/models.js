// รายการโมเดล + โควตาที่เหลือ (จาก GET /quota) สำหรับตัวเลือกโมเดล (เฟส 3 ก้อน D)
import { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { QUOTA_EVENT, timeTH } from './quota'

// โหลดใหม่เมื่อมีการแปล (refreshQuota())
export function useModels() {
  const [models, setModels] = useState([])
  useEffect(() => {
    let cancelled = false
    const load = () =>
      apiRequest('/quota')
        .then((q) => !cancelled && setModels(q.models))
        .catch(() => {})
    load()
    window.addEventListener(QUOTA_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(QUOTA_EVENT, load)
    }
  }, [])
  return models
}

// สถานะสั้นๆ ของโมเดล เช่น "เหลือ 12/20", "หมด ถึง 15:00", "ไม่ว่าง พักถึง 10:40"
export function modelNote(m) {
  if (m.busyUntil) return `ไม่ว่าง พักถึง ${timeTH(m.busyUntil)}`
  if (m.blockedUntil) return `หมด ถึง ${timeTH(m.blockedUntil)}`
  if (m.remaining === 0) return 'หมดวันนี้'
  return `เหลือ ${m.remaining}/${m.limit}`
}
