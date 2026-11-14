// Glossary อัตโนมัติ: Gemini ส่งคำแปลมาก่อน แล้วต่อท้ายด้วยเส้นแบ่ง + รายการศัพท์ใหม่ (JSON) ในคำตอบเดียวกัน
// ไฟล์นี้ (1) แยกคำแปลออกจากรายการศัพท์ระหว่าง stream (2) ตรวจศัพท์ก่อนบันทึก
const { KINDS, singularize } = require('./glossary');

const TERMS_MARKER = '<<<NMT_TERMS>>>';
const MAX_NEW_TERMS = 15;

// คำสั่งต่อท้าย systemInstruction เมื่อเลือกเรื่องไว้ (ถึงจะจดศัพท์ได้)
const TERMS_INSTRUCTION = [
  `After the complete translation, output a new line containing exactly ${TERMS_MARKER} and then a JSON array (no Markdown, no code fences).`,
  `List up to ${MAX_NEW_TERMS} proper nouns and in-world special terms from THIS chapter that are NOT already in the glossary above:`,
  'character names, place names, organizations, titles, skills/abilities, ranks, items, and invented concepts of this story.',
  'Never list ordinary dictionary words (e.g. monster, coffee, police) unless the story uses them as a special named term.',
  'Each element: {"source": "exact spelling as in the source text", "target": "the exact Thai you used in your translation",',
  '"kind": "character" | "place" | "skill" | "item" | "term", "note": "Thai note; for characters: gender, role, and how they speak"}.',
  'If there is nothing new, output []. The translation itself must not mention this list.',
].join(' ');

// ตัดคำแปลออกจากส่วนศัพท์ระหว่าง stream: ส่งต่อเฉพาะข้อความก่อนเส้นแบ่ง
// เก็บท้ายข้อความไว้ (holdback) เผื่อเส้นแบ่งถูกตัดคร่อมระหว่างสองก้อน เช่น "<<<NMT_" + "TERMS>>>"
function createTermsSplitter() {
  let buffer = '';
  let markerIndex = -1;
  let emitted = 0;

  return {
    // รับก้อนใหม่ คืนข้อความที่ส่งให้ผู้ใช้เห็นได้แล้ว (อาจเป็น '' )
    push(chunk) {
      buffer += chunk;
      if (markerIndex === -1) markerIndex = buffer.indexOf(TERMS_MARKER, Math.max(0, emitted - TERMS_MARKER.length));
      const safeEnd = markerIndex !== -1 ? markerIndex : Math.max(emitted, buffer.length - (TERMS_MARKER.length - 1));
      const out = buffer.slice(emitted, safeEnd);
      emitted = safeEnd;
      return out;
    },
    // จบ stream: คืนส่วนที่ยังค้าง + คำแปลเต็ม + ข้อความดิบของส่วนศัพท์ (ถ้ามี)
    finish() {
      const end = markerIndex !== -1 ? markerIndex : buffer.length;
      const rest = buffer.slice(emitted, end);
      emitted = end;
      return {
        rest,
        translation: buffer.slice(0, end).trimEnd(),
        termsRaw: markerIndex !== -1 ? buffer.slice(markerIndex + TERMS_MARKER.length) : null,
      };
    },
  };
}

// แยกจากข้อความเต็ม (ใช้ตอนไม่ได้ stream เช่นในสคริปต์)
function splitTranslationAndTerms(fullText) {
  const splitter = createTermsSplitter();
  splitter.push(fullText);
  const { translation, termsRaw } = splitter.finish();
  return { translation, termsRaw };
}

