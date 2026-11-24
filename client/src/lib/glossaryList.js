// คลังศัพท์ใหญ่ (เฟส 3.9 D): กรองสถานะ + ประเภท + ค้นหา + แบ่งหน้า · ฟังก์ชันล้วน ทดสอบใน server/test/clientLists.test.js
import { glossaryStatus } from '../glossaryKinds.js'

export const GLOSSARY_PAGE_SIZE = 100

export function filterEntries(entries, { status = 'all', kind = 'all', query = '' } = {}) {
  const q = query.trim().toLowerCase()
  return entries.filter(
    (e) =>
      (status === 'all' || glossaryStatus(e).key === status) &&
      (kind === 'all' || e.kind === kind) &&
      (!q || [e.source, e.target, e.note, e.avoid].some((text) => text?.toLowerCase().includes(q)))
  )
}

export const countBy = (entries, keyOf) =>
  entries.reduce((acc, e) => {
    const key = keyOf(e)
    acc[key] = (acc[key] ?? 0) + 1
    return acc
  }, {})

// หน้าเริ่มที่ 1 · หน้าที่เกินจำนวนจริง (ลบ/กรองจนเหลือน้อย) ถูกดึงกลับมาหน้าสุดท้าย
export function paginate(list, page, size = GLOSSARY_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(list.length / size))
  const current = Math.min(Math.max(1, page), pages)
  const start = (current - 1) * size
  return { page: current, pages, from: list.length ? start + 1 : 0, to: Math.min(start + size, list.length), items: list.slice(start, start + size) }
}

export const trialCount = (entries) => entries.filter((e) => glossaryStatus(e).key === 'trial').length
