// เฟส 3 ก้อน B: สั่ง AI เกลาบท (1 คำขอ) แล้วรับ/ไม่รับข้อเสนอทีละย่อหน้า · ใช้ร่วมกันในโต๊ะนักแปลและห้องอ่านโหมดนักแปล
// 4.9: งานเกลาอยู่ใน lib/refineJobs.js ออกจากหน้าแล้วยังตรวจต่อ · ข้อเสนอขึ้นทีละข้อระหว่างรอ
import { useEffect, useRef, useState } from 'react'
import { apiRequest } from '../api'
import { clearFailure, receive, startRefine, stopRefine, useRefineJob } from './refineJobs'

// onChapter(chapter) = ตอนล่าสุดจาก server (มี refine + คำแปลใหม่) · showToast(ข้อความ)
// info = { label: 'บทที่ 12', href: '#/s/1/desk?ch=5' } ใช้ในข้อความแจ้งเมื่อเสร็จตอนอยู่หน้าอื่น
export function useRefine(chapterId, onChapter, showToast, info = {}) {
  const job = useRefineJob(chapterId ?? null)
  const [busy, setBusy] = useState(false) // กำลังบันทึกรับ/ไม่รับ
  const latest = useRef(onChapter)
  useEffect(() => {
    latest.current = onChapter
  })

  // หน้านี้เปิดตอนนี้อยู่ = รับผลเกลาไปแสดงทันทีเมื่อเสร็จ
  useEffect(() => (chapterId ? receive(chapterId, (chapter) => latest.current(chapter)) : undefined), [chapterId])

  const running = job?.controller
    ? { attempt: job.attempt, startedAt: job.startedAt, count: job.items.length }
    : null
  // ข้อเสนอที่ได้มาแล้วระหว่างรอ (ยังกดรับไม่ได้จนกว่าจะเสร็จ)
  const live = running ? { items: [...job.items].sort((a, b) => a.index - b.index), live: true } : null

  const start = (model = '') => startRefine(chapterId, { model, label: info.label ?? '', href: info.href ?? '' })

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

  return {
    running,
    live,
    busy,
    failure: job?.failure ?? null,
    start,
    stop: () => stopRefine(chapterId),
    resolve,
    clearFailure: () => clearFailure(chapterId),
  }
}
