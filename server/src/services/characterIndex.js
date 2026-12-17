// เฟส 3.10: ตัวละครเจอในบทไหน · พูดถึงครั้งแรก · ปรากฏตัวครั้งแรก (เดา) · คู่ชื่อที่น่าจะเป็นคนเดียวกัน
// กันสปอยล์: ดูเฉพาะตอนที่แปลแล้ว
// คิดจากต้นฉบับล้วน (0 คำขอ) ไม่เก็บลงฐานข้อมูล · จำผลในหน่วยความจำ คิดใหม่เมื่อตอน/ตัวละคร/ชื่อที่ผูก/โน้ต เปลี่ยน
const chapterRepo = require('../db/chapterRepo');
const glossaryRepo = require('../db/glossaryRepo');
const { parseHeading } = require('../utils/chapterTitle');
const { aliasNames, clashingNames, entriesAt } = require('./characterProfile');

const statsCache = new Map(); // seriesId → { key, stats }
const mergeCache = new Map();

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// clash = ชื่อที่สะกดเหมือนศัพท์ประเภทอื่น (Saint = ระดับ) ไม่นับเป็นชื่อของคนนี้ (17 ธ.ค. 2026: นักบุญหินถูกนับทุกบทที่มีนักบุญคนอื่น)
const namesOf = (entry, clash = new Set()) => [entry.source, ...aliasNames(entry).filter((n) => !clash.has(n.toLowerCase()))];
// ชื่อยาวก่อน ("Changing Star" ก่อน "Star") · ตรงตัวพิมพ์ ทั้งคำ
const namePattern = (names) => `(?<![A-Za-z])(?:${[...names].sort((a, b) => b.length - a.length).map(escape).join('|')})(?![A-Za-z])`;

// กริยาที่คนในฉากทำ (พูด/ขยับ) — ชื่อ + กริยานี้นอกคำพูด = น่าจะอยู่ในฉากจริง ไม่ใช่แค่ถูกพูดถึง
const ACTIONS =
  'said|asked|replied|answered|smiled|nodded|turned|looked|walked|stood|shook|sighed|whispered|shouted|laughed|frowned|spoke|grinned|raised|stepped|stared|glanced|opened|moved|sat|ran|paused|shrugged|blinked|continued|stopped|pointed|leaned|grabbed|hesitated|muttered|yelled|rushed|jumped|froze|gritted|clenched|pulled|pushed|lowered|lifted|approached|bowed|coughed|cried|screamed';
