require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const SYSTEM_INSTRUCTION = 'You are a translation engine. Translate the input text into natural Thai while preserving the original meaning and tone. Return only the translated text. Do not include explanations, Markdown, labels, quotes, notes, or alternative translations.';

async function translateText(text) {
  const response = await ai.models.generateContent({
    model: 'gemini-3.6-flash',
    contents: text,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
    },
  });
  return response.text;
}

module.exports = { translateText };