require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');
const { withRetry } = require('../utils/retry');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const BASE_RULES = `Return only the translated text. Do not include explanations, Markdown, labels, quotes, notes, or alternative translations. Infer each speaker's gender and emotional tone from context (names, dialogue cues, situation), and use natural Thai pronouns, sentence-ending particles, and register that match — do not default to one fixed tone throughout.`;

const PROFILES = {
  novel: `${BASE_RULES} Translate as literary Thai prose suitable for a published novel. Preserve the original paragraph breaks and text structure exactly. Allow long, descriptive sentences where the source text is long and descriptive — do not simplify or shorten for brevity.`,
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