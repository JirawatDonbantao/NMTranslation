// รอ server ที่กำลังตื่น (Render แผนฟรีหลับเมื่อว่าง ~15 นาที) แล้วให้ผู้เรียกลองใหม่ · ฟังก์ชันล้วน ใช้ใน api.js

// ตัวกลางตอบแทน server (502/503/504 ที่ไม่ใช่ JSON) หรือ fetch ล้ม (หน้า 502 ไม่มีหัว CORS เบราว์เซอร์จึงไม่บอกรหัส)
export function looksAsleep(response) {
  if (!response) return true
  return [502, 503, 504].includes(response.status) && !(response.headers.get('Content-Type') ?? '').includes('json')
}

// wait() → true = ตื่นแล้ว, false = รอครบเวลาแล้วยังไม่ตอบ · เรียกพร้อมกันกี่คำขอก็ถาม server ชุดเดียว
export function createWaker({ probe, onChange = () => {}, every = 3000, limit = 90_000, now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let waiting = null
  const run = async () => {
    onChange(true)
    try {
      const end = now() + limit
      while (now() < end) {
        await sleep(every)
        if (await probe().catch(() => false)) return true
      }
      return false
    } finally {
      waiting = null
      onChange(false)
    }
  }
  return { wait: () => (waiting ??= run()) }
}
