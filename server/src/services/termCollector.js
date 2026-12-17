// จดศัพท์ใหม่ + ข้อมูลตัวละครที่ AI เสนอ (เฟส 3.10 E) จากส่วนท้ายคำตอบ ใช้ร่วมกัน: แปลทีละตอน / แปลรวด / หาศัพท์ตอนแปลเอง
// ข้อมูลตัวละครที่ AI เสนอเก็บใน profile.suggested (ยังไม่เข้า prompt) จนกว่าผู้ใช้กดใช้ · ไม่แตะช่องที่ผู้ใช้กรอกไว้แล้ว
const glossaryRepo = require('../db/glossaryRepo');
const { parseHeading } = require('../utils/chapterTitle');
const { FOREIGN } = require('../utils/pronounCheck');
const { parseTermsJson, validateNewTerms } = require('./termExtraction');
const { normalizeSuggestion, serializeProfile, normalizeProfile, missingFields, aliasNames } = require('./characterProfile');

// สรรพนามที่ AI บอกต้องมีอยู่จริงในคำแปล (กัน AI แต่งขึ้นมา) · "นาย/แก" ตรวจทีละคำ
// คำที่ขัดกับโลกของตัวละคร (คนโลกปัจจุบันพูด ข้า/เจ้า) ถูกตัด · เหลือเกิน 2 คำ = AI เหมาคำของคนอื่นมาด้วย ไม่ช่วยอะไร → ทิ้งทั้งช่อง
const MAX_PRONOUNS = 2;
function keepUsed(value, translation, world) {
  const words = [...new Set(value.split(/\s*[/,]\s*/))].filter((w) => w && (!translation || translation.includes(w)) && !(FOREIGN[world] ?? []).includes(w));
  return words.length > MAX_PRONOUNS ? '' : words.join('/');
}

// "ชื่อนี้คือคนเดียวกับ…" ใช้ได้เมื่อ: ตัวนั้นเป็นตัวละครที่รู้จัก ชื่อทั้งสองอยู่ในต้นฉบับบทนี้ และชื่อนี้ยังไม่ผูกกับใคร/ไม่มีชื่อเรียกอื่นของตัวเอง
// คืนชื่อตัวหลัก (ถ้า AI ชี้ไปที่ชื่อเรียกอื่น → ตัวหลักของมัน) หรือ ''
function resolveSameAs(source, target, entries, sourceText) {
  const want = (target ?? '').toLowerCase();
  if (!want || want === source.toLowerCase()) return '';
  const characters = entries.filter((e) => e.kind === 'character');
  const ownerOf = (name) => characters.find((e) => aliasNames(e).some((a) => a.toLowerCase() === name));
  const own = characters.find((e) => e.source.toLowerCase() === source.toLowerCase());
  if (ownerOf(source.toLowerCase()) || (own && aliasNames(own).length)) return '';
  const named = characters.find((e) => e.source.toLowerCase() === want);
  const main = ownerOf(want) ?? named;
  if (!main || main.source.toLowerCase() === source.toLowerCase()) return '';
  const inText = (name) => sourceText.toLowerCase().includes(name.toLowerCase());
  return inText(source) && inText(target) ? main.source : '';
}

