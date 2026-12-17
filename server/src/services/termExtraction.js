// Glossary อัตโนมัติ: Gemini ส่งคำแปลมาก่อน แล้วต่อท้ายด้วยเส้นแบ่ง + รายการศัพท์ใหม่ (JSON) ในคำตอบเดียวกัน
// ไฟล์นี้ (1) แยกคำแปลออกจากรายการศัพท์ระหว่าง stream (2) ตรวจศัพท์ก่อนบันทึก
const { KINDS, singularize } = require('./glossary');
const { aliasNames, FORMS } = require('./characterProfile');

const TERMS_MARKER = '<<<NMT_TERMS>>>';
const MAX_NEW_TERMS = 15;

// คำสั่งต่อท้าย systemInstruction เมื่อเลือกเรื่องไว้ (ถึงจะจดศัพท์ได้)
const TERMS_INSTRUCTION = [
  `After the complete translation, output a new line containing exactly ${TERMS_MARKER} and then a JSON array (no Markdown, no code fences).`,
  `List up to ${MAX_NEW_TERMS} proper nouns and in-world special terms from THIS chapter that are NOT already in the glossary above:`,
  'character names, place names, organizations, titles, skills/abilities, ranks, items, and invented concepts of this story.',
  'Never list ordinary dictionary words (e.g. monster, coffee, police) unless the story uses them as a special named term.',
  'Each element: {"source": "exact spelling as in the source text", "target": "the exact Thai you used in your translation",',
  '"kind": "character" | "group" (clan, family, organization) | "place" | "skill" | "item" | "term", "form": "translate" | "transliterate" (whether your Thai translates the meaning or spells out the sound), "note": "Thai note, 1-2 short sentences: what or who this is in the story and why this Thai fits (e.g. a rank vs. a personal name); for characters also gender, role, and how they speak"}.',
  'For characters only, also add "profile": {"gender": "male" | "female", "world": "modern" | "ancient" (the world the character comes from), "role": "short Thai role", "self": "Thai pronoun the character uses for self", "others": "Thai pronouns used for others, separated by /"}. Fill a field only if this chapter clearly shows it, and give only pronouns that this character (not other speakers) actually uses in your translation, at most two per field; omit the rest. Add "group": "source name of the clan/organization" only if this chapter states the membership. Add "present": true only if the character is physically in a scene of this chapter, not merely mentioned or remembered.',
  'If this chapter itself makes it explicit that a name belongs to a character already in the glossary (nickname, real name, or True Name), also put "sameAs": "that character\'s source name" and "nameType": "real" | "nick" | "true" in the profile; never use knowledge from outside this chapter, and do not list a known rank plus a known name (e.g. Master Jet) as a new character.',
  'If there is nothing new, output []. The translation itself must not mention this list.',
].join(' ');

// เฟส 3.10 E: ตัวละครที่รู้จักแล้วแต่ยังไม่มีสรรพนาม → ให้ AI เสนอ (ส่งมาใน JSON เดียวกัน)
const profileWantedInstruction = (names) =>
  `These characters are already in the glossary but have no voice data yet: ${names.join(', ')}. For each one who speaks or thinks in this chapter, also add an element {"source": "exact name as listed", "kind": "character", "profile": {...}} to the same JSON array, following the same profile rules.`;

// ---------- ส่วนท้ายคำตอบ (เฟส 3): สรุปตอน + โน้ตสไตล์ที่เสนอ ----------
// คำตอบหนึ่งครั้ง = คำแปล → <<<NMT_TERMS>>> JSON → <<<NMT_SUMMARY>>> สรุป → (<<<NMT_STYLE>>> โน้ตสไตล์)
// แปลรวดหลายตอน: สรุปทีละส่วน <<<NMT_SUMMARY 1>>>, <<<NMT_SUMMARY 2>>> ...
const SUMMARY_MARKER = '<<<NMT_SUMMARY>>>';
const STYLE_MARKER = '<<<NMT_STYLE>>>';
const MAX_SUMMARY = 1000;
const MAX_STYLE = 1000;
// เส้นแบ่งที่บอกว่า "คำแปลจบแล้ว" (เจออันไหนก่อนก็ตัดตรงนั้น เผื่อโมเดลข้ามส่วนศัพท์ไปเลย)
const TAIL_STARTS = [TERMS_MARKER, '<<<NMT_SUMMARY', STYLE_MARKER];
// เก็บท้ายไว้ไม่ส่งขึ้นจอเท่าความยาวเส้นแบ่งที่ยาวที่สุด − 1 (พอสำหรับเส้นแบ่งที่ถูกตัดคร่อมสองก้อน)
const HOLDBACK = Math.max(...TAIL_STARTS.map((m) => m.length)) - 1;

