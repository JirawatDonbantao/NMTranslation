require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const SYSTEM_INSTRUCTION = 'You are a translation engine. Translate the input text into natural Thai while preserving the original meaning and tone. Return only the translated text. Do not include explanations, Markdown, labels, quotes, notes, or alternative translations.';

async function main() {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: '',
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
      },
    });
    console.log(response.text);
  } catch (error) {
    console.error('เกิดข้อผิดพลาด:', error.message);
  }
}

main();