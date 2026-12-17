// Logic ของ Glossary ที่ไม่ต้องแตะฐานข้อมูล (ทดสอบแบบ offline ได้)
const { profilePromptLine, aliasNames, NAME_TYPE_PROMPT } = require('./characterProfile');
const { rulePrompt } = require('./pronounRule');

const KINDS = ['character', 'group', 'term', 'place', 'skill', 'item', 'other'];
const KIND_LABELS = {
  character: 'ตัวละคร',
  group: 'ตระกูล/องค์กร',
  term: 'ศัพท์',
  place: 'สถานที่',
  skill: 'ทักษะ',
  item: 'ไอเทม',
  other: 'อื่นๆ',
};

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ศัพท์อังกฤษต้องเจอแบบ "ทั้งคำ" (Echo ต้องไม่ไปจับ Echoes ผิดๆ ... แต่ควรจับพหูพจน์ง่ายๆ ได้)
// เลยยอมให้ต่อท้ายด้วย s / es / 's ได้ ไม่สนตัวพิมพ์เล็กใหญ่
// ศัพท์ที่ไม่ใช่ตัวอักษรละติน (ญี่ปุ่น/เกาหลี) ไม่มีช่องว่างระหว่างคำ ใช้การหาแบบมีอยู่ในข้อความธรรมดา
// ชื่อตัวละครเทียบแบบตรงตัวพิมพ์ เพราะชื่อหลายชื่อเป็นคำธรรมดาด้วย (Rain = ชื่อคน / rain = ฝน)
// ศัพท์ละตินที่มีตัวพิมพ์ใหญ่ (Great, Fallen, Nightmare Spell) เทียบแบบตรงตัวพิมพ์ด้วย
// กันไม่ให้คำธรรมดาตัวเล็ก ("a great idea", "fallen leaves") ถูกบังคับให้ใช้ศัพท์ของเรื่อง
function isCaseSensitive(entry) {
  return entry.kind === 'character' || /[A-Z]/.test(entry.source ?? '');
}

function sourcePattern(source, caseSensitive = false) {
  const trimmed = source.trim();
  const escaped = escapeRegex(trimmed);
  const latin = /^[A-Za-z0-9]/.test(trimmed) && /[A-Za-z0-9]$/.test(trimmed);
  if (!latin) return new RegExp(escaped);
  // พหูพจน์แบบ y → ies (Memory → Memories)
  const iesForm = /[^aeiou]y$/i.test(trimmed) ? `|${escapeRegex(trimmed.slice(0, -1))}ies` : '';
  return new RegExp(`\\b(?:${escaped}(?:s|es|'s|’s)?${iesForm})\\b`, caseSensitive ? '' : 'i');
}

// แปลงศัพท์ที่ Gemini ส่งมาเป็นพหูพจน์ให้เป็นรูปเอกพจน์ (Memories → Memory, Echoes → Echo, Gateways → Gateway)
// เพื่อให้บทถัดไปที่ใช้รูปเอกพจน์จับคู่เจอ (sourcePattern จับรูปพหูพจน์ให้อยู่แล้ว)
// ใช้เฉพาะเมื่อรูปเอกพจน์มีอยู่ในต้นฉบับด้วย หรือเป็นรูปที่แน่ใจ (ies/oes) กันตัดชื่ออย่าง "Atlas" ผิด
function singularize(source, sourceText = '') {
  const word = source.trim();
  const lastSpace = word.lastIndexOf(' ');
  const head = word.slice(0, lastSpace + 1);
  const last = word.slice(lastSpace + 1);
  const candidates = [];
  if (/[^aeiou]ies$/i.test(last)) candidates.push(`${last.slice(0, -3)}y`);
  if (/oes$/i.test(last)) candidates.push(last.slice(0, -2));
  if (/[^s]s$/i.test(last) && !/(us|is|ss)$/i.test(last)) candidates.push(last.slice(0, -1));
  for (const candidate of candidates) {
    const singular = head + candidate;
    const sure = /ies$|oes$/i.test(last);
    if (sure || new RegExp(`\\b${escapeRegex(singular)}\\b`, 'i').test(sourceText)) return singular;
  }
  return word;
}

