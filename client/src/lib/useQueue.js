// สถานะคิวแปลของเรื่อง (Q2) — คิวทำงานบน server ปิดหน้าเว็บได้
// ถามสถานะทุก 3 วิ ระหว่างที่คิวทำงาน (นิ่ง = ถามทุก 30 วิ เผื่อมีคนเริ่มคิวจากอีกเครื่อง)
// onProgress() ถูกเรียกเมื่อจำนวนตอนที่เสร็จ/ล้มเปลี่ยน หรือคิวจบ → หน้าเรื่องโหลดรายการตอนใหม่
import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from '../api'
import { refreshQuota } from './quota'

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

  useEffect(() => {
    let cancelled = false
    const poll = () =>
      apiRequest(`/series/${seriesId}/queue`).then(
        (next) => !cancelled && apply(next),
        () => {} // ถามไม่ได้ชั่วคราว (เช่น server รีสตาร์ต) ไม่ต้องเตือน รอบหน้าค่อยลองใหม่
      )
    poll()
    const id = setInterval(poll, active ? 3000 : 30000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [seriesId, active, apply])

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
