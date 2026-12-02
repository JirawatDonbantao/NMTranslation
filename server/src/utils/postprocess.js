// งานหลังแปลที่โค้ดทำได้แน่นอนกว่าการสั่ง Gemini ใน prompt (Gemini ทำตามกฎไม่สม่ำเสมอข้ามรอบ)
// 1) แปลงเครื่องหมายคำพูดตรง " เป็นแบบโค้ง “ ” และ ' เป็น ‘ ’ ตามที่นิยายไทยใช้ + ลบ : ก่อนบทพูด
// 2) หาคำหรืออักษรต้นฉบับที่หลุดมาในคำแปล (อังกฤษ / ญี่ปุ่น / จีน / เกาหลี) เพื่อเตือนผู้ใช้ ไม่แปลใหม่อัตโนมัติเพราะเสียโควตา
const { splitParagraphs } = require('./paragraphs');

// แปลง " ทีละบรรทัด: ตัวที่ 1, 3, 5... เป็นตัวเปิด “ ตัวที่ 2, 4... เป็นตัวปิด ”
// นับใหม่ทุกบรรทัด เพราะนิยายอังกฤษเวลาบทพูดยาวหลายย่อหน้า ย่อหน้าแรกจะมีแค่ตัวเปิด แล้วย่อหน้าถัดไปเปิดใหม่
function normalizeQuotes(text) {
  return text
    .split('\n')
    .map((line) => {
      let open = true;
      return line.replace(/"/g, () => {
        const mark = open ? '“' : '”';
        open = !open;
        return mark;
      });
    })
    .join('\n');
}

// ' ใช้กับความคิดในใจแบบ 'อะไรนะ?' → ‘อะไรนะ?’ แปลงเฉพาะบรรทัดที่มีจำนวนคู่ (กันไปแตะ apostrophe ในคำอังกฤษที่หลุดมา)
function normalizeSingleQuotes(text) {
  return text
    .split('\n')
    .map((line) => {
      const count = (line.match(/'/g) || []).length;
      if (count === 0 || count % 2 !== 0) return line;
      let open = true;
      return line.replace(/'/g, () => {
        const mark = open ? '‘' : '’';
        open = !open;
        return mark;
      });
    })
    .join('\n');
}

// จุดไข่ปลาให้เหมือนกันทุกบท: "..." (จุด 3 ตัวขึ้นไป) → "…" (บท 1–7 ใช้ … แต่ AI บางรอบตอบ ...)
function normalizeEllipsis(text) {
  return text.replace(/\.{3,}/g, '…');
}

// ภาษาไทยไม่ใช้จุด (.) ปิดประโยค: ลบจุดเดี่ยวท้ายบรรทัดที่ต่อจากอักษรไทย (เช่น "ระดับ: ผู้ท้าชิง.")
// ไม่แตะ ... / … จุดหลังตัวเลขหรือภาษาอังกฤษ และจุดกลางบรรทัด (ตั้งใจเป็นจังหวะ เช่น "ก้าว. ก้าว. อีกก้าว")
function removeThaiTrailingPeriods(text) {
  return text.replace(/([฀-๿])\.(?!\.)(\s*)$/gm, '$1$2');
}

// ลิงก์ markdown ที่ติดมากับข้อความที่ก๊อปจากเว็บ เช่น "[Chapter 5](https://...)" → "Chapter 5"
// รูป ![...](...) ลบทิ้งทั้งก้อน · ใช้กับต้นฉบับตอนเพิ่มตอน และกับคำแปล (AI บางทีลอกลิงก์ตาม)
function stripMarkdownLinks(text) {
  return text
    .replace(/!\[[^\]\n]*\]\((?:https?:\/\/|www\.)[^)\s]*\)/g, '')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|www\.)[^)\s]*\)/g, '$1');
}

