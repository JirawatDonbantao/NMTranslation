// ที่อยู่ server กับฟังก์ชันเรียก API กลาง (คืน data หรือโยน Error ที่มีข้อความไทยจาก server)
// ค่าเริ่มต้น /api = ผ่าน proxy ของ Vite (เปิดจากมือถือได้) · ตอน deploy ตั้ง VITE_API_BASE เป็นที่อยู่ server จริง
import { accessToken, authEnabled } from './lib/auth'
import { createWaker, looksAsleep } from './lib/wakeRetry'

export const API_BASE = import.meta.env.VITE_API_BASE || '/api'

async function readError(response) {
  const data = await response.json().catch(() => null)
  // ไม่ใช่ JSON = ตัวกลาง (Render/Cloudflare) ตอบแทน server เช่น 502 ตอน server ล่ม/กำลังตื่น → บอกทางไปต่อ (ตรวจก่อน 4.8)
  const fallback = response.status >= 500 ? `server ขัดข้องชั่วคราว (${response.status}) รอสักครู่แล้วลองใหม่` : `เกิดข้อผิดพลาด (${response.status}) ลองรีเฟรชหน้าแล้วทำใหม่`
  const error = new Error(data?.error || fallback)
  error.status = response.status
  error.details = data?.details
  error.code = data?.code
  return error
}

// server บนเว็บ (Render แผนฟรี) หลับเมื่อว่าง ~15 นาที คำขอแรกหลังตื่นรอ 30–60 วิ
// คำขอไหนรอเกิน 4 วิ → ถาม /health · health ก็ช้า = server กำลังตื่น → แจ้งในหน้าเว็บ (event nmt:waking)
const wakingBy = new Set() // 'slow' = ตอบช้า · 'down' = ตัวกลางตอบแทน กำลังรอลองใหม่
export const isWaking = () => wakingBy.size > 0
const setWaking = (why, value) => {
  const before = isWaking()
  if (value) wakingBy.add(why)
  else wakingBy.delete(why)
  if (before !== isWaking()) window.dispatchEvent(new CustomEvent('nmt:waking', { detail: isWaking() }))
}
const waker = createWaker({
  probe: async () => (await fetch(`${API_BASE}/health`)).ok,
  onChange: (value) => setWaking('down', value),
})
// ลองใหม่เองเฉพาะ GET (อ่านซ้ำไม่มีผลข้างเคียง) บนเว็บ และเครื่องต่อเน็ตอยู่ · คำขอแก้ข้อมูลไม่ส่งซ้ำ กันทำสองครั้ง
const canRetry = (init) => authEnabled && (init.method ?? 'GET') === 'GET' && !init.signal?.aborted && navigator.onLine !== false
function watchSlow() {
  const timer = setTimeout(() => {
    const shown = setTimeout(() => setWaking('slow', true), 2000)
    fetch(`${API_BASE}/health`)
      .catch(() => {})
      .finally(() => {
        clearTimeout(shown)
        setWaking('slow', false)
      })
  }, 4000)
  return () => clearTimeout(timer)
}

// ความจำคำตอบ GET ล่าสุด (4.9 เปลี่ยนหน้าเร็ว): หน้าเปิดซ้ำโชว์ของเดิมทันทีแล้วโหลดใหม่เบื้องหลัง
// อยู่ในหน่วยความจำของแท็บนี้เท่านั้น (รีเฟรช/ออกจากระบบ = หาย) · มีคำขอแก้ข้อมูล (ไม่ใช่ GET) = ล้างทั้งหมด กันของเก่าค้าง
const MAX_CACHED = 80
const cache = new Map()
export const peek = (path) => cache.get(path)
const remember = (path, data) => {
  cache.delete(path)
  cache.set(path, data)
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value)
}
export const forgetCache = () => cache.clear()

