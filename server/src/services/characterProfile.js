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
const MAX_ALIASES = 12;
const MAX_GROUPS = 5;
// ชนิดชื่อ ('' = ไม่ระบุ) · real ชื่อจริง · nick ชื่อเล่น · true ชื่อจริงที่มนต์มอบให้ (True Name) · rank ยศ+ชื่อ
const NAME_TYPES = ['real', 'nick', 'true', 'rank'];
const NAME_TYPE_PROMPT = { real: 'real name', nick: 'nickname', true: 'True Name', rank: 'rank + name' };
const nameType = (value) => (NAME_TYPES.includes(value) ? value : '');
// 17 ธ.ค. 2026: คำไทยเป็นแบบแปลความหมาย หรือทับศัพท์ (ถอดเสียง) ('' = ไม่ระบุ) · ใช้กับศัพท์ทุกประเภทและชื่อเรียกอื่น
const FORMS = ['translate', 'transliterate'];
const nameForm = (value) => (FORMS.includes(value) ? value : '');

// เลขบทที่เริ่มมีผล (1 ขึ้นไป) หรือ null = ตั้งแต่ต้น
const fromChapter = (value) => (Number.isInteger(value) && value > 0 ? value : null);

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// รับค่าจากหน้าเว็บ/JSON → object ที่สะอาด หรือ null ถ้าไม่มีอะไรเลย
// { gender, world, role, self, others, special: [{ to, use }], firstChapter, nameType: ชนิดของชื่อหลัก, aliases: [{ name: ชื่อต้นฉบับอื่นของคนเดียวกัน, type }] }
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
  const mainType = nameType(input.nameType);
  if (mainType) profile.nameType = mainType;
  // ตระกูล/สังกัด: ชื่อต้นฉบับของศัพท์ (คำแปลดูจากคลังศัพท์ เปลี่ยนชื่อที่เดียว) · ไม่มี = ไม่มีคีย์นี้
  const groups = normalizeGroups(input.groups);
  if (groups.length) profile.groups = groups;
  // รู้สังกัดนี้ตั้งแต่บทไหน { ชื่อสังกัดตัวเล็ก: เลขบท } · ไม่ตั้ง = รู้ตั้งแต่ต้น
  const groupFrom = Object.fromEntries(
    groups.map((g) => [g.toLowerCase(), fromChapter(input.groupFrom?.[g.toLowerCase()])]).filter(([, n]) => n !== null)
  );
  if (Object.keys(groupFrom).length) profile.groupFrom = groupFrom;
  // เฟส 3.10 E: ข้อเสนอจาก AI รอผู้ใช้กดใช้/ทิ้ง (ไม่เข้า prompt) · noSuggest = ผู้ใช้ทิ้งแล้ว ไม่ต้องเสนออีก
  const suggested = normalizeSuggestion(input.suggested);
  if (suggested) profile.suggested = suggested;
  if (input.noSuggest === true) profile.noSuggest = true;
  // ชื่อที่ผู้ใช้ตอบว่า "ไม่ใช่คนเดียวกัน" (ไม่ถามซ้ำ)
  const notSame = (Array.isArray(input.notSame) ? input.notSame : []).map((n) => text(n, 60)).filter(Boolean).slice(0, 50);
  if (notSame.length) profile.notSame = [...new Set(notSame)];
  // 17 ธ.ค. 2026: คำไทยที่ใช้ (target) เป็นแบบแปลหรือทับศัพท์ + อีกแบบที่เก็บไว้ดู (ไม่เข้า prompt) · ไม่ตั้ง = ไม่มีคีย์
  const form = nameForm(input.form);
  if (form) profile.form = form;
  const alt = text(input.alt, 100);
  if (alt) profile.alt = alt;
  const empty =
    !profile.gender && !profile.world && !profile.role && !profile.self && !profile.others && !profile.special.length && profile.firstChapter === null &&
    !aliases.length && !groups.length && !mainType && !suggested && !profile.noSuggest && !profile.notSame && !form && !alt;
  return empty ? null : profile;
}

const SUGGEST_FIELDS = ['gender', 'world', 'role', 'self', 'others', 'firstChapter', 'group'];

