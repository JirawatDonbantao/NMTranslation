// เฟส 3.8 A / 3.10: ป้าย สรุป และตัวช่วยเรื่องข้อมูลตัวละคร (ใช้ร่วมกันหลายหน้า)
import { termInSource } from '../glossaryKinds.js'

export const WORLD_LABEL = { modern: 'โลกปัจจุบัน/อนาคต', ancient: 'โลกโบราณ/แฟนตาซี (ในฝันร้าย)' }
export const GENDER_LABEL = { male: 'ชาย', female: 'หญิง' }

// สรุปสั้นใต้ชื่อตัวละครในตาราง เช่น "ฉัน → นาย/แก · โลกปัจจุบัน/อนาคต"
export function profileSummary(profile) {
  if (!profile) return ''
  const speech = profile.self || profile.others ? `${profile.self || '?'} → ${profile.others || '?'}` : ''
  return [speech, WORLD_LABEL[profile.world]].filter(Boolean).join(' · ')
}

// ข้อเสนอจาก AI เป็นข้อความบรรทัดเดียว
export function suggestionText(s) {
  return [
    GENDER_LABEL[s.gender],
    WORLD_LABEL[s.world],
    s.role,
    s.self && `แทนตัว “${s.self}”`,
    s.others && `เรียกคนอื่น “${s.others}”`,
  ]
    .filter(Boolean)
    .join(' · ')
}

export const hasPronouns = (profile) => Boolean(profile?.self || profile?.others)

// source ต้นฉบับ (ตัวเล็ก) → ตัวละครหลักที่ผูกชื่อนี้เป็นชื่อเรียกอื่น
export function aliasOwners(entries) {
  const owners = new Map()
  for (const e of entries) for (const a of e.profile?.aliases ?? []) owners.set(a.toLowerCase(), e)
  return owners
}

// ตัวละครที่อยู่ในบท: ศัพท์ที่เจอในบท (terms) ยุบชื่อเรียกอื่นเข้าตัวหลัก (Sunless → ซันนี่) ไม่ซ้ำ
// sourceText = ดูชื่อเรียกอื่นที่ไม่ได้จดเป็นศัพท์ด้วย
export function chapterCharacters(terms, entries, sourceText = '') {
  const owners = aliasOwners(entries)
  const out = new Map()
  for (const t of terms) {
    if (t.kind !== 'character') continue
    const main = owners.get(t.source.toLowerCase()) ?? t
    out.set(main.id, main)
  }
  for (const e of entries) {
    if (e.profile?.aliases?.some((a) => termInSource({ source: a, kind: 'character' }, sourceText))) out.set(e.id, e)
  }
  return [...out.values()]
}

// ชื่อที่น่าจะเป็นคนเดียวกัน: มีชื่อนี้เป็นคำหนึ่งในชื่อ (Jet → Master Jet) และยังไม่ถูกผูกกับใคร
export function likelyAliases(entry, entries) {
  const owners = aliasOwners(entries)
  if (owners.has(entry.source.toLowerCase())) return []
  const name = entry.source.trim().toLowerCase()
  return entries.filter(
    (e) =>
      e.id !== entry.id &&
      e.kind === 'character' &&
      !owners.has(e.source.toLowerCase()) &&
      !e.profile?.aliases?.length &&
      e.source.toLowerCase() !== name &&
      e.source.toLowerCase().split(/\s+/).includes(name)
  )
}
