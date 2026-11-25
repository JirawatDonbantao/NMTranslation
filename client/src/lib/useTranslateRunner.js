// แปลตอนแบบเห็นคำแปลไหลขึ้นจอ (ทำงานเฉพาะตอนเปิดหน้านี้อยู่) · ใช้กับปุ่มแปล/แปลใหม่ทีละตอน
// แปลหลายตอนใช้คิวบน server แทน (lib/useQueue.js)
// หยุดทันทีเมื่อมี error (กันเผาโควตาตอนโควตาหมด/เน็ตหลุด) · ออกจากหน้า = ยกเลิกตอนที่แปลอยู่
import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest, translateChapterStream } from '../api'
import { refreshQuota } from './quota'
import { waitSettled } from './settle'

// onStopped(chapterId) = หยุด/ล้ม และ server เก็บของค้างเสร็จแล้ว
export function useTranslateRunner({ onChapterDone, onFinished, onStopped }) {
  const [state, setState] = useState(null) // { ids, index, chapterId, startedAt, chars, restarts, attempt, part }
  const [error, setError] = useState('')
  // error ล่าสุดแบบละเอียด { chapterId, partial, modelUnavailable, options } (ให้หน้าเว็บเสนอปุ่ม "แปลต่อ"/"ใช้อัตโนมัติ")
  const [failure, setFailure] = useState(null)
  const controllerRef = useRef(null)
  const callbacks = useRef({ onChapterDone, onFinished, onStopped })
  useEffect(() => {
    callbacks.current = { onChapterDone, onFinished, onStopped }
  })

  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      controllerRef.current?.abort()
    }
  }, [])

  // options = { force, resume, skip, model } ส่งต่อให้ server (ดู translateChapterStream)
  const run = useCallback(async (ids, options = {}) => {
    if (!ids.length || controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    setError('')
    setFailure(null)
    try {
      for (let index = 0; index < ids.length; index += 1) {
        const chapterId = ids[index]
        setState({ ids, index, chapterId, startedAt: Date.now(), chars: 0, restarts: 0, attempt: null, part: null, resume: null })
        try {
          const result = await translateChapterStream(
            chapterId,
            options,
            // null = โมเดลถูกบล็อกกลางทาง server เริ่มใหม่กับโมเดลถัดไป → นับใหม่ + บอกผู้ใช้
            (text) =>
              setState((s) => s && (text === null ? { ...s, chars: 0, restarts: s.restarts + 1 } : { ...s, chars: s.chars + text.length })),
            controller.signal,
            // server เริ่มลองโมเดล (ตัวแรก หรือเปลี่ยนเพราะตัวก่อนหน้าใช้ไม่ได้) · part = บทยาวกำลังแปลส่วนที่เท่าไร
            (event) =>
              setState((s) => {
                if (!s) return s
                if (event.type === 'part') return { ...s, part: event }
                // resume = ถูกบล็อกกลางทาง ระบบแปลต่ออัตโนมัติจากย่อหน้าที่ count
                if (event.type === 'resume') return { ...s, resume: event }
                return { ...s, attempt: event }
              })
          )
          callbacks.current.onChapterDone?.(result)
        } catch (err) {
          if (err.name !== 'AbortError') {
            setError(err.message)
            setFailure({ chapterId, partial: err.partial ?? null, modelUnavailable: err.modelUnavailable ?? null, options })
          }
          setState((s) => s && { ...s, stopping: true })
          await waitSettled(async () => (await apiRequest(`/chapters/${chapterId}`)).status, { isCancelled: () => gone.current })
          if (!gone.current) callbacks.current.onStopped?.(chapterId)
          break
        } finally {
          refreshQuota()
        }
      }
    } finally {
      controllerRef.current = null
      setState(null)
      callbacks.current.onFinished?.()
    }
  }, [])

  const stop = useCallback(() => controllerRef.current?.abort(), [])

  const clearError = useCallback(() => {
    setError('')
    setFailure(null)
  }, [])

  return { running: state, error, setError, failure, clearError, run, stop }
}

// นาฬิกานับวินาทีระหว่างแปล
export function useElapsed(startedAt) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!startedAt) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [startedAt])
  return startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0
}
