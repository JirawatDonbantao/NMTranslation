// งานที่ควรทำต่อในห้องสมุด (โหมดนักแปล) เรียงจากด่วน → ไม่ด่วน · ฟังก์ชันล้วน ทดสอบใน server/test/clientLists.test.js
export function libraryTasks(series) {
  const tasks = []
  for (const s of series) {
    const waiting = s.chapterCount - s.doneCount - s.failedCount - (s.queuedCount ?? 0)
    const add = (rank, count, title, action, href) => count > 0 && tasks.push({ key: `${s.id}:${rank}`, rank, series: s, title, action, href })
    add(1, s.failedCount, `แปลไม่สำเร็จ ${s.failedCount} ตอน`, 'ดูสาเหตุ', `#/s/${s.id}?show=problem`)
    add(2, s.warnCount ?? 0, `ย่อหน้าไม่ตรงต้นฉบับ ${s.warnCount} ตอน`, 'ดูตอน', `#/s/${s.id}?show=problem`)
    add(3, s.flagCount ?? 0, `แจ้งว่าแปลแปลก ${s.flagCount} จุด`, 'ตรวจคำแปล', `#/s/${s.id}/desk`)
    add(4, s.trialCount, `ศัพท์รอตรวจ ${s.trialCount} คำ`, 'ตรวจศัพท์', `#/s/${s.id}/glossary?status=trial`)
    add(5, s.queuedCount ?? 0, `อยู่ในคิวแปล ${s.queuedCount} ตอน`, 'ดูคิว', `#/s/${s.id}`)
    add(6, waiting, `ยังไม่แปล ${waiting} ตอน`, 'เลือกตอน', `#/s/${s.id}?show=todo`)
    if (s.chapterCount === 0) add(7, 1, 'ยังไม่มีตอน', 'เพิ่มตอน', `#/s/${s.id}/add`)
  }
  return tasks.sort((a, b) => a.rank - b.rank)
}
