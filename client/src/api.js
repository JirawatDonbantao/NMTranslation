// ที่อยู่ server กับฟังก์ชันเรียก API กลาง (คืน data หรือโยน Error ที่มีข้อความไทยจาก server)
export const API_BASE = 'http://localhost:5000/api'

// แปลแบบทยอยรับ: server ส่ง NDJSON (บรรทัดละหนึ่ง JSON) มาเรื่อยๆ
// เรียก onChunk(ข้อความที่มาเพิ่ม) ระหว่างทาง แล้วคืนผลลัพธ์สุดท้าย (event "done") หรือโยน Error
// signal (AbortSignal) = กดยกเลิกแล้วตัดการเชื่อมต่อ → server หยุดคำขอที่ส่งไป Gemini ด้วย
export async function streamTranslate(body, onChunk, signal) {
  const response = await fetch(`${API_BASE}/translate/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.error || `เกิดข้อผิดพลาด (${response.status})`)
  }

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
      if (event.type === 'chunk') onChunk(event.text)
      else if (event.type === 'done') return event
      else if (event.type === 'error') throw new Error(event.error)
    }
    if (done) break
  }
  throw new Error('การเชื่อมต่อขาดก่อนแปลเสร็จ')
}

export async function apiRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(API_BASE + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok) {
    const error = new Error(data?.error || `เกิดข้อผิดพลาด (${response.status})`)
    error.details = data?.details
    throw error
  }
  return data
}