async function send(path, init = {}) {
  if (init.method && init.method !== 'GET') cache.clear()
  const attempt = async () => {
    const token = await accessToken()
    const headers = token ? { ...init.headers, Authorization: `Bearer ${token}` } : init.headers
    const done = watchSlow()
    try {
      return await fetch(API_BASE + path, { ...init, headers })
    } finally {
      done()
    }
  }
  let response
  try {
    response = await attempt().catch((error) => {
      if (error.name === 'AbortError' || !canRetry(init)) throw error
    })
    if (looksAsleep(response) && canRetry(init)) {
      await waker.wait()
      response = await attempt()
    }
  } catch (error) {
    if (error.name === 'AbortError') throw error
    // บนเว็บผู้ใช้เปิด server เองไม่ได้ → ให้ตรวจเน็ต · ในเครื่อง = ลืมเปิด server
    throw new Error(authEnabled ? 'เชื่อมต่อ server ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่' : 'เชื่อมต่อ server ไม่ได้ (เปิด server อยู่ไหม?)', { cause: error })
  }
  // หมดอายุ/ถูกระงับ/ยังไม่เป็นสมาชิก → ให้หน้าเว็บตรวจบัญชีใหม่
  if (response.status === 401 || response.status === 403) cache.clear()
  if ((response.status === 401 || response.status === 403) && path !== '/me') window.dispatchEvent(new CustomEvent('nmt:account'))
  return response
}

// รับผลแบบทยอย: server ส่ง NDJSON (บรรทัดละหนึ่ง JSON) มาเรื่อยๆ
// เรียก onChunk(ข้อความที่มาเพิ่ม) ระหว่างทาง แล้วคืนผลลัพธ์สุดท้าย (event "done") หรือโยน Error
// onChunk(null) = เริ่มใหม่กับโมเดลถัดไป (ตัวก่อนถูกบล็อกกลางทาง) → ล้างข้อความที่แสดงไปแล้ว
// signal (AbortSignal) = กดยกเลิกแล้วตัดการเชื่อมต่อ → server หยุดคำขอที่ส่งไป Gemini ด้วย
// onEvent(event): event อื่นที่ไม่ใช่คำแปล เช่น { type: 'attempt', model, previous } (server เริ่มลองโมเดลใหม่)
export async function streamRequest(path, body, onChunk, signal, onEvent) {
  const response = await send(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal,
  })
  if (!response.ok) throw await readError(response)

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    // ตัดเป็นบรรทัด บรรทัดสุดท้ายอาจยังมาไม่ครบ เก็บไว้รอรอบหน้า
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.type === 'chunk') onChunk?.(event.text)
      else if (event.type === 'restart') onChunk?.(null)
      else if (event.type === 'attempt' || event.type === 'part' || event.type === 'resume' || event.type === 'item') onEvent?.(event)
      else if (event.type === 'done') return event
      // partial = { count, total } มีคำแปลค้างเก็บไว้ · modelUnavailable = โมเดลที่เลือกไว้ใช้ไม่ได้ตอนนี้
      else if (event.type === 'error')
        throw Object.assign(new Error(event.error), { partial: event.partial, modelUnavailable: event.modelUnavailable, needsKey: event.needsKey })
    }
    if (done) break
  }
  throw new Error('การเชื่อมต่อขาดก่อนแปลเสร็จ ลองใหม่อีกครั้ง')
}

export const streamTranslate = (body, onChunk, signal, onEvent) => streamRequest('/translate/stream', body, onChunk, signal, onEvent)

// force = แปลใหม่ข้ามแคช · resume = แปลต่อจากคำแปลค้าง (skip = ข้ามย่อหน้าที่ติดบล็อก) · model = 'auto' | id โมเดล (ไม่ส่ง = ตามเรื่อง)
export const translateChapterStream = (id, { force = false, resume = false, skip = false, model = '' } = {}, onChunk, signal, onEvent) => {
  const query = new URLSearchParams()
  if (force) query.set('force', '1')
  if (resume) query.set('resume', '1')
  if (skip) query.set('skip', '1')
  if (model) query.set('model', model)
  const qs = query.toString()
  return streamRequest(`/chapters/${id}/translate/stream${qs ? `?${qs}` : ''}`, {}, onChunk, signal, onEvent)
}

// ไฟล์จาก server → { blob, headers }
export async function apiBlob(path, signal) {
  const response = await send(path, { signal })
  if (!response.ok) throw await readError(response)
  return { blob: await response.blob(), headers: response.headers }
}

export async function apiRequest(path, { method = 'GET', body } = {}) {
  const response = await send(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw await readError(response)
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (method === 'GET') remember(path, data)
  return data
}

// โหลดล่วงหน้าเก็บไว้ในความจำ (เช่น ตอนถัดไปของห้องอ่าน) · พลาดก็ไม่เป็นไร
export function prefetch(path) {
  if (cache.has(path)) return
  apiRequest(path).catch(() => {})
}
