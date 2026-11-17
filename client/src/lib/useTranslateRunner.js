// แปลตอนแบบเห็นคำแปลไหลขึ้นจอ (ทำงานเฉพาะตอนเปิดหน้านี้อยู่) · ใช้กับปุ่มแปล/แปลใหม่ทีละตอน
// แปลหลายตอนใช้คิวบน server แทน (lib/useQueue.js)
// หยุดทันทีเมื่อมี error (กันเผาโควตาตอนโควตาหมด/เน็ตหลุด) · ออกจากหน้า = ยกเลิกตอนที่แปลอยู่
import { useCallback, useEffect, useRef, useState } from 'react'
import { translateChapterStream } from '../api'
import { refreshQuota } from './quota'

export function useTranslateRunner({ onChapterDone, onFinished }) {
  const [state, setState] = useState(null) // { ids, index, chapterId, startedAt, chars, restarts, attempt }
  const [error, setError] = useState('')
  const controllerRef = useRef(null)
  const callbacks = useRef({ onChapterDone, onFinished })
  useEffect(() => {
    callbacks.current = { onChapterDone, onFinished }
  })

  useEffect(() => () => controllerRef.current?.abort(), [])

  const run = useCallback(async (ids, { force = false } = {}) => {
    if (!ids.length || controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    setError('')
    try {
      for (let index = 0; index < ids.length; index += 1) {
        const chapterId = ids[index]
        setState({ ids, index, chapterId, startedAt: Date.now(), chars: 0, restarts: 0, attempt: null })
        try {
          const result = await translateChapterStream(
            chapterId,
            { force },
            // null = โมเดลถูกบล็อกกลางทาง server เริ่มใหม่กับโมเดลถัดไป → นับใหม่ + บอกผู้ใช้
            (text) =>
              setState((s) => s && (text === null ? { ...s, chars: 0, restarts: s.restarts + 1 } : { ...s, chars: s.chars + text.length })),
            controller.signal,
            // server เริ่มลองโมเดล (ตัวแรก หรือเปลี่ยนเพราะตัวก่อนหน้าใช้ไม่ได้)
            (attempt) => setState((s) => s && { ...s, attempt })
          )
          callbacks.current.onChapterDone?.(result)
        } catch (err) {
          if (err.name !== 'AbortError') setError(err.message)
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

  return { running: state, error, setError, run, stop }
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
