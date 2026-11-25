// จะได้ตอนไหนบ้าง (เฟส 4.2): { included, skipped (ยังไม่แปล), incomplete [{ chapter, reason }], from, to (null = ทั้งเรื่อง) }
function reasonOf(c) {
  const manual = c.manualCounts
  if (manual && manual.done < manual.total) return `แปลเองยังไม่ครบ ${manual.done}/${manual.total}`
  if (c.error) return c.error
  return c.partialCount ? `มีคำแปลค้าง ${c.partialCount} ย่อหน้า` : null
}

export function bookPlan(chapters, { scope, chapterId, from, to }) {
  let ends = { from: null, to: null }
  if (scope === 'one') ends = { from: chapterId, to: chapterId }
  if (scope === 'range') {
    // เลือกสลับหัวท้ายก็ได้
    const order = [from, to].sort((a, b) => chapters.findIndex((c) => c.id === a) - chapters.findIndex((c) => c.id === b))
    ends = { from: order[0], to: order[1] }
  }
  const at = (id) => chapters.findIndex((c) => c.id === id)
  const part = ends.from ? chapters.slice(Math.max(0, at(ends.from)), at(ends.to) + 1) : chapters
  const included = part.filter((c) => c.hasTranslation)
  return {
    ...ends,
    included,
    skipped: part.filter((c) => !c.hasTranslation),
    incomplete: included.map((chapter) => ({ chapter, reason: reasonOf(chapter) })).filter((x) => x.reason),
  }
}
