// ประเภทศัพท์ใน Glossary (ค่าที่เก็บในฐานข้อมูล, ชื่อที่แสดง) ใช้ร่วมกันหลายคอมโพเนนต์
export const KIND_OPTIONS = [
  ['term', 'ศัพท์'],
  ['character', 'ตัวละคร'],
  ['group', 'ตระกูล/องค์กร'],
  ['place', 'สถานที่'],
  ['skill', 'ทักษะ'],
  ['item', 'ไอเทม'],
  ['other', 'อื่นๆ'],
]

export const KIND_LABEL = Object.fromEntries(KIND_OPTIONS)

// สถานะของศัพท์ (ระบบตรวจอัตโนมัติ):
//   รอตรวจ (trial) = ระบบจดจากการแปล ยังไม่มีคนตรวจ · ยืนยันแล้ว = ผ่านการตรวจแล้ว · ของคุณ = ผู้ใช้ใส่/แก้/ยืนยันเอง
export function glossaryStatus(entry) {
  if (entry.origin === 'manual') return { key: 'mine', label: 'ของคุณ', className: 'bg-brand-soft text-brand' }
  if (entry.status === 'confirmed') return { key: 'confirmed', label: 'ยืนยันแล้ว', className: 'bg-translator-soft text-text' }
  return { key: 'trial', label: 'รอตรวจ', className: 'bg-accent-soft text-text' }
}

// ศัพท์นี้อยู่ในต้นฉบับไหม (ตรงกับฝั่ง server: ชื่อตัวละคร/คำที่มีตัวใหญ่ = เทียบตรงตัวพิมพ์ · คำเล็ก = ไม่สนตัวพิมพ์ · ทั้งคำ)
export function termInSource(entry, sourceText) {
  const escaped = entry.source.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const caseSensitive = entry.kind === 'character' || /[A-Z]/.test(entry.source)
  return new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, caseSensitive ? '' : 'i').test(sourceText)
}