// ข้อเสนอจาก AI: เฉพาะช่องที่รู้จักและมีค่า · ไม่มีเลย = null
function normalizeSuggestion(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out = {
    gender: GENDERS.includes(input.gender) ? input.gender : '',
    world: WORLDS.includes(input.world) ? input.world : '',
    role: text(input.role, 80),
    self: text(input.self, 40),
    others: text(input.others, 60),
    sameAs: text(input.sameAs, 60), // ชื่อนี้เป็นของตัวละครไหน (ชื่อต้นฉบับ)
    nameType: nameType(input.nameType),
    firstChapter: Number.isInteger(input.firstChapter) && input.firstChapter > 0 ? input.firstChapter : null, // ปรากฏตัวในบทนี้
    group: text(input.group, 60), // ตระกูล/สังกัด (ชื่อต้นฉบับ)
    why: text(input.why, 200), // หลักฐานให้ผู้ใช้ดู (ผลสำรวจ) ไม่เข้าข้อมูลตัวละคร
  };
  if (!out.sameAs) delete out.nameType;
  const filled = Object.entries(out).filter(([, value]) => value);
  return filled.some(([key]) => key !== 'why') ? Object.fromEntries(filled) : null;
}

// ช่องที่ตัวละครยังไม่มีข้อมูล
const missingFields = (profile) => SUGGEST_FIELDS.filter((key) => {
  if (key === 'firstChapter') return profile?.firstChapter == null;
  if (key === 'group') return !profile?.groups?.length;
  return !profile?.[key];
});

// กดใช้ข้อเสนอ: เติมเฉพาะช่องว่าง ช่องที่ผู้ใช้กรอกไว้ไม่ถูกทับ
function applySuggestion(profile) {
  const { suggested, ...rest } = profile;
  const filled = { ...rest };
  if (suggested?.group && !rest.groups?.length) filled.groups = [suggested.group];
  for (const key of missingFields(rest)) if (suggested?.[key]) filled[key] = suggested[key];
  return normalizeProfile(filled);
}

// ตัวละครในบทที่ยังไม่มีสรรพนาม (และยังไม่มีข้อเสนอค้าง/ผู้ใช้ไม่ได้ปิด) → ขอให้ AI เสนอ · จำกัดไม่ให้ prompt ยาว
const MAX_WANTED = 8;
function wantedProfiles(entries) {
  const owned = new Set(entries.flatMap(aliasNames).map((n) => n.toLowerCase())); // ชื่อเรียกอื่นใช้ข้อมูลของตัวหลัก
  return entries
    .filter((e) => e.kind === 'character' && !e.viaAlias && !owned.has(e.source.toLowerCase()) && !e.profile?.self && !e.profile?.others && !e.profile?.suggested && !e.profile?.noSuggest)
    .map((e) => e.source)
    .slice(0, MAX_WANTED);
}

function normalizeGroups(input) {
  const seen = new Set();
  return (Array.isArray(input) ? input : [])
    .map((g) => text(g, 60))
    .filter((g) => g && !seen.has(g.toLowerCase()) && seen.add(g.toLowerCase()))
    .slice(0, MAX_GROUPS);
}

const withFrom = (alias, from) => (fromChapter(from) === null ? alias : { ...alias, from });

// คำไทยของชื่อนี้เอง (เช่น Saint = เซนต์ ขณะที่ศัพท์ Saint = นักบุญ) + แปล/ทับศัพท์ · ไม่กรอก = ไม่มีคีย์ (ใช้คำไทยจากการ์ดที่สะกดเหมือนกันแบบเดิม)
function aliasThaiFields(a) {
  const out = {};
  const target = text(a?.target, 100);
  if (target) out.target = target;
  const form = nameForm(a?.form);
  if (form) out.form = form;
  return out;
}

