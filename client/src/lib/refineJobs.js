// 4.9: เกลาบททำงานเบื้องหลัง · ออกจากหน้า/เปลี่ยนตอนแล้ว AI ยังตรวจต่อ (เดิมออกจากหน้า = ยกเลิก)
// เก็บงานไว้ในหน่วยความจำของแท็บ (ปิดแท็บ = หยุด) · เสร็จแล้ว server บันทึกข้อเสนอไว้กับตอนเอง
import { useSyncExternalStore } from 'react'
import { streamRequest } from '../api'
import { refreshQuota } from './quota'

// chapterId → { chapterId, label, href, startedAt, attempt, items, controller, failure }
const jobs = new Map()
const listeners = new Set()
// chapterId → (chapter) => void · หน้าที่เปิดตอนนั้นอยู่ รับผลไปแสดงทันที
const receivers = new Map()
// ข้อความแจ้งเมื่อเกลาเสร็จ/ล้ม (แสดงทุกหน้า ดู components/RefineNotice.jsx)
let notice = null

const emit = () => listeners.forEach((fn) => fn())
const update = (id, patch) => {
  const job = jobs.get(id)
  if (!job) return
  jobs.set(id, { ...job, ...patch })
  emit()
}

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const getJob = (id) => (id == null ? null : (jobs.get(id) ?? null))
export const getNotice = () => notice
export const isRunning = (id) => Boolean(jobs.get(id)?.controller)

export function setNotice(value) {
  notice = value
  emit()
}

export function receive(id, fn) {
  receivers.set(id, fn)
  return () => {
    if (receivers.get(id) === fn) receivers.delete(id)
  }
}

// model: '' = ตามโมเดลประจำเรื่อง · 'auto' = อัตโนมัติครั้งนี้ · label = ชื่อบทสำหรับข้อความแจ้ง · href = ลิงก์กลับไปดู
export async function startRefine(id, { model = '', label = '', href = '' } = {}) {
  if (!id || isRunning(id)) return
  const controller = new AbortController()
  jobs.set(id, { chapterId: id, label, href, startedAt: Date.now(), attempt: null, items: [], controller, failure: null })
  emit()
  try {
    const result = await streamRequest(
      `/chapters/${id}/refine${model ? `?model=${encodeURIComponent(model)}` : ''}`,
      {},
      // null = โมเดลก่อนหน้าขาดกลางทาง เริ่มใหม่กับโมเดลถัดไป → ล้างข้อเสนอที่ขึ้นไปแล้ว
      (chunk) => chunk === null && update(id, { items: [] }),
      controller.signal,
      (event) => {
        if (event.type === 'attempt') update(id, { attempt: event })
        else if (event.type === 'item') update(id, { items: [...(jobs.get(id)?.items ?? []), event.item] })
      }
    )
    jobs.delete(id)
    const count = result.refine.items.length
    const text = count ? `AI เสนอแก้ ${count} ย่อหน้า` : 'AI ตรวจแล้ว ไม่พบจุดที่ต้องแก้'
    const here = receivers.get(id)
    here?.(result.chapter)
    setNotice({ id: Date.now(), text: label ? `เกลา${label} เสร็จ: ${text}` : text, href: here ? '' : href })
  } catch (err) {
    if (controller.signal.aborted) {
      jobs.delete(id)
      emit()
    } else {
      update(id, { controller: null, failure: { message: err.message, modelUnavailable: err.modelUnavailable ?? null } })
      if (!receivers.has(id)) setNotice({ id: Date.now(), text: `เกลา${label || 'บท'} ไม่สำเร็จ: ${err.message}`, href })
    }
  } finally {
    refreshQuota()
  }
}

export function stopRefine(id) {
  jobs.get(id)?.controller?.abort()
}

export function clearFailure(id) {
  if (jobs.get(id)?.failure) {
    jobs.delete(id)
    emit()
  }
}

export const useRefineJob = (id) => useSyncExternalStore(subscribe, () => getJob(id))
export const useRefineNotice = () => useSyncExternalStore(subscribe, getNotice)
