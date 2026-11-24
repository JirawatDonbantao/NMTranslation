// เฟส 3.8 A / 3.10: ป้าย สรุป และตัวช่วยเรื่องข้อมูลตัวละคร (ใช้ร่วมกันหลายหน้า)
import { termInSource } from '../glossaryKinds.js'

export const WORLD_LABEL = { modern: 'โลกปัจจุบัน/อนาคต', ancient: 'โลกโบราณ/แฟนตาซี (ในฝันร้าย)' }
// ชนิดชื่อ (ตรงกับ server/src/services/characterProfile.js)
export const NAME_TYPE_LABEL = { real: 'ชื่อจริง', nick: 'ชื่อเล่น', true: 'ชื่อจริงจากมนต์', rank: 'ยศ+ชื่อ' }
export const NAME_TYPES = Object.entries(NAME_TYPE_LABEL)
export const GENDER_LABEL = { male: 'ชาย', female: 'หญิง' }

// สรุปสั้นใต้ชื่อตัวละครในตาราง เช่น "ฉัน → นาย/แก · โลกปัจจุบัน/อนาคต"
export function profileSummary(profile) {
  if (!profile) return ''
  const speech = profile.self || profile.others ? `${profile.self || '?'} → ${profile.others || '?'}` : ''
  return [speech, WORLD_LABEL[profile.world]].filter(Boolean).join(' · ')
}

// ข้อเสนอจาก AI เป็นข้อความบรรทัดเดียว
export function suggestionText(s) {
  if (s.sameAs) return `คนเดียวกับ ${s.sameAs}${s.nameType ? ` (ชื่อนี้เป็น${NAME_TYPE_LABEL[s.nameType]})` : ''}`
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
  for (const e of entries) for (const a of e.profile?.aliases ?? []) owners.set(a.name.toLowerCase(), e)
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
    if (e.profile?.aliases?.some((a) => termInSource({ source: a.name, kind: 'character' }, sourceText))) out.set(e.id, e)
  }
  return [...out.values()]
}

// ชื่อที่น่าจะเป็นคนเดียวกัน: มีชื่อนี้เป็นคำหนึ่งในชื่อ (Jet → Master Jet) และยังไม่ถูกผูกกับใคร
export function likelyAliases(entry, entries) {
  const owners = aliasOwners(entries)
  if (owners.has(entry.source.toLowerCase())) return []
  const names = [entry.source, ...(entry.profile?.aliases ?? []).map((a) => a.name)].map((n) => n.trim().toLowerCase())
  return entries.filter(
    (e) =>
      e.id !== entry.id &&
      e.kind === 'character' &&
      !owners.has(e.source.toLowerCase()) &&
      !e.profile?.aliases?.length &&
      !names.includes(e.source.toLowerCase()) &&
      names.some((n) => ` ${e.source.toLowerCase()} `.includes(` ${n} `))
  )
}

// ชนิดที่เดาให้ตอนผูก: "Master Jet" ลงท้ายด้วยชื่อที่มี = ยศ+ชื่อ (แก้ได้ในฟอร์ม)
export const guessType = (main, name) => {
  const names = [main.source, ...(main.profile?.aliases ?? []).map((a) => a.name)]
  return names.some((n) => name.toLowerCase().endsWith(` ${n.toLowerCase()}`)) ? 'rank' : ''
}

// ตัวละครคนละคนที่คำแปลไทยเหมือนกัน (คนอ่านแยกไม่ออก) → คืนชื่อต้นฉบับของคนอื่น
export function sameThaiName(entry, entries) {
  const owners = aliasOwners(entries)
  const mainOf = (e) => owners.get(e.source.toLowerCase())?.id ?? e.id
  const mine = new Set(entries.filter((e) => e.kind === 'character' && mainOf(e) === entry.id).map((e) => e.target.trim()))
  return entries.filter((e) => e.kind === 'character' && mainOf(e) !== entry.id && mine.has(e.target.trim())).map((e) => `${e.source} (${e.target})`)
}