// เลือกเฉพาะศัพท์ที่ปรากฏในข้อความบทนี้ (ไม่ส่งทั้งคลัง ประหยัดโทเคนและไม่ทำให้ Gemini สับสน)
// เรียงคำยาวก่อน เพื่อให้ "Nightmare Spell" มาก่อน "Spell"
// เฟส 3.10 A: บทที่มีแต่ชื่อเรียกอื่น (Sunless) → ตัวละครหลัก (Sunny) ต่อท้ายมาด้วย viaAlias: true
// ใช้แค่ตารางสรรพนาม ไม่อยู่ในรายการศัพท์บังคับ (ชื่อหลักไม่ได้อยู่ในบท)
function matchEntries(text, entries) {
  const found = entries
    .filter(
      (entry) =>
        entry.source && entry.target && sourcePattern(entry.source, isCaseSensitive(entry)).test(text)
    )
    .sort((a, b) => b.source.length - a.source.length);
  const direct = new Set(found);
  const viaAlias = entries
    .filter((entry) => !direct.has(entry) && entry.kind === 'character' && entry.target && aliasNames(entry).some((a) => sourcePattern(a, true).test(text)))
    .map((entry) => ({ ...entry, viaAlias: true }));
  // 17 ธ.ค. 2026: ชื่อเรียกอื่นที่มีคำไทยของตัวเองและอยู่ในบทนี้ → namesHere (ใช้ทำบรรทัดศัพท์/บล็อกคำสะกดเหมือนกัน) · ไม่มี = object เดิม
  const withNames = (entry) => {
    if (entry.kind !== 'character') return entry;
    const namesHere = (entry.profile?.aliases ?? []).filter((a) => a.target && sourcePattern(a.name, true).test(text));
    return namesHere.length ? { ...entry, namesHere } : entry;
  };
  return [...found, ...viaAlias].map(withNames);
}

// ชื่อเรียกอื่นที่กรอกคำไทยเอง → บรรทัดในรายการศัพท์บังคับ หรือบรรทัด "สะกดเหมือนกัน หลายความหมาย"
// ไม่มีชื่อแบบนี้ในบท = [] ทั้งคู่ (prompt เหมือนเดิมทุกตัวอักษร)
function aliasPromptLines(entries) {
  const lines = [];
  const senses = [];
  const terms = entries.filter((e) => !e.viaAlias);
  for (const entry of entries) {
    for (const alias of entry.namesHere ?? []) {
      const meaning = `${alias.type ? NAME_TYPE_PROMPT[alias.type] : 'another name'} of ${entry.target}`;
      const same = terms.filter((t) => t !== entry && t.source.toLowerCase() === alias.name.toLowerCase());
      const others = same.filter((t) => t.target !== alias.target);
      if (others.length) {
        const all = [...others.map((t) => `${t.target} (${KIND_LABELS[t.kind] || t.kind})`), `${alias.target} (${meaning})`];
        senses.push(`- ${alias.name}: ${all.join(' / ')}`);
      } else if (!same.length) {
        lines.push(`- ${alias.name} → ${alias.target} [ชื่อเรียกอื่นของ ${entry.target}]`);
      }
    }
  }
  return { lines, senses };
}

