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

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ต้องจับคำเดียวกับ server (services/glossary.js sourcePattern): ชื่อตัวละคร/คำที่มีตัวใหญ่ = ตรงตัวพิมพ์ · ทั้งคำ · พหูพจน์ s/es/ies และ 's
export function termPattern(entry, flags = '') {
  const word = entry.source.trim()
  const escaped = escape(word)
  if (!/^[A-Za-z0-9]/.test(word) || !/[A-Za-z0-9]$/.test(word)) return new RegExp(escaped, flags)
  const ies = /[^aeiou]y$/i.test(word) ? `|${escape(word.slice(0, -1))}ies` : ''
  const caseSensitive = entry.kind === 'character' || /[A-Z]/.test(entry.source)
  return new RegExp(`\\b(?:${escaped}(?:s|es|'s|’s)?${ies})\\b`, caseSensitive ? flags : `${flags}i`)
}

// ศัพท์นี้อยู่ในต้นฉบับไหม
export const termInSource = (entry, sourceText) => termPattern(entry).test(sourceText)
