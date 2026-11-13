// ที่อยู่ server กับฟังก์ชันเรียก API กลาง (คืน data หรือโยน Error ที่มีข้อความไทยจาก server)
export const API_BASE = 'http://localhost:5000/api'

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
