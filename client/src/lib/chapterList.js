// รายการตอนยาวๆ (เฟส 3.9 C): กรอง ค้นหา แบ่งช่วงละ 50 ไปบทที่ เลือกเข้าคิว · ฟังก์ชันล้วน ทดสอบใน server/test/clientLists.test.js
import { hasNumber } from './chapters.js'

export const GROUP_SIZE = 50
export const INTRO_KEY = 'intro'

const manualPending = (c) => Boolean(c.manualCounts && c.manualCounts.done < c.manualCounts.total)
const hasProblem = (c) => c.status === 'failed' || Boolean(c.error) || (!c.hasTranslation && c.partialCount > 0)

// ลำดับ = ลำดับปุ่มกรอง · test(ตอน) = อยู่ในตัวกรองนี้ไหม
export const CHAPTER_FILTERS = [
  { key: 'all', label: 'ทั้งหมด', test: () => true },
  { key: 'todo', label: 'ยังไม่แปล', test: (c) => !c.hasTranslation },
  { key: 'done', label: 'แปลแล้ว', test: (c) => Boolean(c.hasTranslation) && !manualPending(c) },
  { key: 'manual', label: 'แปลเองค้าง', test: manualPending },
  { key: 'flag', label: 'มีแจ้ง', test: (c) => c.flagCount > 0 },
  { key: 'problem', label: 'มีปัญหา', test: hasProblem },
]

export function countFilters(chapters) {
  return Object.fromEntries(CHAPTER_FILTERS.map(({ key, test }) => [key, chapters.filter(test).length]))
}

// ค้นชื่อไทย/ต้นฉบับ (ไม่สนตัวพิมพ์) · พิมพ์เลขล้วน = เลขบทที่ขึ้นต้นด้วยเลขนั้น หรือชื่อที่มีเลขนั้น
export function matchesQuery(chapter, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (/^\d+$/.test(q) && hasNumber(chapter) && String(chapter.number).startsWith(q)) return true
  return [chapter.titleTh, chapter.title].some((t) => t?.toLowerCase().includes(q))
}

export function filterChapters(chapters, { filter = 'all', query = '' } = {}) {
  const test = CHAPTER_FILTERS.find((f) => f.key === filter)?.test ?? (() => true)
  return chapters.filter((c) => test(c) && matchesQuery(c, query))
}

// id ตอน → ช่วง · ตอนไม่มีเลข/เลข 0: อยู่ก่อนบทแรก = "ตอนนำ" · แทรกกลางเรื่อง = ช่วงเดียวกับบทก่อนหน้า
// คิดจากรายการเต็มเสมอ (กรองแล้วตอนไม่ย้ายช่วง)
export function groupKeys(chapters, size = GROUP_SIZE) {
  const keys = new Map()
  let current = INTRO_KEY
  for (const c of chapters) {
    if (hasNumber(c)) current = String(Math.floor((c.number - 1) / size) * size + 1)
    keys.set(c.id, current)
  }
  return keys
}

// คืน [{ key, label, chapters }] เฉพาะช่วงที่มีตอน (visible = รายการหลังกรอง)
export function groupChapters(all, visible = all, size = GROUP_SIZE) {
  const keys = groupKeys(all, size)
  const groups = new Map()
  for (const c of visible) {
    const key = keys.get(c.id) ?? INTRO_KEY
    if (!groups.has(key)) {
      const start = Number(key)
      groups.set(key, { key, label: key === INTRO_KEY ? 'ตอนนำ' : `บทที่ ${start}–${start + size - 1}`, chapters: [] })
    }
    groups.get(key).chapters.push(c)
  }
  return [...groups.values()]
}

// "ไปบทที่ N": เจอ = { chapter } · ไม่เจอ = { error, nearest } (บทที่ใกล้ที่สุดให้กดไปแทน)
export function findByNumber(chapters, input) {
  const text = String(input).trim()
  if (!/^\d+$/.test(text)) return { error: 'ใส่เลขบทเป็นตัวเลข' }
  const number = Number(text)
  const chapter = chapters.find((c) => c.number === number)
  if (chapter) return { chapter }
  const numbered = chapters.filter(hasNumber)
  if (!numbered.length) return { error: 'เรื่องนี้ยังไม่มีบทที่มีเลข' }
  const nearest = numbered.reduce((best, c) => (Math.abs(c.number - number) < Math.abs(best.number - number) ? c : best))
  return { error: `ไม่มีบทที่ ${number}`, nearest }
}

// ตอนที่เลือกเข้าคิวได้ (ตอนที่แปลเองต้องสั่งรวมทีละตอน จึงไม่อยู่ในการเลือกหลายตอน)
export const canQueue = (c) => !c.hasTranslation && !c.manual && ['draft', 'failed'].includes(c.status)
