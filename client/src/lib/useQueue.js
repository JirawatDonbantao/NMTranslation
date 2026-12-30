// สถานะคิวแปลของเรื่อง (Q2) — คิวทำงานบน server ปิดหน้าเว็บได้
// ถามสถานะทุก 3 วิ เฉพาะตอนกำลังแปล · รอโควตา/รอลองใหม่/นิ่ง หรือย่อหน้าต่างไว้ = ทุก 30 วิ
// (ไม่หยุดถามไปเลย: server แผนฟรีหลับเมื่อไม่มีคำขอ ~15 นาที คิวจะหยุดตาม) · กลับมาเปิดหน้า = ถามทันที
// onProgress() ถูกเรียกเมื่อจำนวนตอนที่เสร็จ/ล้มเปลี่ยน หรือคิวจบ → หน้าเรื่องโหลดรายการตอนใหม่
import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from '../api'
import { refreshQuota } from './quota'

const SLOW_PHASES = ['waiting_quota', 'waiting_retry', 'waiting_other']
export const ACTIVE_PHASES = ['translating', 'queued', 'waiting_quota', 'waiting_retry', 'waiting_other']

export function useQueue(seriesId, { onProgress } = {}) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const lastKey = useRef('')
  const callback = useRef(onProgress)
  useEffect(() => {
    callback.current = onProgress
  })

  const apply = useCallback((next) => {
    setStatus(next)
    const key = `${next.run.done}|${next.run.failed}|${next.phase}|${next.queued}`
    if (lastKey.current && key !== lastKey.current) {
      callback.current?.()
      refreshQuota()
    }
    lastKey.current = key
  }, [])

  const active = status ? ACTIVE_PHASES.includes(status.phase) : false
  const quick = active && !SLOW_PHASES.includes(status.phase)

  useEffect(() => {
    let cancelled = false
    const poll = () =>
      apiRequest(`/series/${seriesId}/queue`).then(
        (next) => !cancelled && apply(next),
        () => {} // ถามไม่ได้ชั่วคราว (เช่น server รีสตาร์ต) ไม่ต้องเตือน รอบหน้าค่อยลองใหม่
      )
    let id
    const schedule = () => {
      clearInterval(id)
      id = setInterval(poll, quick && !document.hidden ? 3000 : 30000)
    }
    const onVisible = () => {
      schedule()
      if (!document.hidden) poll()
    }
    poll()
    schedule()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [seriesId, quick, apply])

  const start = useCallback(
    async (chapterIds) => {
      setError('')
      try {
        apply(await apiRequest(`/series/${seriesId}/queue`, { method: 'POST', body: chapterIds ? { chapterIds } : {} }))
        return true
      } catch (err) {
        setError(err.message)
        return false
      }
    },
    [seriesId, apply]
  )

  const cancel = useCallback(async () => {
    setError('')
    try {
      apply(await apiRequest(`/series/${seriesId}/queue`, { method: 'DELETE' }))
    } catch (err) {
      setError(err.message)
    }
  }, [seriesId, apply])

  return { status, active, error, setError, start, cancel }
}