// สร้างบล็อกข้อความต่อท้าย systemInstruction
// genres = แนวเรื่องที่ผู้ใช้เลือก (ไม่มี = ไม่ใส่บรรทัดนี้ → prompt และคีย์แคชเหมือนเดิมทุกตัวอักษร)
// pronounRule = กฎสรรพนามของเรื่อง (auto/ไม่มี = ไม่ใส่บล็อก)
function buildGlossaryBlock(entries, styleNote = '', genres = [], pronounRule = null) {
  const parts = [];
  if (genres.length) {
    parts.push(
      `SERIES GENRE: ${genres.join(', ')}. Choose vocabulary, tone, and register that Thai readers of this genre expect.`
    );
  }
  if (styleNote.trim()) {
    parts.push(`SERIES STYLE NOTE (follow it): ${styleNote.trim()}`);
  }
  const terms = entries.filter((e) => !e.viaAlias);
  const aliasParts = aliasPromptLines(entries);
  if (terms.length || aliasParts.lines.length) {
    const lines = terms.map((entry) => {
      const label = KIND_LABELS[entry.kind] || entry.kind;
      const note = entry.note?.trim() ? ` — ${entry.note.trim()}` : '';
      // คำต้องห้าม (ไม่มี = บรรทัดเหมือนเดิมทุกตัวอักษร คีย์แคชเดิมยังใช้ได้)
      const avoid = parseAvoid(entry.avoid);
      const never = avoid.length ? ` (never write: ${avoid.join(', ')})` : '';
      return `- ${entry.source} → ${entry.target} [${label}]${note}${never}`;
    });
    parts.push(
      'MANDATORY GLOSSARY for this series. Whenever a source term below appears (including plural or possessive forms), ' +
        'translate it exactly as the given Thai, every time, and never invent an alternative. ' +
        'Apply a term only where the source uses it as the in-world term (usually capitalized); ordinary lowercase uses of the same word keep their normal meaning. ' +
        'Notes describe the character (gender, how they speak); use them to choose pronouns and register.\n' +
        [...lines, ...aliasParts.lines].join('\n')
    );
  }
  if (aliasParts.senses.length) {
    parts.push(
      'SAME SPELLING, DIFFERENT MEANINGS. Each source word below has more than one Thai rendering. ' +
        'At every spot, decide from the sentence which meaning the source uses (e.g. a rank or title vs. the name of one character) and write only that Thai:\n' +
        aliasParts.senses.join('\n')
    );
  }
  if (entries.length) {
    // เฟส 3.8 A: ตารางสรรพนามของตัวละครที่อยู่ในบทนี้ (ไม่มีข้อมูลตัวละคร = ไม่ใส่บล็อกนี้ → prompt เดิมทุกตัวอักษร)
    // ชื่อที่ผูกเป็นชื่อเรียกอื่นแล้วใช้บรรทัดของตัวหลัก (ไม่งั้นสรรพนามสองชุดขัดกัน)
    const owned = new Set(entries.flatMap(aliasNames).map((n) => n.toLowerCase()));
    const people = entries.filter((e) => e.kind === 'character' && !owned.has(e.source.toLowerCase()));
    const voices = people.map(profilePromptLine).filter(Boolean);
    if (voices.length) {
      parts.push(
        'CHARACTER VOICE TABLE (mandatory). Use exactly these Thai pronouns for each character in dialogue and inner thoughts; ' +
          'a specific listener rule ("to X") wins over "calls others". Narration still refers to them by name or เขา/เธอ.\n' +
          voices.join('\n')
      );
    }
    // เฟส 3.10: คนเดียวมีหลายชื่อ → ต้นฉบับเขียนชื่อไหนแปลชื่อนั้น (สลับชื่อ = เผยความลับ)
    if (people.some((e) => aliasNames(e).length)) {
      parts.push(
        'SEVERAL NAMES, ONE PERSON. Names marked "same person as" above belong to one character. At every spot, use the Thai of exactly the name the source uses there; ' +
          'never replace one name with another (a nickname with a real name, or any name with a True Name), and never add a name or explain the link, because some names are secret in the story.'
      );
    }
  }
  const rule = rulePrompt(pronounRule);
  if (rule) parts.push(rule);
  return parts.join('\n\n');
}

// คำต้องห้ามของศัพท์หนึ่งคำ เก็บเป็นข้อความคั่นด้วยจุลภาค เช่น "คาราวาน, รถลาก" → ['คาราวาน', 'รถลาก']
const MAX_AVOID_LENGTH = 200;
function parseAvoid(value) {
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(/[,，\n]/).map((w) => w.trim()).filter(Boolean))];
}
// ทำให้เป็นรูปแบบเดียว ("คาราวาน, รถลาก") ก่อนบันทึก
// ยาวเกิน = ตัดทั้งคำ (ตัดกลางคำจะกลายเป็นคำต้องห้ามที่ไม่ได้ตั้งใจ)
const normalizeAvoid = (value) => {
  const words = parseAvoid(value);
  while (words.join(', ').length > MAX_AVOID_LENGTH) words.pop();
  return words.join(', ');
};

// หาคำต้องห้ามที่โผล่ในคำแปล (เตือนผู้ใช้ ไม่แก้เอง) คืน [{ source, target, word, count }]
// ตรวจกับศัพท์ทุกคำของเรื่อง ไม่ใช่แค่คำที่อยู่ในบทนี้ เพราะ AI ชอบใช้คำต้องห้ามแทนคำพ้องความหมาย (creature → อสุรกาย)
function findAvoidHits(translation, entries) {
  if (!translation) return [];
  const hits = [];
  for (const entry of entries) {
    for (const word of parseAvoid(entry.avoid)) {
      const count = translation.split(word).length - 1;
      if (count > 0) hits.push({ source: entry.source, target: entry.target, word, count });
    }
  }
  return hits;
}

