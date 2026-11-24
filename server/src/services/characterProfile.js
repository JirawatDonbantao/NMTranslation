// เฟส 3.8 ก้อน A: ข้อมูลตัวละครแบบมีช่อง (แทนโน้ตข้อความอิสระ) — แก้ปัญหาซ้ำซากเรื่องสรรพนามที่ต้นเหตุ
// เก็บเป็น JSON ใน glossary_entries.profile (เฉพาะประเภท "ตัวละคร") · ไม่แตะฐานข้อมูล ทดสอบ offline ได้
const GENDERS = ['male', 'female'];
const WORLDS = ['modern', 'ancient'];
const WORLD_PROMPT = {
  modern: 'from the modern/future world (keeps modern pronouns even inside an ancient or fantasy setting)',
  ancient: 'native of the ancient/fantasy world (uses old-style pronouns)',
};
const GENDER_PROMPT = { male: 'male', female: 'female' };
const MAX_SPECIAL = 8;
const MAX_ALIASES = 8;

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// รับค่าจากหน้าเว็บ/JSON → object ที่สะอาด หรือ null ถ้าไม่มีอะไรเลย
// { gender, world, role, self, others, special: [{ to, use }], firstChapter, aliases: [ชื่อต้นฉบับอื่นของคนเดียวกัน] }
function normalizeProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const profile = {
    gender: GENDERS.includes(input.gender) ? input.gender : '',
    world: WORLDS.includes(input.world) ? input.world : '',
    role: text(input.role, 80),
    self: text(input.self, 40),
    others: text(input.others, 60),
    special: (Array.isArray(input.special) ? input.special : [])
      .map((s) => ({ to: text(s?.to, 40), use: text(s?.use, 40) }))
      .filter((s) => s.to && s.use)
      .slice(0, MAX_SPECIAL),
    firstChapter: Number.isInteger(input.firstChapter) && input.firstChapter >= 0 ? input.firstChapter : null,
  };
  // เฟส 3.10 A: ชื่อเรียกอื่น (Sunless = Sunny) เก็บในช่องเดิม ไม่เพิ่มคอลัมน์ · ไม่มี = ไม่มีคีย์นี้ (ข้อมูลเดิมหน้าตาเหมือนเดิม)
  const aliases = normalizeAliases(input.aliases);
  if (aliases.length) profile.aliases = aliases;
  const empty =
    !profile.gender && !profile.world && !profile.role && !profile.self && !profile.others && !profile.special.length && profile.firstChapter === null && !aliases.length;
  return empty ? null : profile;
}

function normalizeAliases(input) {
  const seen = new Set();
  return (Array.isArray(input) ? input : [])
    .map((a) => text(a, 60))
    .filter((a) => a && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()))
    .slice(0, MAX_ALIASES);
}

function parseProfile(raw) {
  if (!raw) return null;
  try {
    return normalizeProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

const serializeProfile = (profile) => (profile ? JSON.stringify(profile) : '');

// บรรทัดตารางเสียงตัวละครใน prompt · ไม่มีข้อมูลสรรพนามเลย = null (ไม่ใส่บรรทัด)
function profilePromptLine(entry) {
  const p = entry.profile;
  if (!p) return null;
  const facts = [GENDER_PROMPT[p.gender], WORLD_PROMPT[p.world], p.role].filter(Boolean);
  const speech = [
    p.self && `calls self: ${p.self}`,
    p.others && `calls others: ${p.others}`,
    ...p.special.map((s) => `to ${s.to}: ${s.use}`),
  ].filter(Boolean);
  if (!facts.length && !speech.length) return null;
  const also = p.aliases?.length ? `, also called ${p.aliases.join(', ')}` : '';
  return `- ${entry.target} (${entry.source}${also}): ${[...facts, ...speech].join(' · ')}`;
}

module.exports = { GENDERS, WORLDS, normalizeProfile, parseProfile, serializeProfile, profilePromptLine };