// ค่าที่ AI เสนอ → เฉพาะช่องที่ตรวจแล้วและตัวละครยังไม่มี · ไม่เหลืออะไร = null
function usableSuggestion(raw, translation, current, { source, entries, sourceText, chapterNumber }) {
  const clean = normalizeSuggestion(raw);
  if (!clean) return null;
  const world = current?.world || clean.world;
  clean.self = keepUsed(clean.self ?? '', translation, world);
  clean.others = keepUsed(clean.others ?? '', translation, world);
  // ตระกูล/สังกัด: ชื่อทั้งสองต้องอยู่ในต้นฉบับบทนี้ (กัน AI เติมจากความรู้นอกเรื่อง)
  const has = (name) => Boolean(name) && sourceText.toLowerCase().includes(name.toLowerCase());
  if (!has(clean.group) || !has(source)) clean.group = '';
  // AI ยืนยันว่าอยู่ในฉากบทนี้ → เสนอเป็นบทที่ปรากฏตัวครั้งแรก (แปลรวดหลายตอน ไม่รู้ว่าตอนไหน จึงไม่เสนอ)
  clean.firstChapter = raw.present === true ? chapterNumber : null;
  const sameAs = resolveSameAs(source, clean.sameAs, entries, sourceText);
  if (sameAs) return normalizeSuggestion({ sameAs, nameType: clean.nameType }); // ผูกชื่อ: ข้อมูลอื่นใช้ของตัวหลัก
  const empty = new Set(missingFields(current));
  return normalizeSuggestion(Object.fromEntries(Object.entries(clean).filter(([key]) => empty.has(key))));
}

// single = ต้นฉบับเป็นตอนเดียว (แปลรวด = false)
// requireTarget = คำแปลของศัพท์ต้องอยู่ในคำแปลจริง (หาศัพท์ตอนแปลเอง: ย่อหน้าที่ยังไม่แปลไม่มีคำไทยให้เทียบ → false)
// คืน { newTerms: [ศัพท์ที่บันทึก], suggested: จำนวนตัวละครเดิมที่ได้ข้อเสนอ }
async function collectTerms({ series, termsRaw, sourceText, translation, allEntries, requireTarget = true, single = true }) {
  if (!(await glossaryRepo.getSeries(series.id))) return { newTerms: [], suggested: 0 }; // เรื่องถูกลบระหว่างรอ AI
  const items = parseTermsJson(termsRaw);
  const chapterNumber = single ? parseHeading(sourceText.split(/\r?\n/).find((l) => l.trim())?.trim() ?? '')?.number ?? null : null;
  const rejectedSources = await glossaryRepo.listRejected(series.id);
  const bySource = new Map(allEntries.map((e) => [e.source.toLowerCase(), e]));
  const owned = new Set(allEntries.flatMap(aliasNames).map((n) => n.toLowerCase()));
  const proposals = new Map();
  for (const item of items) {
    const source = typeof item?.source === 'string' ? item.source.trim().toLowerCase() : '';
    if (source && item.profile && !proposals.has(source)) proposals.set(source, item.profile);
  }

  const candidates = validateNewTerms(items, {
    sourceText,
    translation,
    existingSources: allEntries.map((e) => e.source),
    rejectedSources,
    requireTarget,
    knownEntries: allEntries,
  }).map(({ form, ...term }) => {
    const suggested = term.kind === 'character' ? usableSuggestion(proposals.get(term.source.toLowerCase()), translation, null, { source: term.source, entries: allEntries, sourceText, chapterNumber }) : null;
    return { ...term, profile: serializeProfile(normalizeProfile({ suggested, form })) };
  });
  const newTerms = await glossaryRepo.addAutoEntries(series.id, candidates);

  let suggestedCount = 0;
  for (const [source, raw] of proposals) {
    const entry = bySource.get(source);
    if (entry?.kind !== 'character' || owned.has(source) || entry.profile?.noSuggest || entry.profile?.suggested) continue;
    // ผู้ใช้อาจแก้ระหว่างรอ AI → อ่านล่าสุดก่อนเขียน
    const latest = await glossaryRepo.getEntry(entry.id);
    if (!latest || latest.profile?.noSuggest || latest.profile?.suggested) continue;
    const suggested = usableSuggestion(raw, translation, latest.profile, { source: latest.source, entries: allEntries, sourceText, chapterNumber });
    if (!suggested) continue;
    await glossaryRepo.setProfile(entry.id, normalizeProfile({ ...latest.profile, suggested }));
    suggestedCount += 1;
  }
  return { newTerms, suggested: suggestedCount };
}

module.exports = { collectTerms, keepUsed };
