// ที่อยู่ server กับฟังก์ชันเรียก API กลาง (คืน data หรือโยน Error ที่มีข้อความไทยจาก server)
// ค่าเริ่มต้น /api = ผ่าน proxy ของ Vite (เปิดจากมือถือได้) · ตอน deploy ตั้ง VITE_API_BASE เป็นที่อยู่ server จริง
export const API_BASE = import.meta.env.VITE_API_BASE || '/api'

async function readError(response) {
  const data = await response.json().catch(() => null)
  const error = new Error(data?.error || `เกิดข้อผิดพลาด (${response.status})`)
  error.status = response.status
  error.details = data?.details
  return error
}

async function send(path, init) {
  try {
    return await fetch(API_BASE + path, init)
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error('เชื่อมต่อ server ไม่ได้ (เปิด server อยู่ไหม?)', { cause: error })
  }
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
      else if (event.type === 'attempt') onEvent?.(event)
      else if (event.type === 'done') return event
      else if (event.type === 'error') throw new Error(event.error)
    }
    if (done) break
  }
  throw new Error('การเชื่อมต่อขาดก่อนแปลเสร็จ')
}

export const streamTranslate = (body, onChunk, signal, onEvent) => streamRequest('/translate/stream', body, onChunk, signal, onEvent)

export const translateChapterStream = (id, { force = false } = {}, onChunk, signal, onEvent) =>
  streamRequest(`/chapters/${id}/translate/stream${force ? '?force=1' : ''}`, {}, onChunk, signal, onEvent)

export async function apiRequest(path, { method = 'GET', body } = {}) {
  const response = await send(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw await readError(response)
  const text = await response.text()
  return text ? JSON.parse(text) : null
}
