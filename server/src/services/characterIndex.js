// เฟส 3.10 B: ตัวละครแต่ละตัวเจอในบทไหนบ้าง (ชื่อหลัก + ชื่อเรียกอื่น) · คิดจากต้นฉบับ ไม่เก็บลงฐานข้อมูล
// จำผลไว้ในหน่วยความจำ คิดใหม่เมื่อจำนวนตอน/ตัวละคร/ชื่อเรียกอื่น เปลี่ยน
const chapterRepo = require('../db/chapterRepo');
const glossaryRepo = require('../db/glossaryRepo');
const { appearsIn } = require('./glossary');
const { aliasNames } = require('./characterProfile');

const cache = new Map(); // seriesId → { key, stats }

function characterStats(seriesId) {
  const characters = glossaryRepo.listEntries(seriesId).filter((e) => e.kind === 'character');
  const hashes = chapterRepo.listHashes(seriesId);
  const key = JSON.stringify([hashes.length, hashes.at(-1) ?? '', chapterRepo.listNumbers(seriesId).length, characters.map((e) => [e.id, e.source, aliasNames(e)])]);
  const saved = cache.get(seriesId);
  if (saved?.key === key) return saved.stats;

  const stats = new Map(characters.map((e) => [e.id, { chapterCount: 0, firstNumber: null, firstChapterId: null }]));
  for (const chapter of chapterRepo.listSources(seriesId)) {
    for (const entry of characters) {
      if (!appearsIn(chapter.sourceText, entry)) continue;
      const s = stats.get(entry.id);
      s.chapterCount += 1;
      if (s.firstChapterId === null) Object.assign(s, { firstChapterId: chapter.id, firstNumber: chapter.number });
    }
  }
  cache.set(seriesId, { key, stats });
  return stats;
}

// รายการตัวละคร (ศัพท์ประเภทตัวละคร) + สถิติ · aliasOf = เป็นชื่อเรียกอื่นของใคร (id) หรือ null
function listCharacters(seriesId) {
  const entries = glossaryRepo.listEntries(seriesId);
  const stats = characterStats(seriesId);
  const owner = new Map();
  for (const e of entries) for (const a of aliasNames(e)) owner.set(a.toLowerCase(), e.id);
  return entries
    .filter((e) => e.kind === 'character')
    .map((e) => ({ ...e, ...stats.get(e.id), aliasOf: owner.get(e.source.toLowerCase()) ?? null }));
}

module.exports = { listCharacters };
