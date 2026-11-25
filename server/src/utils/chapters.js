// แยกข้อความ/ไฟล์ที่ผู้ใช้วาง เป็นตอนๆ (ไม่แตะฐานข้อมูล ทดสอบแบบ offline ได้)
const crypto = require('crypto');
const { parseHeading, formatSourceTitle, thaiTitleFromLine, stripExtension } = require('./chapterTitle');
const { stripMarkdownLinks } = require('./postprocess');
const { cleanWebText } = require('./webText');

// บรรทัดหัวตอนที่ใช้ตัดข้อความยาว: Chapter 12 / Ch. 12 / Episode 3 / บทที่ 4 / บท 4 / ตอนที่ 5 / Prologue / Epilogue
const CHAPTER_HEADING =
  /^\s*(?:(?:chapter|ch\.?|episode|ep\.?|บทที่|บท|ตอนที่|ตอน)\s*\d+\b.*|(?:prologue|epilogue|บทนำ|ปัจฉิมบท)\b.*)$/i;

const MAX_TITLE = 120;

const normalizeNewlines = (text) => text.replace(/\r\n?/g, '\n');
const hashSource = (text) => crypto.createHash('sha256').update(normalizeNewlines(text).trim()).digest('hex');

// นับคำแบบคร่าวๆ (อังกฤษ = คำคั่นด้วยช่องว่าง) ใช้แสดงผลเท่านั้น
const countWords = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