function normalizeAliases(input) {
  const seen = new Set();
  return (Array.isArray(input) ? input : [])
    .map((a) => (typeof a === 'string' ? { name: text(a, 60), type: '' } : withFrom({ name: text(a?.name, 60), type: nameType(a?.type), ...aliasThaiFields(a) }, a?.from)))
    .filter((a) => a.name && !seen.has(a.name.toLowerCase()) && seen.add(a.name.toLowerCase()))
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
  const facts = [GENDER_PROMPT[p.gender], WORLD_PROMPT[p.world], p.role, p.groups?.length && `member of ${p.groups.join(', ')}`].filter(Boolean);
  const speech = [
    p.self && `calls self: ${p.self}`,
    p.others && `calls others: ${p.others}`,
    ...p.special.map((s) => `to ${s.to}: ${s.use}`),
  ].filter(Boolean);
  if (!facts.length && !speech.length) return null;
  const withType = (name, type) => (type ? `${name} [${NAME_TYPE_PROMPT[type]}]` : name);
  const also = p.aliases?.length ? `, same person as ${p.aliases.map((a) => withType(a.name, a.type) + (a.target ? ` = ${a.target}` : '')).join(', ')}` : '';
  return `- ${entry.target} (${withType(entry.source, p.nameType)}${also}): ${[...facts, ...speech].join(' · ')}`;
}

// กันสปอยล์: ตัดชื่ออื่น/สังกัดที่ยังไม่รู้ ณ บทนี้ · number null = ไม่รู้บท (ไม่ตัด) · ไม่มีอะไรต้องตัด = คืนตัวเดิม
function profileAt(entry, number) {
  const p = entry.profile;
  if (number === null || number === undefined || !p) return entry;
  const known = (from) => !from || from <= number;
  const aliases = (p.aliases ?? []).filter((a) => known(a.from));
  const groups = (p.groups ?? []).filter((g) => known(p.groupFrom?.[g.toLowerCase()]));
  if (aliases.length === (p.aliases ?? []).length && groups.length === (p.groups ?? []).length) return entry;
  const profile = { ...p };
  if (aliases.length) profile.aliases = aliases;
  else delete profile.aliases;
  if (groups.length) profile.groups = groups;
  else delete profile.groups;
  return { ...entry, profile };
}
const entriesAt = (entries, number) => entries.map((e) => profileAt(e, number));

const aliasNames = (entry) => (entry.profile?.aliases ?? []).map((a) => a.name);

// คำไทยของชื่อเรียกอื่น: ที่ผู้ใช้กรอกเอง > การ์ดตัวละครที่สะกดเหมือนกัน > '' (ไม่รู้)
// ศัพท์ประเภทอื่นที่สะกดเหมือนกัน (Saint = นักบุญ ระดับ) ไม่ใช่ชื่อของคนนี้ (17 ธ.ค. 2026: ตัวตรวจสรรพนามนับ "นักบุญ" เป็นนักบุญหิน)
function aliasThai(alias, entries) {
  if (alias.target) return alias.target;
  const name = alias.name.toLowerCase();
  return entries.find((e) => e.kind === 'character' && e.source.toLowerCase() === name)?.target ?? '';
}
// ชื่อที่สะกดเหมือนศัพท์ประเภทอื่น (ระดับ/สังกัด/คำในโลก) → ดูจากต้นฉบับอย่างเดียวไม่รู้ว่าหมายถึงคนนี้ไหม (ตัวลำดับนับบท/หาคู่ชื่อไม่นับ)
const clashingNames = (entries) => new Set(entries.filter((e) => e.kind !== 'character').map((e) => e.source.toLowerCase()));

// แก้เฉพาะช่องที่ผู้ใช้เปลี่ยน (risks.md ข้อ 24): base = ข้อมูลตอนเปิดฟอร์ม · mine = ที่ส่งมา · current = ในฐานข้อมูลตอนนี้
// ช่องที่ไม่ได้แก้ใช้ค่าล่าสุด (เช่น AI เพิ่งเสนอ / ผู้ใช้เพิ่งทิ้งข้อเสนอในอีกหน้า) ไม่เอาค่าเก่าจากฟอร์มไปทับ
function mergeProfile(base, mine, current) {
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const out = { ...(current ?? {}) };
  for (const key of new Set([...Object.keys(base ?? {}), ...Object.keys(mine)])) {
    if (!same(mine[key], base?.[key])) out[key] = mine[key];
  }
  return out;
}

module.exports = { NAME_TYPE_PROMPT, FORMS, aliasThai, clashingNames, mergeProfile, MAX_ALIASES, entriesAt, profileAt, aliasNames, GENDERS, WORLDS, normalizeSuggestion, missingFields, applySuggestion, wantedProfiles, normalizeProfile, parseProfile, serializeProfile, profilePromptLine };