// ภาษาไทยไม่ใส่ : ท้ายบรรทัดบรรยายก่อนบทพูด ("เขาพูดต่อ:" แล้วขึ้นบรรทัดใหม่เป็น “...”) ลบออก
function removeColonBeforeDialogue(text) {
  const lines = text.split('\n');
  return lines
    .map((line, index) => {
      if (!/[:：]\s*$/.test(line) || line.trimStart().startsWith('[')) return line;
      const next = lines.slice(index + 1).find((l) => l.trim());
      return next && /^\s*[“"‘']/.test(next) ? line.replace(/\s*[:：]\s*$/, '') : line;
    })
    .join('\n');
}

// ":" ที่ AI แทรกกลางประโยคบรรยายไทย (เจอในแปลรวด เช่น "ก้าวไปข้างหน้าหนึ่งก้าว: โดยไม่…") → เปลี่ยนเป็นเว้นวรรค
// ตัดเฉพาะ อักษรไทย + : + อักษรไทย และเฉพาะย่อหน้าที่ต้นฉบับไม่มี ":" (ถ้าต้นฉบับมี เช่น "Attribute: X" ถือว่าตั้งใจ)
// ไม่แตะ ข้อความระบบ [ ... ], เวลา/ตัวเลข (12:30), : ก่อนเครื่องหมายคำพูด
const THAI_COLON = /([฀-๿])\s*[:：]\s+(?=[฀-๿])/g;
const hasColon = (s) => /[A-Za-z฀-๿)\]'"”’]\s*[:：]/.test(s);
function removeMidSentenceColons(text, sourceText = '') {
  if (!sourceText) return text;
  const lines = text.split('\n');
  const sourceLines = splitParagraphs(sourceText).map((p) => p.text);
  const contentIndexes = splitParagraphs(text).map((p) => p.index);
  const aligned = sourceLines.length === contentIndexes.length;
  // จับคู่ย่อหน้าไม่ได้: ตัดเฉพาะเมื่อทั้งต้นฉบับไม่มี ":" เลย
  if (!aligned && hasColon(sourceText)) return text;
  contentIndexes.forEach((lineIndex, pairIndex) => {
    const line = lines[lineIndex];
    if (line.trimStart().startsWith('[')) return;
    if (aligned && hasColon(sourceLines[pairIndex])) return;
    lines[lineIndex] = line.replace(THAI_COLON, '$1 ');
  });
  return lines.join('\n');
}

