// จดศัพท์ใหม่ + ข้อมูลตัวละครที่ AI เสนอ (เฟส 3.10 E) จากส่วนท้ายคำตอบ ใช้ร่วมกัน: แปลทีละตอน / แปลรวด / หาศัพท์ตอนแปลเอง
// ข้อมูลตัวละครที่ AI เสนอเก็บใน profile.suggested (ยังไม่เข้า prompt) จนกว่าผู้ใช้กดใช้ · ไม่แตะช่องที่ผู้ใช้กรอกไว้แล้ว
const glossaryRepo = require('../db/glossaryRepo');
const { parseTermsJson, validateNewTerms } = require('./termExtraction');
const { normalizeSuggestion, serializeProfile, normalizeProfile, missingFields } = require('./characterProfile');

// สรรพนามที่ AI บอกต้องมีอยู่จริงในคำแปล (กัน AI แต่งขึ้นมา) · "นาย/แก" ตรวจทีละคำ
function keepUsed(value, translation) {
  return value
    .split(/\s*\/\s*/)
    .filter((w) => w && translation.includes(w))
    .join('/');
}

// ค่าที่ AI เสนอ → เฉพาะช่องที่ตรวจแล้วและตัวละครยังไม่มี · ไม่เหลืออะไร = null
function usableSuggestion(raw, translation, current) {
  const clean = normalizeSuggestion(raw);
  if (!clean) return null;
  if (translation) {
    clean.self = keepUsed(clean.self ?? '', translation);
    clean.others = keepUsed(clean.others ?? '', translation);
  }
  const empty = new Set(missingFields(current));
  return normalizeSuggestion(Object.fromEntries(Object.entries(clean).filter(([key]) => empty.has(key))));
}

// requireTarget = คำแปลของศัพท์ต้องอยู่ในคำแปลจริง (หาศัพท์ตอนแปลเอง: ย่อหน้าที่ยังไม่แปลไม่มีคำไทยให้เทียบ → false)
// คืน { newTerms: [ศัพท์ที่บันทึก], suggested: จำนวนตัวละครเดิมที่ได้ข้อเสนอ }
function collectTerms({ series, termsRaw, sourceText, translation, allEntries, requireTarget = true }) {
  const items = parseTermsJson(termsRaw);
  const rejectedSources = glossaryRepo.listRejected(series.id);
  const bySource = new Map(allEntries.map((e) => [e.source.toLowerCase(), e]));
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
  }).map((term) => {
    const suggested = term.kind === 'character' ? usableSuggestion(proposals.get(term.source.toLowerCase()), translation, null) : null;
    return { ...term, profile: serializeProfile(normalizeProfile({ suggested })) };
  });
  const newTerms = glossaryRepo.addAutoEntries(series.id, candidates);

  let suggestedCount = 0;
  for (const [source, raw] of proposals) {
    const entry = bySource.get(source);
    if (entry?.kind !== 'character' || entry.profile?.noSuggest || entry.profile?.suggested) continue;
    // ผู้ใช้อาจแก้ระหว่างรอ AI → อ่านล่าสุดก่อนเขียน
    const latest = glossaryRepo.getEntry(entry.id);
    if (!latest || latest.profile?.noSuggest || latest.profile?.suggested) continue;
    const suggested = usableSuggestion(raw, translation, latest.profile);
    if (!suggested) continue;
    glossaryRepo.setProfile(entry.id, normalizeProfile({ ...latest.profile, suggested }));
    suggestedCount += 1;
  }
  return { newTerms, suggested: suggestedCount };
}

module.exports = { collectTerms };
