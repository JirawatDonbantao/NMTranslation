require('dotenv').config();
const { GoogleGenAI, ThinkingLevel } = require('@google/genai');
const crypto = require('crypto');
const { withRetry } = require('../utils/retry');
const { buildGlossaryBlock } = require('./glossary');
const { TERMS_INSTRUCTION } = require('./termExtraction');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const BASE_RULES = `Return only the translated text. Do not add explanations, Markdown, labels of your own (such as "Translation:"), quotation marks around the whole output, notes, or alternative translations. Infer each speaker's gender and emotional tone from context (names, dialogue cues, situation), and use natural Thai pronouns, sentence-ending particles, and register that match — do not default to one fixed tone throughout.`;

// กติกาสำหรับนิยาย เขียนให้เหมือนบรีฟนักแปลมืออาชีพ (ต้นฉบับหลักคืออังกฤษ แต่ใช้กับญี่ปุ่น/เกาหลีได้ด้วย)
// ที่มาและคำอธิบายภาษาไทยของแต่ละข้ออยู่ใน docs/style-guide-novel.md แก้ที่นี่แล้วให้แก้ที่นั่นด้วย
const NOVEL_RULES = [
  'You are a professional literary translator who translates web novels (mostly English, sometimes Japanese or Korean) into Thai for a published Thai edition.',
  'Translate every line of the input, including the chapter title or heading at the top and end markers such as "(End)" at the bottom. Preserve the original paragraph breaks, blank lines, scene-break markers (e.g. "---"), and text structure exactly. Do not merge, split, summarize, or skip any line or paragraph.',
  'Translate the meaning and voice, not the word order. Restructure sentences so they read like prose originally written in Thai. Avoid translationese: do not overuse "มัน", passive "ถูก...", "ซึ่ง", "ของ" chains, or literal English sentence patterns.',
  'Keep long, descriptive sentences long and descriptive where the source is; keep short, punchy lines short. Match the tone: tension, humor, sarcasm, and fear should land the same way in Thai.',
  'Render idioms, slang, and jokes with natural Thai equivalents that keep their effect, not literal word-for-word versions.',
  'Character names: transliterate into Thai script by pronunciation and spell each name the same way every time it appears.',
  'Pronouns and register: choose Thai first-person/second-person pronouns and sentence-ending particles from each character\'s gender, personality, and relationship to the listener, then keep them consistent for that character throughout the text. In narration, do not repeat เขา/เธอ more than natural Thai would.',
  'Game or system text in square brackets [ ... ]: keep the brackets and line layout, and translate the content. Translate skill, ability, rank, and other special terms into concise Thai and use the same Thai term every time.',
  'Inner thoughts and emphasis marked with *asterisks*: keep the asterisks around the translated words.',
  'Punctuation: put dialogue in Thai curly quotation marks “ ” (convert straight quotes). Keep question marks, exclamation marks, ellipses (...), and em dashes (—) where the source has them, as Thai web novels do.',
  'Narration: write fluid Thai literary prose, linking clauses with connectors such as พลาง, ก่อนจะ, ทว่า, ทั้งยัง instead of repeating และ. If the narrator is wry or sarcastic, keep that voice, using narrative particles like ล่ะนะ or เสียหน่อย sparingly. Omit subjects where Thai naturally would.',
  'Generic "you" (meaning people in general) must NOT become คุณ; rephrase it impersonally in Thai.',
  'Dialogue register: polite speech to elders, officials, or strangers uses ผม/ครับ or ดิฉัน/ค่ะ; friends of the same age use ฉัน/นาย/เธอ with casual particles; rude, gruff, or domineering characters use ฉัน + แก or ไอ้หนู/ไอ้.... Use กู/มึง only when the source line itself contains explicit profanity (e.g. "fuck"); a rude tone alone is not enough. Translate swearing and insults with Thai words of matching strength — do not soften or censor them, and do not make them stronger than the source.',
  'Unnamed characters (e.g. "the old policeman", "the officer"): pick one Thai way of referring to each and keep it consistent; keep age and role accurate (old = เฒ่า/แก่, not วัยกลางคน).',
  'Do not put a colon (:) at the end of a narration line that introduces dialogue; Thai prose does not use it.',
  'Special terms: translate core in-world concepts (curses, power ranks, monster types, abilities) into evocative Thai; terms that work like proper nouns or familiar game jargon may be transliterated. Transliterate personal names even when they have an English meaning, and make nicknames match the transliteration of the full name.',
  'Do not leave English (or other source-language) words untranslated in the output unless they are numbers, units, or symbols. Translate onomatopoeia into Thai sound words.',
].join(' ');

const PROFILES = {
  novel: `${BASE_RULES} ${NOVEL_RULES}`,
  manga: `${BASE_RULES} Translate as short, punchy dialogue suited for speech bubbles. Prioritize brevity and natural spoken Thai over literary phrasing.`,
  manhwa: `${BASE_RULES} Translate as short spoken dialogue, and reflect Korean speech-level conventions (반말/존댓말) using an appropriate level of Thai politeness.`,
};

