// ข้อความบอกผู้ใช้ว่าตอนนี้แปลด้วยโมเดลไหน และทำไมถึงเปลี่ยนโมเดล (จาก event "attempt" ของ server)
const REASONS = {
  blocked: 'ไม่ยอมแปลเนื้อหาช่วงนี้ (ตัวกรองของ Google)',
  timeout: 'ไม่ตอบกลับนานเกินไป',
  unavailable: 'ใช้ไม่ได้ชั่วคราว (Google ไม่ว่าง)',
  quota: 'โควตาหมด',
}

// attempt = { model: { label }, previous: { label, reason } | null }
export function attemptText(attempt) {
  if (!attempt?.model) return ''
  const now = attempt.model.label
  if (!attempt.previous) return `กำลังแปลด้วย ${now}`
  const why = REASONS[attempt.previous.reason] ?? 'ใช้ไม่ได้'
  return `${attempt.previous.label} ${why} → เปลี่ยนไปแปลด้วย ${now}`
}