// ชื่อตอน: บรรทัดแรกถ้าเป็นหัวตอนหรือสั้นแบบชื่อเรื่อง ไม่งั้นใช้ชื่อไฟล์
// บรรทัดที่ดูเป็นชื่อตอน: หัว Chapter/บท หรือสั้นและไม่จบด้วยเครื่องหมายจบประโยค
const looksLikeTitle = (line) => CHAPTER_HEADING.test(line) || (line.length <= 80 && !/[.!?”"]$/.test(line));

function titleOf(text, fallbackName = '') {
  const first = normalizeNewlines(text)
    .split('\n')
    .find((line) => line.trim());
  const line = first?.trim() ?? '';
  if (line && looksLikeTitle(line)) return line.slice(0, MAX_TITLE);
  const name = fallbackName.replace(/\.[^.]+$/, '').trim();
  return (name || line).slice(0, MAX_TITLE);
}

// เลขบท + ชื่อ ของตอนหนึ่ง (จากหัวตอนบรรทัดแรก หรือชื่อไฟล์) → ชื่อแบบเดียวกันทั้งเรื่อง "Chapter N: ชื่อ"
// ตอนที่ไม่มีเลข/เลข 0 = ตอนนำ ใช้ชื่ออย่างเดียว
function chapterInfoOf(text, fileName = '') {
  const first = firstLine(text);
  const file = parseHeading(stripExtension(fileName), { allowBareNumber: true });
  const fileLabel = file?.name || stripExtension(fileName).trim();
  // บรรทัดแรกแบบ "21: First Performance" (ก๊อปจากเว็บที่ไม่มีคำว่า Chapter · เจอจริง 19 พ.ย.) = บทที่ 21
  // ต้องเป็นบรรทัดสั้นแบบชื่อตอน + มีตัวคั่นหลังเลข (กันประโยคเนื้อเรื่องที่ขึ้นต้นด้วยตัวเลข)
  const bareNumbered = /^\s*\d{1,5}\s*[-–—:.]\s*\S/.test(first) && looksLikeTitle(first);
  const heading = parseHeading(first) ?? (bareNumbered ? parseHeading(first, { allowBareNumber: true }) : null);
  let number = null;
  let name;
  if (heading) {
    number = heading.number;
    // หัวตอนไม่มีชื่อ ("Chapter 1") → ใช้ชื่อจากชื่อไฟล์ (ไฟล์ "1.txt" ไม่มีชื่อ = ไม่ใส่ชื่อ)
    name = heading.name || (file ? file.name : fileLabel);
  } else if (first && looksLikeTitle(first)) {
    number = file?.number ?? null;
    name = first;
  } else {
    number = file?.number ?? null;
    name = fileLabel || first;
  }
  return { number, title: formatSourceTitle(number, name) || first.slice(0, MAX_TITLE) };
}

// ชื่อตอนภาษาไทย = บรรทัดแรกของคำแปล จัดเป็น "บทที่ N: ชื่อ" เมื่อบรรทัดแรกของต้นฉบับเป็นหัวตอน (ไม่งั้น null = ใช้ชื่อเดิม)
// number = เลขบทของตอน (ไม่ส่ง = อ่านจากหัวตอนต้นฉบับ)
function firstLine(text) {
  return (
    normalizeNewlines(text ?? '')
      .split('\n')
      .find((line) => line.trim())
      ?.trim() ?? ''
  );
}
function translatedTitleOf(sourceText, translation, number) {
  const source = firstLine(sourceText);
  const thai = firstLine(translation);
  if (!source || !thai || !looksLikeTitle(source) || !looksLikeTitle(thai)) return null;
  const n = number !== undefined ? number : (parseHeading(source)?.number ?? null);
  return thaiTitleFromLine(thai, n) || null;
}

// บรรทัดหัวตอนของคำแปลให้ตรงกับชื่อไทยแบบเดียวกันทั้งเรื่อง ("บท 2: X" / "ตอนที่ 7 - 7: X" → "บทที่ 2: X")
function normalizeTranslatedHeading(sourceText, translation, number) {
  const title = translatedTitleOf(sourceText, translation, number);
  if (!title) return translation;
  return translation.replace(firstLine(translation), () => title); // ฟังก์ชัน: ชื่อที่มี $ ไม่ถูกตีความ
}

// เลขตอนจากชื่อ (ใช้เรียงไฟล์หลายไฟล์) "Chapter1 Nightmare" → 1, "2 Slave Caravan" → 2, "บท 3: ..." → 3
function chapterNumberOf(...candidates) {
  for (const value of candidates) {
    const match = /(?:^|chapter|ch\.?|episode|ep\.?|บทที่|บท|ตอนที่|ตอน)\s*(\d+)/i.exec(value?.trim() ?? '');
    if (match) return Number(match[1]);
  }
  return null;
}

// ตัดข้อความหนึ่งก้อนตามบรรทัดหัวตอน ถ้าเจอหัวตอนน้อยกว่า 2 ครั้ง = ทั้งก้อนคือหนึ่งตอน
// ข้อความก่อนหัวตอนแรก (ถ้ามีเนื้อหา) เป็นตอนแยกของมันเอง
// เฟส 3.7 (วางทั้งหน้าเว็บ): หัวตอนที่ซ้ำติดกัน (breadcrumb + หัวเรื่อง) จะได้ "ตอน" ที่มีแค่บรรทัดหัวตอน → ทิ้ง
// และข้อความสั้นๆ ก่อนหัวตอนแรกที่ไม่มีประโยคเลย (หัวเว็บที่เหลือหลังล้างเมนู เช่นชื่อเรื่อง) ไม่นับเป็นตอน
// ข้อความสั้นที่เป็นประโยค (โน้ตผู้เขียน) ยังเป็นตอนของมันเองเหมือนเดิม
const MIN_PREAMBLE_WORDS = 40;
const nonEmptyLines = (part) => part.split('\n').filter((l) => l.trim()).length;
const hasSentence = (part) => /[.!?…”"]\s*$/m.test(part);

// หัวตอนที่มีชื่อเรื่องนำหน้าทุกตอน ("เทพปีศาจหวนคืน บทที่ 823 …" เจอจริง 24 พ.ย. 9 ตอนถูกรวมกันเงียบๆ)
// คำนำหน้าเดียวกัน + เลขต่างกันอย่างน้อย 3 เลข = ชื่อเรื่อง → ตัดชื่อเรื่องทิ้งและขึ้นบรรทัดใหม่ (หัวที่ติดท้ายย่อหน้าก็แยกให้)
const PREFIXED = /^[ \t]*(\S.{0,59}?)[ \t:–—-]+((?:chapter|episode|บทที่|ตอนที่)\s*(\d+)(?!\d).{0,120})$/gim;
function stripTitlePrefix(text) {
  const found = new Map();
  for (const [, prefix, , number] of text.matchAll(PREFIXED)) {
    const key = prefix.trim();
    if (!found.has(key)) found.set(key, new Set());
    found.get(key).add(number);
  }
  let out = text;
  for (const [prefix, numbers] of found) {
    if (numbers.size < 3 || CHAPTER_HEADING.test(prefix)) continue;
    const name = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`${name}[ \\t:–—-]+(?=(?:chapter|episode|บทที่|ตอนที่)\\s*\\d)`, 'gi'), '\n\n');
  }
  return out;
}

// ไทยเกินครึ่งของตัวอักษร = ต้นฉบับไทย (เว็บแปลอังกฤษ→ไทย)
function isThaiText(text) {
  const thai = text.match(/[ก-๎]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return thai > latin && thai >= 20;
}

function splitText(text) {
  const lines = normalizeNewlines(text).split('\n');
  const headingIndexes = lines.map((l, i) => (CHAPTER_HEADING.test(l) ? i : -1)).filter((i) => i !== -1);
  if (headingIndexes.length < 2) return [lines.join('\n').trim()].filter(Boolean);

  const starts = headingIndexes[0] > 0 ? [0, ...headingIndexes] : headingIndexes;
  const parts = starts.map((start, i) => ({
    text: lines.slice(start, starts[i + 1] ?? lines.length).join('\n').trim(),
    preamble: start === 0 && headingIndexes[0] > 0,
  }));
  return parts
    .filter(({ text: part, preamble }) => {
      if (!part) return false;
      if (preamble) return countWords(part) >= MIN_PREAMBLE_WORDS || hasSentence(part);
      return nonEmptyLines(part) > 1; // หัวตอนล้วน (ซ้ำกับหัวถัดไป) ไม่ใช่ตอน
    })
    .map(({ text: part }) => part);
}

// items = [{ text, name? }] (หนึ่ง item = ไฟล์หนึ่งไฟล์หรือข้อความที่วางหนึ่งครั้ง)
// คืนรายการตอน [{ title, text, number, words, hash }] เรียงตามเลขตอนถ้าทุกไฟล์มีเลข ไม่งั้นตามลำดับที่ส่งมา
function splitItems(items) {
  const files = items.map((item, index) => ({
    index,
    name: typeof item?.name === 'string' ? item.name : '',
    text: typeof item?.text === 'string' ? cleanWebText(stripMarkdownLinks(item.text)) : '',
  }));
  const numbered = files.map((f) => ({ ...f, number: chapterNumberOf(f.name, titleOf(f.text, f.name)) }));
  if (numbered.length > 1 && numbered.every((f) => f.number !== null)) {
    numbered.sort((a, b) => a.number - b.number || a.index - b.index);
  }

  const chapters = [];
  for (const file of numbered) {
    const parts = splitText(stripTitlePrefix(file.text));
    for (const part of parts) {
      const { title, number } = chapterInfoOf(part, parts.length === 1 ? file.name : '');
      chapters.push({
        title,
        text: part,
        number,
        words: countWords(part),
        hash: hashSource(part),
      });
    }
  }
  return chapters;
}

module.exports = {
  isThaiText,
  stripTitlePrefix,
  CHAPTER_HEADING,
  looksLikeTitle,
  splitText,
  splitItems,
  titleOf,
  chapterInfoOf,
  translatedTitleOf,
  normalizeTranslatedHeading,
  chapterNumberOf,
  countWords,
  hashSource,
};