const SPEECH = /["“][^"”]*["”]/g;

const excerptOf = (line, at) => {
  const start = Math.max(0, at - 60);
  return `${start > 0 ? '…' : ''}${line.slice(start, at + 110).trim()}${line.length > at + 110 ? '…' : ''}`;
};

// เนื้อเรื่องเป็นบรรทัด (ตัดบรรทัดชื่อตอน: ชื่อในชื่อตอนไม่นับว่าถูกพูดถึง)
function bodyLines(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length && parseHeading(lines[0]) ? lines.slice(1) : lines;
}

async function keyOf(seriesId, entries) {
  const hashes = await chapterRepo.listHashes(seriesId);
  return JSON.stringify([hashes, await chapterRepo.listNumbers(seriesId), await chapterRepo.listTranslatedIds(seriesId), entries.map((e) => [e.id, e.source, e.kind, e.kind === 'character' ? [e.note, e.profile?.aliases, e.profile?.notSame] : 0])]);
}

async function cached(cache, seriesId, key, compute) {
  const saved = cache.get(seriesId);
  if (saved?.key === key) return saved.value;
  const value = await compute();
  cache.set(seriesId, { key, value });
  return value;
}

async function computeStats(seriesId, characters, clash) {
  const people = characters.map((entry) => {
    const pattern = namePattern(namesOf(entry, clash));
    return {
      names: namesOf(entry, clash),
      mention: new RegExp(pattern),
      action: new RegExp(`${pattern}(?:\\s+(?:\\w+ly|just|then|also|suddenly|simply))?\\s+(?:${ACTIONS})\\b|\\b(?:said|asked|replied|answered|whispered|shouted)\\s+${pattern}`),
      stats: { chapterCount: 0, firstNumber: null, firstChapterId: null, mention: null, appearance: null },
      id: entry.id,
    };
  });
  for (const chapter of await chapterRepo.listTranslatedSources(seriesId)) {
    let lines = null;
    for (const person of people) {
      if (!person.names.some((n) => chapter.sourceText.includes(n))) continue;
      lines ??= bodyLines(chapter.sourceText);
      const line = lines.find((l) => person.mention.test(l));
      if (!line) continue;
      const { stats } = person;
      stats.chapterCount += 1;
      if (!stats.mention) {
        Object.assign(stats, { firstChapterId: chapter.id, firstNumber: chapter.number });
        stats.mention = { chapterId: chapter.id, number: chapter.number, excerpt: excerptOf(line, person.mention.exec(line).index) };
      }
      if (!stats.appearance) {
        // ตัดคำพูดออกก่อน: "Rain said so" ในปากคนอื่นไม่นับ
        const acting = lines.find((l) => person.action.test(l.replace(SPEECH, ' ')));
        if (acting) stats.appearance = { chapterId: chapter.id, number: chapter.number, excerpt: excerptOf(acting, person.mention.exec(acting)?.index ?? 0) };
      }
    }
  }
  return new Map(people.map((x) => [x.id, x.stats]));
}

// รายการตัวละคร (ศัพท์ประเภทตัวละคร) + สถิติ · aliasOf = เป็นชื่อเรียกอื่นของใคร (id) หรือ null
// mention = พูดถึงครั้งแรก · appearance = ปรากฏตัวครั้งแรกที่ระบบเดา (null = ยังไม่เจอว่าอยู่ในฉาก) · ผู้ใช้ยืนยันเก็บใน profile.firstChapter
async function listCharacters(seriesId) {
  const entries = await glossaryRepo.listEntries(seriesId);
  // ชื่ออื่นที่ยังไม่ถึงบทที่รู้ = ยังเป็นคนละการ์ด
  const known = entriesAt(entries, await chapterRepo.latestTranslated(seriesId));
  const characters = entries.filter((e) => e.kind === 'character');
  const stats = await cached(statsCache, seriesId, await keyOf(seriesId, entries), () => computeStats(seriesId, known.filter((e) => e.kind === 'character'), clashingNames(entries)));
  const owner = new Map();
  for (const e of known) for (const a of aliasNames(e)) owner.set(a.toLowerCase(), e.id);
  return characters.map((e) => ({ ...e, ...stats.get(e.id), aliasOf: owner.get(e.source.toLowerCase()) ?? null }));
}

// ---------- คู่ชื่อที่น่าจะเป็นคนเดียวกัน ----------
const typeFromNote = (note) => {
  if (/True Name|ชื่อจริง[^·,]{0,20}มน|มน(?:ต์)?[^·,]{0,20}มอบ/i.test(note)) return 'true';
  if (/ชื่อจริง|ชื่อเต็ม|real name|full name/i.test(note)) return 'real';
  if (/ชื่อเล่น|nickname/i.test(note)) return 'nick';
  return '';
};
const NAME_NOTE = /ชื่อ|True Name|คนเดียว|คำเรียก|การเรียก|nickname|real name|also known/i;

// โน้ตของชื่อหนึ่งเอ่ยถึงอีกชื่อไหม · "ที่ซันนี่ตั้ง/เรียก" = ซันนี่เป็นคนตั้งชื่อ ไม่ใช่เจ้าของชื่อ
function noteMentions(note, other) {
  return [other.source, other.target].some((name) => {
    if (name.trim().length < 3) return false;
    for (let at = note.indexOf(name); at !== -1; at = note.indexOf(name, at + name.length)) {
      const before = note.slice(Math.max(0, at - 4), at);
      const after = note.slice(at + name.length);
      if (!/ที่\s*$/.test(before) && !/^[A-Za-z]/.test(after)) return true;
    }
    return false;
  });
}

// คืน [{ mainId, aliasId, type, reasons: [{ kind: 'rank'|'note'|'text', text, number }] }] · แรงสุดก่อน
async function computeMerges(seriesId, entries) {
  const list = await listCharacters(seriesId);
  const people = list.filter((c) => c.aliasOf === null);
  const ranks = new Set(entries.filter((e) => !['character', 'group'].includes(e.kind)).map((e) => e.source.toLowerCase()));
  const clash = clashingNames(entries);
  const pairs = new Map();
  const add = (a, b, type, reason) => {
    if (a.id === b.id) return;
    // ผูกไว้แล้วแต่ยังไม่ถึงบทที่รู้ → ไม่ถามซ้ำ (ถามแล้วเท่ากับสปอยล์)
    const linked = (x, y) => aliasNames(x).some((n) => n.toLowerCase() === y.source.toLowerCase());
    if (linked(a, b) || linked(b, a)) return;
    const refused = (x, y) => (x.profile?.notSame ?? []).some((n) => n.toLowerCase() === y.source.toLowerCase());
    if (refused(a, b) || refused(b, a)) return;
    // ชื่อหลัก = ชื่อที่มีคนผูกอยู่แล้ว หรือเจอบ่อยกว่า
    const rankOf = (x) => [aliasNames(x).length ? 1 : 0, x.chapterCount];
    const [ra, rb] = [rankOf(a), rankOf(b)];
    const [main, alias] = ra[0] !== rb[0] ? (ra[0] > rb[0] ? [a, b] : [b, a]) : ra[1] >= rb[1] ? [a, b] : [b, a];
    const key = `${main.id}:${alias.id}`;
    const pair = pairs.get(key) ?? { mainId: main.id, aliasId: alias.id, type: '', reasons: [] };
    // ชนิดบอกถึงชื่อที่ถูกผูก: ถ้าเหตุผลพูดถึงชื่อหลักแทน ไม่เดาชนิด
    if (!pair.type && type && type.of === alias.id) pair.type = type.value;
    if (!pair.reasons.some((r) => r.kind === reason.kind)) pair.reasons.push(reason);
    pairs.set(key, pair);
  };

  for (const b of people) {
    const lower = b.source.toLowerCase();
    for (const a of people) {
      if (a.id === b.id) continue;
      for (const name of namesOf(a, clash)) {
        const n = name.toLowerCase();
        if (lower.endsWith(` ${n}`)) {
          const isRank = ranks.has(lower.slice(0, -n.length - 1).trim());
          add(a, b, isRank ? { of: b.id, value: 'rank' } : null, { kind: 'rank', text: `${b.source} มีชื่อ ${name} อยู่`, number: null });
        }
      }
      if (b.note && NAME_NOTE.test(b.note) && noteMentions(b.note, a)) {
        add(a, b, { of: b.id, value: typeFromNote(b.note) }, { kind: 'note', text: `โน้ตของ ${b.target}: ${b.note.slice(0, 120)}`, number: null });
      }
    }
  }

  // เขียนติดกันในต้นฉบับ: "Changing Star Nephis" · "Hero… Auro of the Nine" · Nephis and her True Name, "Changing Star"
  const byName = new Map(people.flatMap((e) => namesOf(e, clash).map((n) => [n, e])));
  if (byName.size > 1) {
    const any = namePattern([...byName.keys()]);
    const touch = new RegExp(`(${any})(?:\\s|\\s?(?:…|\\.\\.\\.)\\s?|,?\\s(?:also known as|known as|whose real name was|or rather)\\s["“]?)(${any})`, 'g');
    const trueName = new RegExp(`(${any})[^.!?]{0,40}True Name[^.!?A-Z]{0,12}(${any})`, 'g');
    for (const chapter of await chapterRepo.listTranslatedSources(seriesId)) {
      for (const line of bodyLines(chapter.sourceText)) {
        for (const [re, isTrue] of [[touch, false], [trueName, true]]) {
          for (const m of line.matchAll(re)) {
            const a = byName.get(m[1]);
            const b = byName.get(m[2]);
            if (a && b) add(a, b, isTrue ? { of: b.id, value: 'true' } : null, { kind: 'text', text: excerptOf(line, m.index), number: chapter.number });
          }
        }
      }
    }
  }
  return [...pairs.values()].sort((x, y) => y.reasons.length - x.reasons.length);
}

async function mergeSuggestions(seriesId) {
  const entries = await glossaryRepo.listEntries(seriesId);
  return cached(mergeCache, seriesId, await keyOf(seriesId, entries), () => computeMerges(seriesId, entries));
}

module.exports = { listCharacters, mergeSuggestions };
