// ฟอนต์อ่าน 7 แบบ เก็บในเว็บเอง (public/fonts, fonts.css) ไม่มีเน็ตก็ใช้ได้ · ทุกตัวเป็น SIL OFL 1.1 ใส่ในแอปได้
// ค่าเริ่มต้น = มีหัว เส้นเรียบ (แบบที่เว็บนิยายไทยใช้) · glyph = ความสูงพยัญชนะต่อขนาดฟอนต์ ที่วัดจากไฟล์จริง
export const READING_FONTS = [
  { id: 'sarabun', name: 'Sarabun', look: 'มีหัว เส้นเรียบ', fallback: 'sans-serif', glyph: 0.59 },
  { id: 'bai-jamjuree', name: 'Bai Jamjuree', look: 'มีหัว เหลี่ยมมน ทันสมัย', fallback: 'sans-serif', glyph: 0.56 },
  { id: 'mali', name: 'Mali', look: 'ลายมือ กว้าง โปร่ง', fallback: 'cursive', glyph: 0.605 },
  { id: 'noto-looped', name: 'Noto Sans Thai Looped', look: 'มีหัว โปร่ง ชัดบนจอ', fallback: 'sans-serif', glyph: 0.57 },
  { id: 'trirong', name: 'Trirong', look: 'มีหัว แบบหนังสือ', fallback: 'serif', glyph: 0.56 },
  { id: 'noto-serif', name: 'Noto Serif Thai', look: 'เส้นหนาบาง ร่วมสมัย', fallback: 'serif', glyph: 0.56 },
  { id: 'anuphan', name: 'Anuphan', look: 'ไม่มีหัว สมัยใหม่', fallback: 'sans-serif', glyph: 0.585 },
]

const LEGACY = { serif: 'noto-serif', sans: 'sarabun' } // ค่าที่ผู้ใช้เก็บไว้ก่อนมี 5 แบบ · ไม่รู้จัก = แบบแรก

export const fontOf = (id) => READING_FONTS.find((f) => f.id === (LEGACY[id] ?? id)) ?? READING_FONTS[0]
export const familyOf = (font) => `"${font.name}", "Noto Sans Thai", ${font.fallback}`
// ขนาดที่ใช้จริง: ปรับให้ตัวหนังสือโตเท่ากันทุกฟอนต์ (เลขที่ผู้ใช้เห็น = ขนาดของ Sarabun)
export const sizeOf = (font, size) => Math.round(size * (READING_FONTS[0].glyph / font.glyph) * 10) / 10
export const WEIGHTS = { light: 300, normal: 400 }
// ตัวก่อนหน้า/ถัดไป วนรอบ
export const stepFont = (id, step) => {
  const at = READING_FONTS.indexOf(fontOf(id))
  return READING_FONTS[(at + step + READING_FONTS.length) % READING_FONTS.length]
}

// จบเมื่อฟอนต์พร้อมใช้ (โหลดไม่ได้ก็จบ ใช้ฟอนต์สำรองต่อ)
export const loadFont = (font, weight = 400) => document.fonts.load(`${weight} 18px "${font.name}"`, 'กขฉัน abc').catch(() => {})