// แปลงข้อความที่วางทีละหลายบรรทัดเป็นรายการศัพท์
// รูปแบบต่อบรรทัด:  source = target | ประเภท | โน้ต | ห้ามใช้: คำ1, คำ2   (ช่องหลัง target ใส่หรือไม่ใส่ก็ได้)
// ประเภทใช้ภาษาไทย (ตัวละคร/ศัพท์/สถานที่/ทักษะ/ไอเทม/อื่นๆ) หรืออังกฤษ (character/term/...) ก็ได้
// บรรทัดว่างและบรรทัดที่ขึ้นต้นด้วย # ถูกข้าม
const MAX_FIELD = { source: 100, target: 100, note: 2000 }; // คำแปลยาวกว่านี้ใช้ค้นแล้วแทนที่ไม่ได้
const AVOID_PREFIX = /^ห้ามใช้\s*[:：]?/;
function parseImport(text) {
  const entries = [];
  const errors = [];
  const labelToKind = Object.fromEntries(Object.entries(KIND_LABELS).map(([kind, label]) => [label, kind]));

  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;

    const eq = line.indexOf('=');
    if (eq === -1) {
      errors.push({ line: index + 1, message: 'ไม่มีเครื่องหมาย =' });
      return;
    }
    const source = line.slice(0, eq).trim();
    const segments = line.slice(eq + 1).split('|').map((s) => s.trim());
    const avoidIndex = segments.findIndex((part, i) => i > 0 && AVOID_PREFIX.test(part));
    const avoidPart = avoidIndex > 0 ? segments.splice(avoidIndex, 1)[0] : null;
    const [target = '', kindRaw = '', ...noteParts] = segments;
    if (!source || !target) {
      errors.push({ line: index + 1, message: 'ต้องมีทั้งคำต้นฉบับและคำแปล' });
      return;
    }
    const long = [['คำต้นฉบับ', source, MAX_FIELD.source], ['คำแปล', target, MAX_FIELD.target], ['โน้ต', noteParts.join(' | '), MAX_FIELD.note]].find(([, text, max]) => text.length > max);
    if (long) {
      errors.push({ line: index + 1, message: `${long[0]}ยาวเกิน ${long[2]} ตัว` });
      return;
    }
    const kindKey = kindRaw.toLowerCase();
    const kind = KINDS.includes(kindKey) ? kindKey : labelToKind[kindRaw] || 'term';
    const note = noteParts.join(' | ');
    const entry = { source, target, kind, note };
    if (avoidPart) entry.avoid = normalizeAvoid(avoidPart.replace(AVOID_PREFIX, ''));
    entries.push(entry);
  });

  return { entries, errors };
}

// หาศัพท์ที่อยู่ในต้นฉบับ แต่คำแปลไทยตาม Glossary ไม่โผล่ในผลลัพธ์ (Gemini อาจไม่ทำตาม)
function findMissingTerms(translation, usedEntries) {
  // คำสะกดเหมือนชื่อเรียกอื่นที่มีคำไทยเอง (Saint = นักบุญ / เซนต์): ใช้คำไหนก็ได้ตามบริบท ไม่ถือว่าหาย
  const otherThai = new Map();
  for (const e of usedEntries) for (const a of e.namesHere ?? []) otherThai.set(a.name.toLowerCase(), [...(otherThai.get(a.name.toLowerCase()) ?? []), a.target]);
  const used = (entry) => [entry.target, ...(otherThai.get(entry.source.toLowerCase()) ?? [])].some((t) => translation.includes(t));
  return usedEntries
    .filter((entry) => !entry.viaAlias && !used(entry))
    .map((entry) => ({ source: entry.source, target: entry.target }));
}

module.exports = {
  MAX_FIELD,
  KINDS,
  KIND_LABELS,
  isCaseSensitive,
  sourcePattern,
  matchEntries,
  buildGlossaryBlock,
  parseImport,
  findMissingTerms,
  singularize,
  parseAvoid,
  normalizeAvoid,
  findAvoidHits,
};
