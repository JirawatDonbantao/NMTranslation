// กดหยุดแล้ว server ต้องใช้เวลาเก็บย่อหน้าที่ครบ (AI จริงช้ากว่าการโหลดรายการ) → รอจนตอนเลิก "กำลังแปล" ก่อนโหลดสถานะ
// getStatus() = สถานะล่าสุดจาก server · คืน true = จบแล้ว, false = รอจนครบเวลาหรือเลิกรอ
export async function waitSettled(getStatus, { tries = 40, delayMs = 400, isCancelled = () => false } = {}) {
  for (let i = 0; i < tries && !isCancelled(); i++) {
    const status = await getStatus().catch(() => null) // ถามไม่ได้ชั่วคราว = ลองใหม่
    if (status && status !== 'translating') return true
    await new Promise((resolve) => setTimeout(resolve, delayMs))
  }
  return false
}
