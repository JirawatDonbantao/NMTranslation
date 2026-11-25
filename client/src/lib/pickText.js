// ลากเลือกคำเพื่อเพิ่มศัพท์ · ฟังก์ชันล้วน ทดสอบใน server/test/clientLists.test.js
export const MAX_PICK = 80
export const MAX_STYLE = 40 // สำนวนยาวสุด (server/src/services/styleRules.js)
const WORD = /[A-Za-z0-9'’-]/

// อังกฤษ: ขยายให้ครบคำ (ลากขาดครึ่งคำบ่อย) แล้วตัดเครื่องหมายหัวท้าย · ไทย: ตัดเว้นวรรค/เครื่องหมายหัวท้าย
// คืนข้อความ หรือ '' ถ้าใช้เป็นศัพท์ไม่ได้ (ว่าง/ยาวเกิน)
export function pickedText(full, start, end, side) {
  let [from, to] = [Math.max(0, start), Math.min(full.length, end)]
  // ปลายที่ลากเลยไปโดนเว้นวรรค ไม่ใช่การเลือกคำถัดไป
  while (from < to && !/[\p{L}\p{N}]/u.test(full[from])) from += 1
  while (to > from && !/[\p{L}\p{M}\p{N}]/u.test(full[to - 1])) to -= 1
  if (from >= to) return ''
  if (side === 'source') {
    while (from > 0 && WORD.test(full[from - 1])) from -= 1
    while (to < full.length && WORD.test(full[to])) to += 1
  }
  let text = full.slice(from, to).replace(/\s+/g, ' ').trim()
  if (side === 'source') {
    const possessive = text.replace(/['’]s$/, '')
    text = possessive.replace(/^['’-]+|['’-]+$/g, '')
  }
  return text && text.length <= MAX_PICK ? text : ''
}

// คำอังกฤษในประโยค (ให้แตะเลือกเมื่อลากคำไทย) → [{ text, start, end }]
export const sentenceWords = (sentence) => [...sentence.matchAll(/[A-Za-z0-9][A-Za-z0-9'’-]*/g)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }))

// ศัพท์ที่มีอยู่แล้ว: ตรงตัวก่อน แล้วไม่สนตัวพิมพ์ แล้วพหูพจน์ง่ายๆ
export function findTerm(entries, source) {
  const s = source.trim()
  if (!s) return null
  const lower = s.toLowerCase()
  return (
    entries.find((e) => e.source === s) ??
    entries.find((e) => e.source.toLowerCase() === lower) ??
    entries.find((e) => `${e.source.toLowerCase()}s` === lower || `${e.source.toLowerCase()}es` === lower) ??
    null
  )
}