const SUMMARY_INSTRUCTION = [
  `Then output a new line containing exactly ${SUMMARY_MARKER} followed by a short summary of THIS chapter in Thai (3–5 sentences, plain text, no Markdown).`,
  'It will be given to the translator of the next chapter as context, so state: who is in the scene and their situation, how the main characters address each other (Thai pronouns you used), what happened, and where the chapter ends.',
  'Use the same Thai names and terms as in your translation.',
].join(' ');

const batchSummaryInstruction = (count) =>
  [
    `Then, for each chapter in order, output a new line containing exactly <<<NMT_SUMMARY n>>> (n = 1 to ${count}) followed by a short summary of that chapter in Thai (3–5 sentences, plain text).`,
    'Each summary states who is in the scene, how the main characters address each other (Thai pronouns you used), what happened, and where the chapter ends.',
  ].join(' ');

const STYLE_INSTRUCTION = [
  `Finally output a new line containing exactly ${STYLE_MARKER} followed by a proposed writing-style note for translating this series into Thai (plain text, in Thai, at most 6 short lines, one aspect per line):`,
  'the narration (point of view, the narrator\'s voice such as dry or sarcastic), the atmosphere and mood, sentence rhythm (e.g. short lines in action, long descriptive passages), the vocabulary register that fits the setting, and how humor or tension should land.',
  'Describe how to write, not what happens, and do not list characters\' pronouns (the chapter summaries cover those).',
  'Base it only on what the translated text shows.',
].join(' ');

const PREVIOUS_SUMMARY_LABEL = 'PREVIOUS CHAPTER SUMMARY (context only; do not translate or repeat it). Keep the same names, terms, and each character\'s pronouns:';

// ---------- แปลต่อจากที่ค้าง / บทยาวที่แบ่งส่วน (เฟส 3 ก้อน C) ----------
// แนบคำแปลส่วนต้นของตอนเดียวกันเป็นบริบท (ไม่ให้แปลซ้ำ) แล้วแปลเฉพาะ input ที่ต่อจากนั้น
const CONTINUATION_LABEL = [
  'CONTINUATION: the beginning of THIS chapter has already been translated (below, for context only — do not translate, repeat, or summarize it in your output).',
  'The input continues directly after it. Translate ONLY the input, and keep the same names, terms, the pronouns of each character, and the narration voice used below.',
  'Do not add a chapter heading; the input does not start with one.',
  'ALREADY TRANSLATED PART:',
].join(' ');
// สรุปตอน: ส่วนที่ต่อ = ส่วนสุดท้าย ต้องสรุปทั้งตอน (รวมส่วนต้น) · ส่วนกลางของบทยาว = ไม่ขอสรุป
const CONTINUATION_SUMMARY_NOTE = 'The chapter summary must cover the WHOLE chapter, including the already translated part above.';

// แยกส่วนท้ายเป็น { termsRaw, summaries: Map(เลขส่วน → ข้อความ, 0 = แปลเดี่ยว), style }
// ไม่บังคับให้เส้นแบ่งอยู่บรรทัดเดียว (โมเดลบางทีต่อ JSON ไว้บรรทัดเดียวกัน เช่น "<<<NMT_TERMS>>> [...]")
const TAIL_LINE = /<<<NMT_(TERMS|SUMMARY|STYLE)(?:[ \t]+(\d+))?>>>/g;
function parseTail(tailRaw) {
  const result = { termsRaw: null, summaries: new Map(), style: '' };
  if (!tailRaw) return result;
  // tailRaw เริ่มที่เส้นแบ่งแรก (รวมเส้นแบ่ง) · แต่ละส่วนยาวถึงเส้นแบ่งถัดไป
  const matches = [...tailRaw.matchAll(TAIL_LINE)];
  matches.forEach((match, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].index : tailRaw.length;
    const body = tailRaw.slice(match.index + match[0].length, end).trim();
    if (match[1] === 'TERMS' && result.termsRaw === null) result.termsRaw = body;
    else if (match[1] === 'SUMMARY' && body) {
      const n = match[2] ? Number(match[2]) : 0;
      if (!result.summaries.has(n)) result.summaries.set(n, cleanTailText(body, MAX_SUMMARY));
    } else if (match[1] === 'STYLE' && body && !result.style) result.style = cleanTailText(body, MAX_STYLE);
  });
  return result;
}

