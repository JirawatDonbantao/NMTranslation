// ตัวเรียกโมเดลหนึ่งครั้ง (ไม่มี retry ไม่มีสลับโมเดล — เรื่องพวกนั้นอยู่ใน geminiTranslate.js)
// แยกเป็นไฟล์เดียวเพื่อ (1) test แทนที่ด้วยตัวปลอมได้ (2) V2 เพิ่มผู้ให้บริการอื่นที่หน้าตาเดียวกันได้
// callModel({ model, systemInstruction, text, onChunk, signal }) → { text, finishReason, blockReason, usage, chunksEmitted }
require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function callModel({ model, systemInstruction, text, onChunk, signal }) {
  const config = { systemInstruction, abortSignal: signal };
  if (model.thinking) config.thinkingConfig = { thinkingLevel: model.thinking };
  const request = { model: model.id, contents: text, config };

  let fullText = '';
  let finishReason;
  let blockReason;
  let usage;
  let chunksEmitted = 0;

  if (onChunk) {
    try {
      const stream = await ai.models.generateContentStream(request);
      for await (const chunk of stream) {
        const piece = chunk.text;
        if (piece) {
          fullText += piece;
          chunksEmitted += 1;
          onChunk(piece);
        }
        finishReason = chunk.candidates?.[0]?.finishReason ?? finishReason;
        blockReason = chunk.promptFeedback?.blockReason ?? blockReason;
        usage = chunk.usageMetadata ?? usage;
      }
    } catch (error) {
      // บอกคนเรียกว่ามีข้อความออกไปถึงผู้ใช้แล้วหรือยัง (ถ้าออกไปแล้ว สลับโมเดลไม่ได้ เพราะคำแปลจะซ้ำ)
      error.chunksEmitted = chunksEmitted;
      throw error;
    }
  } else {
    const response = await ai.models.generateContent(request);
    fullText = response.text ?? '';
    finishReason = response.candidates?.[0]?.finishReason;
    blockReason = response.promptFeedback?.blockReason;
    usage = response.usageMetadata;
  }
  return { text: fullText, finishReason, blockReason, usage, chunksEmitted };
}

module.exports = { callModel };