const LEFTOVER_PATTERNS = [
  // ลิงก์เว็บต้องเช็กก่อนคำอังกฤษ (แล้วลบออกจากบรรทัด ไม่งั้นนับ https ซ้ำเป็นคำหลุด)
  { type: 'ลิงก์', regex: /(?:https?:\/\/|www\.)[^\s)\]”"]+/g, consume: true },
  { type: 'อังกฤษ', regex: /[A-Za-z][A-Za-z'’-]*[A-Za-z]/g },
  { type: 'ญี่ปุ่น/จีน', regex: /[぀-ヿ㐀-䶿一-鿿]+/g },
  { type: 'เกาหลี', regex: /[가-힯ᄀ-ᇿ]+/g },
  // เคยเจอจริง: Gemini หลุดคำรัสเซีย "оружие" (= อาวุธ) กลางประโยคไทย
  { type: 'อักษรอื่น', regex: /[Ͱ-ϿЀ-ӿ֐-׿؀-ۿऀ-ॿ]+/g },
];

// โมเดลบางตัวเติมบรรทัด "(จบ)" ท้ายตอนเอง ทำให้ย่อหน้าเกินต้นฉบับ → ลบทิ้ง
// ตัดสินจากจำนวนย่อหน้า: ลบเฉพาะเมื่อคำแปลมีย่อหน้ามากกว่าต้นฉบับ (ต้นฉบับจบด้วย "The End" เอง = จำนวนเท่ากัน ไม่ลบ)
// เดิมดูแค่ว่าประโยคสุดท้ายของต้นฉบับมีคำว่า end ไหม → บท 155 "The end had begun." เลยไม่ถูกลบ (2 ธ.ค. 2026)
const END_MARKER = /^\s*[([]?\s*(?:จบ(?:ตอน|บท)?|the end|end)\s*[)\]]?\s*$/i;
const nonEmptyLines = (value) => value.split('\n').filter((l) => l.trim()).length;
function removeAddedEndMarker(text, sourceText = '') {
  const lines = text.replace(/\s+$/, '').split('\n');
  const extra = !sourceText || nonEmptyLines(text) > nonEmptyLines(sourceText);
  if (lines.length > 1 && extra && END_MARKER.test(lines[lines.length - 1])) lines.pop();
  return lines.join('\n').replace(/\s+$/, '');
}

const MAX_WARNINGS = 20;

// อังกฤษในวงเล็บต่อท้ายคำไทย เช่น "หลับใหล (Dormant)" = ตั้งใจกำกับศัพท์ต้นฉบับ (นักแปลมืออาชีพก็ทำ) ไม่ใช่คำหลุด
const THAI_GLOSS = /([฀-๿]\s*)\((?:[A-Za-z][A-Za-z0-9 '’./-]*)\)/g;

// คำหลุดในบรรทัดเดียว → [{ type, text, start, end }] · ตัวที่ไม่นับถูกปิดด้วยช่องว่างเท่าเดิม ตำแหน่งจึงไม่เลื่อน
function findLeftoverMatches(line) {
  const blank = (s) => ' '.repeat(s.length);
  let text = line.replace(THAI_GLOSS, (whole, thai) => thai + blank(whole.slice(thai.length)));
  const out = [];
  for (const { type, regex, consume } of LEFTOVER_PATTERNS) {
    for (const m of text.matchAll(regex)) out.push({ type, text: m[0], start: m.index, end: m.index + m[0].length });
    if (consume) text = text.replace(regex, blank);
  }
  return out;
}

// คืนรายการคำที่หลุด: { type, text, line, count } เรียงตามบรรทัดที่เจอครั้งแรก (คำซ้ำนับรวมกัน)
function findLeftovers(text) {
  const found = new Map();
  text.split('\n').forEach((rawLine, index) => {
    for (const { type, text: word } of findLeftoverMatches(rawLine)) {
      const key = `${type}:${word}`;
      const existing = found.get(key);
      if (existing) existing.count += 1;
      else found.set(key, { type, text: word, line: index + 1, count: 1 });
    }
  });
  return [...found.values()].sort((a, b) => a.line - b.line).slice(0, MAX_WARNINGS);
}

// ---------- เติม ? คืน ----------
// Gemini ชอบตัด ? ทิ้ง (ภาษาไทยทางการไม่ใช้ ?) แต่นิยายแปลบนเว็บใส่กันปกติ
// วิธี: จับคู่ย่อหน้าต้นฉบับ ↔ คำแปลตามลำดับ (prompt บังคับให้จำนวนย่อหน้าตรงกัน)
//      แล้วจับคู่บทพูด “...” และความคิด *...* ในย่อหน้าเดียวกันตามลำดับ
//      ถ้าฝั่งต้นฉบับลงท้ายด้วย ? แต่ฝั่งคำแปลไม่มี → เติม ? ให้
// ถ้าจับคู่ไม่ได้แน่ๆ (จำนวนย่อหน้าหรือจำนวนบทพูดไม่เท่ากัน) จะไม่แตะ เพื่อกันใส่ผิดที่
const SEGMENT_KINDS = [
  { source: /"([^"\n]*)"|“([^”\n]*)”/g, target: /“([^”\n]*)”/g, close: '”' }, // บทพูด
  { source: /\*([^*\n]+)\*/g, target: /\*([^*\n]+)\*/g, close: '*' }, // ความคิดในใจ
];
const endsWithQuestion = (s) => /\?(?:[!?]|\.{3}|…)*\s*$/.test(s);
// คำแปลที่ลงท้ายด้วยเครื่องหมายอื่นอยู่แล้ว (! ? ... — ) ไม่เติม กันได้ "...?" แปลกๆ
const canAppend = (s) => /[^\s?!.…—–\-]\s*$/.test(s);

function segmentsOf(line, regex) {
  return [...line.matchAll(regex)].map((m) => m[1] ?? m[2] ?? '');
}

function restoreQuestionMarks(sourceText, translation) {
  if (!sourceText) return { text: translation, restored: 0 };
  const sourceLines = splitParagraphs(sourceText).map((p) => p.text);
  const lines = translation.split('\n');
  const contentIndexes = splitParagraphs(translation).map((p) => p.index);
  if (sourceLines.length !== contentIndexes.length) return { text: translation, restored: 0 };

  let restored = 0;
  contentIndexes.forEach((lineIndex, pairIndex) => {
    const source = sourceLines[pairIndex];
    let line = lines[lineIndex];
    if (line.trimStart().startsWith('[')) return; // ข้อความระบบ ไม่แตะ
    let hadSegments = false;

    for (const kind of SEGMENT_KINDS) {
      const sourceSegments = segmentsOf(source, kind.source);
      const targetSegments = segmentsOf(line, kind.target);
      if (sourceSegments.length || targetSegments.length) hadSegments = true;
      if (!sourceSegments.length || sourceSegments.length !== targetSegments.length) continue;

      let i = 0;
      line = line.replace(kind.target, (whole, inner) => {
        const index = i++;
        if (endsWithQuestion(sourceSegments[index]) && canAppend(inner)) {
          restored += 1;
          return whole.slice(0, -kind.close.length) + '?' + kind.close;
        }
        return whole;
      });
    }

    // ย่อหน้าบรรยายที่เป็นคำถามทั้งย่อหน้า (ไม่มีบทพูด)
    if (!hadSegments && endsWithQuestion(source) && canAppend(line)) {
      line = line.replace(/\s*$/, '?');
      restored += 1;
    }
    lines[lineIndex] = line;
  });
  return { text: lines.join('\n'), restored };
}

// ---------- ความคิดในใจ ----------
// ต้นฉบับเขียนความคิดทั้งย่อหน้าใน ' ' (Shadow Slave) → คำแปลต้องเป็น ‘…’ เสมอ
// AI บางรอบใส่ *…* (ตัวเอียง markdown) หรือ “…” (กลายเป็นบทพูด) หรือ ' ตรงที่แปลงไม่ได้ · เจอจริง 2 ธ.ค. 2026: 60 ย่อหน้าใน 362 บท
// เทียบรายย่อหน้า: จำนวนย่อหน้าไม่ตรงต้นฉบับ = ไม่แตะ (ตัวเตือนจับแทน)
const isThoughtSource = (s) => /^'[^\n]*[^\s'][^\n]*'$/.test(s.trim()) && !/^'[^']*'\s+\S/.test(s.trim());
const THOUGHT_WRAPPERS = [/^\*+([^*\n]+?)\*+$/, /^'([^\n]+)'$/, /^“([^\n]+)”$/, /^"([^\n]+)"$/, /^‘([^\n]+)’$/, /^‘([^\n]+)'$/, /^'([^\n]+)’$/];
function thoughtText(line) {
  const t = line.trim();
  for (const re of THOUGHT_WRAPPERS) {
    const m = re.exec(t);
    if (m) return m[1].trim();
  }
  return /^[*'"“‘]|[*'"”’]$/.test(t) ? null : t; // ไม่มีเครื่องหมายเลย = ห่อให้ · มีครึ่งเดียว = ไม่เดา
}
function fixThoughtMarks(sourceText, translation) {
  if (!sourceText) return { text: translation, fixed: 0 };
  const sourceLines = splitParagraphs(sourceText).map((p) => p.text);
  const lines = translation.split('\n');
  const contentIndexes = splitParagraphs(translation).map((p) => p.index);
  if (sourceLines.length !== contentIndexes.length) return { text: translation, fixed: 0 };
  let fixed = 0;
  contentIndexes.forEach((lineIndex, i) => {
    // ต้นฉบับไม่มีดอกจัน = ดอกจันในคำแปลคือ AI ทำตัวเอียงเอง (เช่น ความคิดกลางประโยค *…* ซันนี่คิด) → ‘…’
    if (!sourceLines[i].includes('*') && /\*[^*\n]+\*/.test(lines[lineIndex])) {
      lines[lineIndex] = lines[lineIndex].replace(/\*+([^*\n]+?)\*+/g, '‘$1’');
      fixed += 1;
    }
    if (!isThoughtSource(sourceLines[i])) return;
    const line = lines[lineIndex];
    const inner = thoughtText(line);
    if (inner === null || !inner) return;
    const next = `‘${inner}’`;
    if (next !== line.trim()) {
      lines[lineIndex] = next;
      fixed += 1;
    }
  });
  return { text: lines.join('\n'), fixed };
}

// sourceText (ถ้าส่งมา) ใช้เติม ? คืนตามต้นฉบับ และจัดเครื่องหมายความคิดในใจ
function postprocessTranslation(text, sourceText = '') {
  const normalized = removeMidSentenceColons(
    removeAddedEndMarker(
      removeThaiTrailingPeriods(
        removeColonBeforeDialogue(normalizeSingleQuotes(normalizeQuotes(normalizeEllipsis(stripMarkdownLinks(text)))))
      ),
      sourceText
    ),
    sourceText
  );
  const { text: thoughts } = fixThoughtMarks(sourceText, normalized);
  const { text: withQuestions, restored } = restoreQuestionMarks(sourceText, thoughts);
  return { text: withQuestions, leftovers: findLeftovers(withQuestions), questionMarksRestored: restored };
}

module.exports = {
  normalizeQuotes,
  normalizeSingleQuotes,
  normalizeEllipsis,
  removeColonBeforeDialogue,
  removeMidSentenceColons,
  removeThaiTrailingPeriods,
  removeAddedEndMarker,
  stripMarkdownLinks,
  findLeftovers,
  findLeftoverMatches,
  restoreQuestionMarks,
  fixThoughtMarks,
  isThoughtSource,
  postprocessTranslation,
};