// ตัด code fence / Markdown หัวข้อที่โมเดลอาจใส่มา และจำกัดความยาว
function cleanTailText(text, max) {
  return text
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```\s*$/, '')
    .replace(/^#+\s*/gm, '')
    .trim()
    .slice(0, max);
}

// ตัดคำแปลออกจากส่วนท้าย (ศัพท์/สรุป/โน้ตสไตล์) ระหว่าง stream: ส่งต่อเฉพาะข้อความก่อนเส้นแบ่งแรก
// เก็บท้ายข้อความไว้ (holdback) เผื่อเส้นแบ่งถูกตัดคร่อมระหว่างสองก้อน เช่น "<<<NMT_" + "TERMS>>>"
function findTailStart(buffer, from) {
  let best = -1;
  for (const marker of TAIL_STARTS) {
    const index = buffer.indexOf(marker, from);
    if (index !== -1 && (best === -1 || index < best)) best = index;
  }
  return best;
}

function createTermsSplitter() {
  let buffer = '';
  let markerIndex = -1;
  let emitted = 0;

  return {
    // รับก้อนใหม่ คืนข้อความที่ส่งให้ผู้ใช้เห็นได้แล้ว (อาจเป็น '' )
    push(chunk) {
      buffer += chunk;
      if (markerIndex === -1) markerIndex = findTailStart(buffer, Math.max(0, emitted - HOLDBACK));
      const safeEnd = markerIndex !== -1 ? markerIndex : Math.max(emitted, buffer.length - HOLDBACK);
      const out = buffer.slice(emitted, safeEnd);
      emitted = safeEnd;
      return out;
    },
    // จบ stream: คืนส่วนที่ยังค้าง + คำแปลเต็ม + ข้อความดิบของส่วนศัพท์ (ถ้ามี)
    finish() {
      const end = markerIndex !== -1 ? markerIndex : buffer.length;
      const rest = buffer.slice(emitted, end);
      emitted = end;
      // tail = ส่วนท้ายทั้งก้อน (รวมเส้นแบ่ง) · termsRaw/summaries/style = แยกแล้ว
      const tail = markerIndex !== -1 ? buffer.slice(markerIndex) : null;
      const { termsRaw, summaries, style } = parseTail(tail);
      return {
        rest,
        translation: buffer.slice(0, end).trimEnd(),
        termsRaw,
        summaries,
        summary: summaries.get(0) ?? '',
        style,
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

// เฟส 3.10: "ยศ + ชื่อ" ที่รู้จักทั้งคู่แล้ว (Master + Jet) ไม่ต้องจดเป็นตัวละครใหม่
function isRankedName(source, entries) {
  const lower = source.toLowerCase();
  const names = entries.filter((e) => e.kind === 'character').flatMap((e) => [e.source, ...aliasNames(e)]).map((n) => n.toLowerCase());
  const ranks = new Set(entries.filter((e) => e.kind !== 'character').map((e) => e.source.toLowerCase()));
  return names.some((name) => lower.endsWith(` ${name}`) && ranks.has(lower.slice(0, -name.length - 1).trim()));
}

// rejectedSources = คำที่ผู้ใช้เคยลบทิ้ง (ไม่จดซ้ำอีก)
function validateNewTerms(candidates, { sourceText, translation, existingSources = [], rejectedSources = [], requireTarget = true, knownEntries = [] }) {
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

    if (kind === 'character' && isRankedName(source, knownEntries)) continue;
    const latin = /^[A-Za-z]/.test(source);
    if (latin && !/[A-Z]/.test(source)) continue;
    // ต้องเจอในเนื้อเรื่อง ไม่ใช่แค่ในชื่อตอน
    const sourceFound = latin
      ? new RegExp(`\\b${escapeRegex(source)}`, 'i').test(body)
      : body.includes(source);
    if (!sourceFound || (requireTarget && !translation.includes(target))) continue;

    // คำเดี่ยวที่โผล่ในต้นฉบับแบบตัวพิมพ์เล็กด้วย = คำธรรมดา (เช่น "Trial" กับ "trial") ไม่ใช่ชื่อเฉพาะ
    // ยกเว้นชื่อตัวละคร เพราะชื่อคนหลายชื่อเป็นคำธรรมดาด้วย (Rain / rain)
    if (latin && kind !== 'character' && !/\s/.test(source) && source !== source.toLowerCase()) {
      if (new RegExp(`\\b${escapeRegex(source.toLowerCase())}(?:s|es)?\\b`).test(body)) continue;
    }
    // 17 ธ.ค. 2026: โน้ตยาวขึ้นให้ AI เขียนเหตุผล (เดิม 200) · form = แปล/ทับศัพท์ ('' = ไม่บอก)
    const note = typeof item.note === 'string' ? item.note.trim().slice(0, 300) : '';
    const form = FORMS.includes(item.form) ? item.form : '';
    seen.add(source.toLowerCase());
    result.push({ source, target, kind, note, ...(form ? { form } : {}) });
  }
  return result;
}

module.exports = {
  TERMS_MARKER,
  TERMS_INSTRUCTION,
  profileWantedInstruction,
  SUMMARY_MARKER,
  STYLE_MARKER,
  SUMMARY_INSTRUCTION,
  STYLE_INSTRUCTION,
  PREVIOUS_SUMMARY_LABEL,
  CONTINUATION_LABEL,
  CONTINUATION_SUMMARY_NOTE,
  batchSummaryInstruction,
  parseTail,
  MAX_NEW_TERMS,
  createTermsSplitter,
  splitTranslationAndTerms,
  parseTermsJson,
  validateNewTerms,
  splitHeading,
};
