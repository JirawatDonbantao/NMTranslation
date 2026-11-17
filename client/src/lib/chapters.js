// ป้ายตอนแบบสั้น: บทที่มีเลข = "บทที่ 7" · ไม่มีเลข/เลข 0 = ตอนนำ (ใช้ชื่อ)
export const hasNumber = (chapter) => Number.isInteger(chapter?.number) && chapter.number > 0

export function shortLabel(chapter) {
  if (!chapter) return ''
  return hasNumber(chapter) ? `บทที่ ${chapter.number}` : (chapter.titleTh ?? chapter.title)
}

// ช่วงตอนในคิว เช่น "บทที่ 3–5" (ทุกตอนมีเลข) ไม่งั้น "3 ตอน"
export function rangeLabel(chapters, ids) {
  const list = ids.map((id) => chapters.find((c) => c.id === id)).filter(Boolean)
  if (!list.length) return ''
  if (list.length === 1) return shortLabel(list[0])
  if (!list.every(hasNumber)) return `${list.length} ตอน`
  const numbers = list.map((c) => c.number).sort((a, b) => a - b)
  return `บทที่ ${numbers[0]}–${numbers[numbers.length - 1]}`
}
