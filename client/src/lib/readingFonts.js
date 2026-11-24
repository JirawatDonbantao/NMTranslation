// ฟอนต์อ่าน 5 แบบ (Google Fonts) · โหลดเฉพาะตัวที่ใช้ · โหลดไม่ได้ (ไม่มีเน็ต) = ใช้ฟอนต์สำรองของเครื่อง อ่านต่อได้
export const READING_FONTS = [
  { id: 'noto-serif', name: 'Noto Serif Thai', look: 'หนังสือร่วมสมัย', fallback: 'serif' },
  { id: 'trirong', name: 'Trirong', look: 'วรรณกรรม มีหัว มีเชิง', fallback: 'serif' },
  { id: 'sarabun', name: 'Sarabun', look: 'เอกสาร มีหัว เส้นเรียบ', fallback: 'sans-serif' },
  { id: 'anuphan', name: 'Anuphan', look: 'สมัยใหม่ ไม่มีหัว', fallback: 'sans-serif' },
  { id: 'mali', name: 'Mali', look: 'ลายมือ อบอุ่น', fallback: 'cursive' },
]

const LEGACY = { serif: 'noto-serif', sans: 'sarabun' } // ค่าที่ผู้ใช้เก็บไว้ก่อนมี 5 แบบ

export const fontOf = (id) => READING_FONTS.find((f) => f.id === (LEGACY[id] ?? id)) ?? READING_FONTS[0]
export const familyOf = (font) => `"${font.name}", "Noto Sans Thai", ${font.fallback}`
// ตัวก่อนหน้า/ถัดไป วนรอบ
export const stepFont = (id, step) => {
  const at = READING_FONTS.indexOf(fontOf(id))
  return READING_FONTS[(at + step + READING_FONTS.length) % READING_FONTS.length]
}

const loading = new Map()
// คืน promise ที่จบเมื่อฟอนต์พร้อมใช้ (หรือโหลดไม่ได้/เกิน 3 วิ ก็จบ ไม่ค้าง)
export function loadFont(font) {
  if (!loading.has(font.id)) {
    const sheet = new Promise((resolve, reject) => {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = `https://fonts.googleapis.com/css2?family=${font.name.replace(/ /g, '+')}:wght@400;600&display=swap`
      link.onload = resolve
      link.onerror = () => {
        link.remove()
        reject(new Error('โหลดฟอนต์ไม่ได้'))
      }
      document.head.append(link)
    })
    const ready = sheet.then(() => document.fonts.load(`18px "${font.name}"`, 'กขฉัน abc'))
    const timeout = new Promise((resolve) => setTimeout(resolve, 3000))
    loading.set(
      font.id,
      Promise.race([ready, timeout]).catch(() => loading.delete(font.id)) // ลองใหม่ได้ครั้งหน้า
    )
  }
  return loading.get(font.id) ?? Promise.resolve()
}
