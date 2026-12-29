// จุดที่ต้องตรวจ (ตำแหน่งมาจาก server utils/issues.js) → ข้อมูลสำหรับระบายสีในย่อหน้า

// ช่วงที่ต้องระบายในย่อหน้านี้ · ช่วงที่ทับกันเหลืออันแรก (เรียงตามความสำคัญมาแล้ว) · current = { key, at } จุดที่กำลังดู
export function marksFor(issues, index, current = null) {
  const marks = []
  for (const issue of issues ?? []) {
    if (issue.quiet && current?.key !== issue.key) continue // ไม่ใช่คำเตือน ระบายเฉพาะตอนกดดู
    issue.places.forEach((p, at) => {
      if (p.index !== index || p.end <= p.start) return
      marks.push({ start: p.start, end: p.end, kind: issue.kind, label: [issue.title, issue.hint].filter(Boolean).join(' · '), active: current?.key === issue.key && current.at === at })
    })
  }
  // จุดที่กำลังดูต้องเห็นเสมอ แม้ทับกับจุดอื่น
  const kept = []
  for (const m of marks.sort((a, b) => Number(b.active) - Number(a.active))) {
    if (!kept.some((k) => m.start < k.end && m.end > k.start)) kept.push(m)
  }
  return kept.sort((a, b) => a.start - b.start)
}

// ข้อความ + ช่วง → ชิ้นๆ [{ text, mark? }] · ช่วงเกินความยาว (ข้อความเพิ่งเปลี่ยน) ถูกตัด
export function splitMarks(text, marks) {
  const out = []
  let at = 0
  for (const m of marks) {
    if (m.start < at || m.end > text.length) continue
    if (m.start > at) out.push({ text: text.slice(at, m.start) })
    out.push({ text: text.slice(m.start, m.end), mark: m })
    at = m.end
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}

// เรื่องที่เตือนในย่อหน้านี้ (ป้าย) ไม่ซ้ำชื่อ
export function issuesAt(issues, index) {
  return (issues ?? []).filter((issue) => issue.places.some((p) => p.index === index))
}

// เปลี่ยนคำของจุดที่ at ทุกจุดในบท → [{ index, before, text }] ต่อย่อหน้า · ข้อความไม่ตรงกับตำแหน่งแล้ว = null
export function swapAll(issue, at, textOf) {
  const { text: word, swap } = issue.places[at]
  const items = new Map()
  // ท้ายไปหน้า: ตำแหน่งของจุดก่อนหน้าในย่อหน้าเดียวกันไม่เลื่อน
  for (const p of issue.places.filter((x) => x.text === word).reverse()) {
    const before = items.get(p.index)?.before ?? textOf(p.index)
    const now = items.get(p.index)?.text ?? before
    if (now.slice(p.start, p.end) !== word) return null
    items.set(p.index, { index: p.index, before, text: now.slice(0, p.start) + swap + now.slice(p.end) })
  }
  return [...items.values()]
}

// จุดถัดไป/ก่อนหน้าของเรื่องนี้ วนรอบ
export const stepPlace = (issue, at, step) => (at + step + issue.places.length) % issue.places.length