function parseTermsJson(termsRaw) {
  if (!termsRaw) return [];
  const cleaned = termsRaw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end <= start) return [];
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ตรวจศัพท์ที่ Gemini เสนอ ก่อนบันทึกเข้า Glossary ของเรื่อง
// - source ต้องอยู่ในต้นฉบับจริง และ target ต้องอยู่ในคำแปลจริง (กัน Gemini แต่งขึ้นมาเอง)
// - คำละติน (อังกฤษ) ต้องมีตัวพิมพ์ใหญ่ เพราะชื่อเฉพาะ/ศัพท์ในเรื่องขึ้นต้นตัวใหญ่ คำธรรมดาตัวเล็กจะถูกตัดทิ้ง
// - ไม่ซ้ำกับศัพท์ที่มีอยู่แล้ว (ไม่สนตัวพิมพ์) และไม่ซ้ำกันเอง
// บรรทัดชื่อตอน (Chapter 2: The Gatekeeper) — ศัพท์ที่มีแค่ในชื่อตอนไม่ควรถูกจด
const HEADING = /^\s*(chapter|ch\.|episode|ep\.|prologue|epilogue|side story|interlude|book|volume|vol\.|part)\b/i;

function splitHeading(sourceText) {
  const lines = sourceText.split(/\r?\n/);
  const firstIndex = lines.findIndex((l) => l.trim());
  if (firstIndex === -1 || !HEADING.test(lines[firstIndex])) return { heading: '', body: sourceText };
  return { heading: lines[firstIndex], body: lines.slice(firstIndex + 1).join('\n') };
}

// rejectedSources = คำที่ผู้ใช้เคยลบทิ้ง (ไม่จดซ้ำอีก)
function validateNewTerms(candidates, { sourceText, translation, existingSources = [], rejectedSources = [] }) {
  const seen = new Set([...existingSources, ...rejectedSources].map((s) => s.toLowerCase()));
  const { body } = splitHeading(sourceText);
  const result = [];

  for (const item of candidates) {
    if (result.length >= MAX_NEW_TERMS) break;
    const kind = KINDS.includes(item?.kind) ? item.kind : 'term';
    // ตัด "The " ข้างหน้าทิ้ง (Gemini ชอบส่ง "The Lantern Ward") ให้จับได้ทั้งแบบมีและไม่มี The
    // และแปลงพหูพจน์เป็นเอกพจน์ (Memories → Memory) ยกเว้นชื่อตัวละคร
    const rawSource = typeof item?.source === 'string' ? item.source.trim().replace(/^the\s+/i, '') : '';
    const source = kind === 'character' ? rawSource : singularize(rawSource, sourceText);
    const target = typeof item?.target === 'string' ? item.target.trim() : '';
    if (!source || !target || source.length > 60 || target.length > 60) continue;
    if (seen.has(source.toLowerCase())) continue;

    const latin = /^[A-Za-z]/.test(source);
    if (latin && !/[A-Z]/.test(source)) continue;
    // ต้องเจอในเนื้อเรื่อง ไม่ใช่แค่ในชื่อตอน
    const sourceFound = latin
      ? new RegExp(`\\b${escapeRegex(source)}`, 'i').test(body)
      : body.includes(source);
    if (!sourceFound || !translation.includes(target)) continue;

    // คำเดี่ยวที่โผล่ในต้นฉบับแบบตัวพิมพ์เล็กด้วย = คำธรรมดา (เช่น "Trial" กับ "trial") ไม่ใช่ชื่อเฉพาะ
    // ยกเว้นชื่อตัวละคร เพราะชื่อคนหลายชื่อเป็นคำธรรมดาด้วย (Rain / rain)
    if (latin && kind !== 'character' && !/\s/.test(source) && source !== source.toLowerCase()) {
      if (new RegExp(`\\b${escapeRegex(source.toLowerCase())}(?:s|es)?\\b`).test(body)) continue;
    }
    const note = typeof item.note === 'string' ? item.note.trim().slice(0, 200) : '';
    seen.add(source.toLowerCase());
    result.push({ source, target, kind, note });
  }
  return result;
}

module.exports = {
  TERMS_MARKER,
  TERMS_INSTRUCTION,
  MAX_NEW_TERMS,
  createTermsSplitter,
  splitTranslationAndTerms,
  parseTermsJson,
  validateNewTerms,
  splitHeading,
};
