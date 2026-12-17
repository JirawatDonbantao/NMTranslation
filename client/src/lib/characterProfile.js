// เฟส 3.8 A / 3.10: ป้าย สรุป และตัวช่วยเรื่องข้อมูลตัวละคร (ใช้ร่วมกันหลายหน้า)
import { termInSource } from '../glossaryKinds.js'

export const WORLD_LABEL = { modern: 'โลกปัจจุบัน/อนาคต', ancient: 'โลกโบราณ/แฟนตาซี' }
// ชนิดชื่อ (ตรงกับ server/src/services/characterProfile.js)
export const NAME_TYPE_LABEL = { real: 'ชื่อจริง', nick: 'ชื่อเล่น', true: 'ชื่อจริงจากมนต์', rank: 'ยศ+ชื่อ' }
export const NAME_TYPES = Object.entries(NAME_TYPE_LABEL)
export const GENDER_LABEL = { male: 'ชาย', female: 'หญิง' }
// 17 ธ.ค. 2026: คำไทยเป็นแบบแปลความหมาย หรือทับศัพท์ (ตรงกับ FORMS ใน server)
export const FORM_LABEL = { translate: 'แปล', transliterate: 'ทับศัพท์' }

// คำไทยของชื่อเรียกอื่น: ที่กรอกเอง > การ์ดตัวละครที่สะกดเหมือนกัน > '' (ตรงกับ aliasThai ใน server)
export function aliasThai(alias, entries) {
  if (alias.target) return alias.target
  const name = alias.name.toLowerCase()
  return entries.find((e) => e.kind === 'character' && e.source.toLowerCase() === name)?.target ?? ''
}

// ศัพท์ประเภทอื่นที่สะกดเหมือนชื่อนี้ (Saint = นักบุญ ระดับ) → ชื่อนี้ควรมีคำไทยของตัวเอง
export const clashingTerm = (name, entries) => entries.find((e) => e.kind !== 'character' && e.source.toLowerCase() === name.trim().toLowerCase())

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
    s.group && `ตระกูล/สังกัด ${s.group}`,
    s.firstChapter && `ปรากฏตัวบทที่ ${s.firstChapter}`,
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

// ตระกูล/สังกัดของตัวละคร → ข้อความแสดง (คำแปลจากคลังศัพท์ ถ้ามี)
export function groupLabels(profile, entries) {
  const byName = new Map(entries.map((e) => [e.source.toLowerCase(), e]))
  return (profile?.groups ?? []).map((name) => {
    const target = byName.get(name.toLowerCase())?.target
    return { name, label: target ? `${target} (${name})` : name }
  })
}

// ---------- มีผลตั้งแต่บทที่ (ตรงกับ server/src/services/characterProfile.js) ----------
export function profileAt(entry, number) {
  const p = entry.profile
  if (number === null || number === undefined || !p) return entry
  const known = (from) => !from || from <= number
  const aliases = (p.aliases ?? []).filter((a) => known(a.from))
  const groups = (p.groups ?? []).filter((g) => known(p.groupFrom?.[g.toLowerCase()]))
  if (aliases.length === (p.aliases ?? []).length && groups.length === (p.groups ?? []).length) return entry
  return { ...entry, profile: { ...p, aliases, groups } }
}

// ของที่ยังซ่อนอยู่ ณ บทนี้ → { count, next: บทที่จะเริ่มแสดง } หรือ null
export function hiddenAt(entry, number) {
  const p = entry.profile ?? {}
  const froms = [...(p.aliases ?? []).map((a) => a.from), ...Object.values(p.groupFrom ?? {})].filter((from) => from > number)
  return froms.length ? { count: froms.length, next: Math.min(...froms) } : null
}

// บทที่ตอนนี้อยู่: เลขของตัวเอง · ตอนไม่มีเลข = บทก่อนหน้าที่มีเลข · ตอนนำ = 0 (chapters เรียงตามลำดับ)
export function numberAt(chapters, id) {
  let number = 0
  for (const c of chapters) {
    if (c.number != null) number = c.number
    if (c.id === id) return number
  }
  return number
}

// ตระกูล/สังกัดทั้งหมดที่รู้แล้ว: จากตัวละคร + ศัพท์ประเภทตระกูล → [{ key, name, entry, members }] คนเยอะก่อน
export function groupsOf(people, entries, latest) {
  const bySource = new Map(entries.map((e) => [e.source.toLowerCase(), e]))
  const groups = new Map()
  const ensure = (name) => {
    const key = name.toLowerCase()
    if (!groups.has(key)) groups.set(key, { key, name: bySource.get(key)?.source ?? name, entry: bySource.get(key) ?? null, members: [] })
    return groups.get(key)
  }
  for (const c of people) for (const g of profileAt(c, latest).profile?.groups ?? []) ensure(g).members.push(c)
  for (const e of entries) if (e.kind === 'group') ensure(e.source)
  return [...groups.values()].sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name))
}
