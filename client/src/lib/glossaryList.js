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

// คำแปลไทยเหมือนกันแต่ต้นฉบับคนละคำ → Map(id → ศัพท์อื่นที่ซ้ำ)
// ไม่นับ: ต่างแค่ตัวพิมพ์/พหูพจน์ (Saint/Saints) และชื่อที่ผูกเป็นคนเดียวกันแล้ว
const stem = (source) => source.trim().toLowerCase().replace(/(?:'s|’s|s)$/, '')
export function duplicateTargets(entries) {
  const person = new Map()
  for (const e of entries) for (const a of e.profile?.aliases ?? []) person.set(a.name.toLowerCase(), e.source.toLowerCase())
  const who = (e) => person.get(e.source.toLowerCase()) ?? e.source.toLowerCase()
  const byTarget = new Map()
  for (const e of entries) {
    const key = e.target.trim()
    byTarget.set(key, [...(byTarget.get(key) ?? []), e])
  }
  const out = new Map()
  for (const group of byTarget.values()) {
    if (group.length < 2) continue
    for (const e of group) {
      const others = group.filter((o) => o !== e && stem(o.source) !== stem(e.source) && who(o) !== who(e))
      if (others.length) out.set(e.id, others)
    }
  }
  return out
}

// บรรทัดที่จะวางนำเข้า: คำต้นฉบับที่มีอยู่แล้ว (จะถูกแทนด้วยคำแปลใหม่)
export function pastedExisting(text, entries) {
  const known = new Map(entries.map((e) => [e.source, e]))
  return text
    .split('\n')
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => line.slice(0, line.indexOf('=')).trim())
    .map((source) => known.get(source))
    .filter((e, i, list) => e && list.indexOf(e) === i)
}

// ไฟล์ส่งออก (รูปแบบเดียวกับช่องวาง นำกลับเข้ามาได้): หนึ่งคำหนึ่งบรรทัด โน้ตหลายบรรทัดยุบเป็นบรรทัดเดียว
const oneLine = (text) => (text ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim()
export function glossaryText(name, entries, kindLabel = {}) {
  const lines = entries.map((e) => [`${e.source} = ${e.target}`, kindLabel[e.kind] ?? e.kind, oneLine(e.note), e.avoid ? `ห้ามใช้: ${e.avoid}` : ''].filter(Boolean).join(' | '))
  return [`# Glossary: ${oneLine(name)} (${entries.length} คำ)`, ...lines].join('\n')
}

const TERM_FIELDS = ['target', 'kind', 'note', 'avoid']
// form/alt (แปล/ทับศัพท์ + อีกแบบที่เก็บไว้ดู) อยู่ใน profile ของศัพท์ (17 ธ.ค. 2026)
export const termFormOf = (entry) => ({ ...Object.fromEntries(TERM_FIELDS.map((k) => [k, entry[k] ?? ''])), form: entry.profile?.form ?? '', alt: entry.profile?.alt ?? '' })

// ข้อมูลที่ส่งไป server: form/alt ไม่เปลี่ยน = ไม่ส่ง profile (ไม่แตะข้อมูลตัวละคร) · เปลี่ยน = ส่งเฉพาะสองช่องนี้ (profileBase)
export function termBody({ form = '', alt = '', ...rest }, entry = null) {
  const before = { form: entry?.profile?.form ?? '', alt: entry?.profile?.alt ?? '' }
  const next = { form, alt: alt.trim() }
  if (next.form === before.form && next.alt === before.alt) return rest
  return entry ? { ...rest, profile: next, profileBase: before } : { ...rest, profile: next }
}
