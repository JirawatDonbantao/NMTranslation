// เฟส 3 ก้อน B: สั่ง AI เกลาบท (1 คำขอ) แล้วรับ/ไม่รับข้อเสนอทีละย่อหน้า · ใช้ร่วมกันในโต๊ะนักแปลและห้องอ่านโหมดนักแปล
import { useEffect, useRef, useState } from 'react'
import { apiRequest, streamRequest } from '../api'
import { refreshQuota } from './quota'

// onChapter(chapter) = ตอนล่าสุดจาก server (มี refine + คำแปลใหม่) · showToast(ข้อความ)
export function useRefine(chapterId, onChapter, showToast) {
  const [running, setRunning] = useState(null) // { attempt } ระหว่างรอ AI
  const [busy, setBusy] = useState(false) // กำลังบันทึกรับ/ไม่รับ
  const [failure, setFailure] = useState(null) // { message, modelUnavailable }
  const controllerRef = useRef(null)

  // เปลี่ยนตอน/ออกจากหน้า = หยุดคำขอที่ค้าง
  useEffect(
    () => () => {
      controllerRef.current?.abort()
      controllerRef.current = null
      setRunning(null)
      setFailure(null)
    },
    [chapterId]
  )

  // model: '' = ตามโมเดลประจำเรื่อง · 'auto' = อัตโนมัติครั้งนี้
  const start = async (model = '') => {
    if (!chapterId || controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    setFailure(null)
    setRunning({ attempt: null })
    try {
      const result = await streamRequest(
        `/chapters/${chapterId}/refine${model ? `?model=${encodeURIComponent(model)}` : ''}`,
        {},
        null,
        controller.signal,
        (event) => event.type === 'attempt' && setRunning({ attempt: event })
      )
      onChapter(result.chapter)
      const count = result.refine.items.length
      showToast(count ? `AI เสนอแก้ ${count} ย่อหน้า` : 'AI ตรวจแล้ว ไม่พบจุดที่ต้องแก้')
    } catch (err) {
      if (!controller.signal.aborted) setFailure({ message: err.message, modelUnavailable: err.modelUnavailable ?? null })
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      setRunning(null)
      refreshQuota()
    }
  }

  const stop = () => {
    controllerRef.current?.abort()
    controllerRef.current = null
    setRunning(null)
  }

  // body = { accept: [i] } / { reject: [i] } / { acceptAll: true } / { rejectAll: true }
  const resolve = async (body) => {
    setBusy(true)
    try {
      const res = await apiRequest(`/chapters/${chapterId}/refine/resolve`, { method: 'POST', body })
      onChapter(res.chapter)
      if (res.stale.length) showToast(`ข้าม ${res.stale.length} ย่อหน้าที่ถูกแก้ไปแล้วหลังกดเกลา`)
      else if (res.applied.length) showToast(res.applied.length > 1 ? `รับข้อเสนอ ${res.applied.length} ย่อหน้าแล้ว` : 'รับข้อเสนอแล้ว')
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  return { running, busy, failure, start, stop, resolve, clearFailure: () => setFailure(null) }
}
