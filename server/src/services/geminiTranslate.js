require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');
const { withRetry } = require('../utils/retry');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const BASE_RULES = `Return only the translated text. Do not add explanations, Markdown, labels of your own (such as "Translation:"), quotes, notes, or alternative translations. Infer each speaker's gender and emotional tone from context (names, dialogue cues, situation), and use natural Thai pronouns, sentence-ending particles, and register that match — do not default to one fixed tone throughout.`;

// กติกาสำหรับนิยาย เขียนให้เหมือนบรีฟนักแปลมืออาชีพ (ต้นฉบับหลักคืออังกฤษ แต่ใช้กับญี่ปุ่น/เกาหลีได้ด้วย)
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
  'Do not leave English (or other source-language) words untranslated in the output unless they are numbers, units, or symbols. Translate onomatopoeia into Thai sound words.',
].join(' ');

const PROFILES = {
  novel: `${BASE_RULES} ${NOVEL_RULES}`,
  manga: `${BASE_RULES} Translate as short, punchy dialogue suited for speech bubbles. Prioritize brevity and natural spoken Thai over literary phrasing.`,
  manhwa: `${BASE_RULES} Translate as short spoken dialogue, and reflect Korean speech-level conventions (반말/존댓말) using an appropriate level of Thai politeness.`,
};

async function translateText(text, profile = 'novel') {
  const systemInstruction = PROFILES[profile] || PROFILES.novel;

  const response = await withRetry(
    () =>
      ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: text,
        config: { systemInstruction },
      }),
    { shouldRetry: (error) => error.status === 503 }
  );
  return response.text;
}

module.exports = { translateText, PROFILE_NAMES: Object.keys(PROFILES) };