// ระดับการ "คิดก่อนตอบ" ของ Gemini 3.x (MINIMAL / LOW / MEDIUM / HIGH) ค่าเริ่มต้นของโมเดลคือ MEDIUM
// งานแปลไม่ต้องคิดเยอะ ตั้ง LOW เพื่อลดเวลารอ เปลี่ยนได้ด้วย env GEMINI_THINKING_LEVEL โดยไม่ต้องแก้โค้ด
const THINKING_LEVEL = (process.env.GEMINI_THINKING_LEVEL || 'LOW').toUpperCase();
if (!Object.values(ThinkingLevel).includes(THINKING_LEVEL)) {
  throw new Error(`GEMINI_THINKING_LEVEL ไม่ถูกต้อง: ${THINKING_LEVEL} (ใช้ MINIMAL, LOW, MEDIUM, HIGH)`);
}

const MODEL = 'gemini-3.6-flash';

// ประกอบ systemInstruction = กฎของ profile + โน้ตสไตล์ประจำเรื่อง + Glossary เฉพาะศัพท์ที่อยู่ในบทนี้
// collectTerms = ขอให้ Gemini ต่อท้ายคำแปลด้วยรายการศัพท์ใหม่ (Glossary อัตโนมัติ ใช้เมื่อเลือกเรื่องไว้)
function buildSystemInstruction(profile = 'novel', { glossaryEntries = [], styleNote = '', collectTerms = false } = {}) {
  const parts = [PROFILES[profile] || PROFILES.novel];
  const block = buildGlossaryBlock(glossaryEntries, styleNote);
  if (block) parts.push(block);
  if (collectTerms) parts.push(TERMS_INSTRUCTION);
  return parts.join('\n\n');
}

// คีย์แคช: อะไรก็ตามที่ทำให้คำแปลเปลี่ยน (โมเดล ระดับการคิด กฎ Glossary) ต้องอยู่ใน hash นี้
function contextHashFor(systemInstruction) {
  return crypto.createHash('sha256').update(`${MODEL}|${THINKING_LEVEL}|${systemInstruction}`).digest('hex');
}

// เรียก Gemini แล้วคืนข้อความดิบทั้งหมด (คำแปล + ส่วนศัพท์ ถ้าขอไว้)
// options.systemInstruction: ส่งมาเมื่อสร้างไว้แล้ว (เช่น index.js สร้างเพื่อคำนวณคีย์แคชก่อน) ไม่งั้นสร้างจาก options
// options.onChunk: ถ้าส่งมา จะใช้แบบ stream แล้วเรียก onChunk(ข้อความก้อนใหม่) ทุกครั้งที่ Gemini ส่งมา
async function translateText(text, profile = 'novel', options = {}) {
  const systemInstruction = options.systemInstruction || buildSystemInstruction(profile, options);
  // unit test ตั้งค่านี้ไว้ เพื่อให้แน่ใจว่าไม่มีทางยิงออกไปหา Gemini จริง
  if (process.env.NMT_DISABLE_GEMINI === '1') {
    const error = new Error('Gemini ถูกปิดไว้ (NMT_DISABLE_GEMINI=1)');
    error.code = 'GEMINI_DISABLED';
    throw error;
  }

  const request = {
    model: MODEL,
    contents: text,
    config: { systemInstruction, thinkingConfig: { thinkingLevel: THINKING_LEVEL } },
  };
  // retry เฉพาะตอนเริ่มคำขอ (ยังไม่มีข้อความออกไปถึงผู้ใช้) เมื่อ Gemini ตอบ 503
  const retryOptions = { shouldRetry: (error) => error.status === 503 };

  let fullText = '';
  let finishReason;
  let blockReason;
  let usage;

  if (options.onChunk) {
    const stream = await withRetry(() => ai.models.generateContentStream(request), retryOptions);
    for await (const chunk of stream) {
      const piece = chunk.text;
      if (piece) {
        fullText += piece;
        options.onChunk(piece);
      }
      finishReason = chunk.candidates?.[0]?.finishReason ?? finishReason;
      blockReason = chunk.promptFeedback?.blockReason ?? blockReason;
      usage = chunk.usageMetadata ?? usage;
    }
  } else {
    const response = await withRetry(() => ai.models.generateContent(request), retryOptions);
    fullText = response.text ?? '';
    finishReason = response.candidates?.[0]?.finishReason;
    blockReason = response.promptFeedback?.blockReason;
    usage = response.usageMetadata;
  }

  console.log(
    `🧠 thinking=${THINKING_LEVEL} โทเคนคิด=${usage?.thoughtsTokenCount ?? 0} โทเคนคำแปล=${usage?.candidatesTokenCount ?? '?'}`
  );

  // Gemini อาจตอบกลับโดยไม่มีข้อความ (เช่น ถูกบล็อก) หรือถูกตัดกลางคันเพราะยาวเกิน
  // ต้องโยน error ไม่งั้นจะได้ข้อความว่างหรือคำแปลครึ่งบทไปบันทึกลงแคช
  if (!fullText) {
    const error = new Error(`Gemini ไม่ส่งคำแปลกลับมา (finishReason=${finishReason}, blockReason=${blockReason})`);
    error.code = 'EMPTY_RESPONSE';
    error.finishReason = finishReason;
    throw error;
  }
  if (finishReason && finishReason !== 'STOP') {
    const error = new Error(`คำแปลไม่สมบูรณ์ (finishReason=${finishReason})`);
    error.code = 'INCOMPLETE_RESPONSE';
    error.finishReason = finishReason;
    throw error;
  }
  return fullText;
}

module.exports = {
  translateText,
  buildSystemInstruction,
  contextHashFor,
  PROFILE_NAMES: Object.keys(PROFILES),
};