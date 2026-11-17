// Logic ของ Glossary ที่ไม่ต้องแตะฐานข้อมูล (ทดสอบแบบ offline ได้)

const KINDS = ['character', 'term', 'place', 'skill', 'item', 'other'];
const KIND_LABELS = {
  character: 'ตัวละคร',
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
function matchEntries(text, entries) {
  return entries
    .filter(
      (entry) =>
        entry.source && entry.target && sourcePattern(entry.source, isCaseSensitive(entry)).test(text)
    )
    .sort((a, b) => b.source.length - a.source.length);
}

// สร้างบล็อกข้อความต่อท้าย systemInstruction
// genres = แนวเรื่องที่ผู้ใช้เลือก (ไม่มี = ไม่ใส่บรรทัดนี้ → prompt และคีย์แคชเหมือนเดิมทุกตัวอักษร)
function buildGlossaryBlock(entries, styleNote = '', genres = []) {
  const parts = [];
  if (genres.length) {
    parts.push(
      `SERIES GENRE: ${genres.join(', ')}. Choose vocabulary, tone, and register that Thai readers of this genre expect.`
    );
  }
  if (styleNote.trim()) {
    parts.push(`SERIES STYLE NOTE (follow it): ${styleNote.trim()}`);
  }
  if (entries.length) {
    const lines = entries.map((entry) => {
      const label = KIND_LABELS[entry.kind] || entry.kind;
      const note = entry.note?.trim() ? ` — ${entry.note.trim()}` : '';
      return `- ${entry.source} → ${entry.target} [${label}]${note}`;
    });
    parts.push(
      'MANDATORY GLOSSARY for this series. Whenever a source term below appears (including plural or possessive forms), ' +
        'translate it exactly as the given Thai, every time, and never invent an alternative. ' +
        'Apply a term only where the source uses it as the in-world term (usually capitalized); ordinary lowercase uses of the same word keep their normal meaning. ' +
        'Notes describe the character (gender, how they speak); use them to choose pronouns and register.\n' +
        lines.join('\n')
    );
  }
  return parts.join('\n\n');
}

// แปลงข้อความที่วางทีละหลายบรรทัดเป็นรายการศัพท์
// รูปแบบต่อบรรทัด:  source = target | ประเภท | โน้ต   (ประเภทกับโน้ตใส่หรือไม่ใส่ก็ได้)
// ประเภทใช้ภาษาไทย (ตัวละคร/ศัพท์/สถานที่/ทักษะ/ไอเทม/อื่นๆ) หรืออังกฤษ (character/term/...) ก็ได้
// บรรทัดว่างและบรรทัดที่ขึ้นต้นด้วย # ถูกข้าม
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
    const [target = '', kindRaw = '', ...noteParts] = line.slice(eq + 1).split('|').map((s) => s.trim());
    if (!source || !target) {
      errors.push({ line: index + 1, message: 'ต้องมีทั้งคำต้นฉบับและคำแปล' });
      return;
    }
    const kindKey = kindRaw.toLowerCase();
    const kind = KINDS.includes(kindKey) ? kindKey : labelToKind[kindRaw] || 'term';
    entries.push({ source, target, kind, note: noteParts.join(' | ') });
  });

  return { entries, errors };
}

// หาศัพท์ที่อยู่ในต้นฉบับ แต่คำแปลไทยตาม Glossary ไม่โผล่ในผลลัพธ์ (Gemini อาจไม่ทำตาม)
function findMissingTerms(translation, usedEntries) {
  return usedEntries
    .filter((entry) => !translation.includes(entry.target))
    .map((entry) => ({ source: entry.source, target: entry.target }));
}

module.exports = { KINDS, KIND_LABELS, matchEntries, buildGlossaryBlock, parseImport, findMissingTerms, singularize };
