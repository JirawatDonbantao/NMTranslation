// ตัวเรียกโมเดลหนึ่งครั้ง (ไม่มี retry ไม่มีสลับโมเดล — เรื่องพวกนั้นอยู่ใน geminiTranslate.js)
// แยกเป็นไฟล์เดียวเพื่อ (1) test แทนที่ด้วยตัวปลอมได้ (2) V2 เพิ่มผู้ให้บริการอื่นที่หน้าตาเดียวกันได้
// callModel({ model, systemInstruction, text, onChunk, signal, thinking }) → { text, finishReason, blockReason, usage, chunksEmitted }
require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

// ตัวเชื่อม Gemini ต่อคีย์ (เฟส 4.5: แต่ละบัญชีใช้คีย์ของตัวเอง) · จำไว้ไม่เกิน 50 คีย์
const clients = new Map();
function clientFor(apiKey) {
  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!clients.has(key)) {
    if (clients.size >= 50) clients.delete(clients.keys().next().value);
    clients.set(key, new GoogleGenAI({ apiKey: key }));
  }
  return clients.get(key);
}

// คีย์นี้ใช้ได้ไหม: ขอรายชื่อโมเดล 1 รายการ (ไม่นับโควตาการแปล) · ใช้ไม่ได้ = โยน error ของ Google (มี status)
async function checkKey(apiKey) {
  const pager = await clientFor(apiKey).models.list({ config: { pageSize: 1 } });
  return { ok: true, models: pager.page?.length ?? 0 };
}

// นิยายมีทุกแนว (ต่อสู้เลือดสาด สยองขวัญ ฉากผู้ใหญ่) → ปิดตัวกรอง 4 หมวดที่ปรับได้ ไม่ให้บล็อกคำแปล
// หมวดที่ Google ไม่ให้ปิด (PROHIBITED_CONTENT, SPII ฯลฯ) ยังบล็อกได้อยู่ → ระบบสลับโมเดล/แปลต่อจากที่ค้างจัดการต่อ
const SAFETY_SETTINGS = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
].map((category) => ({ category, threshold: 'BLOCK_NONE' }));

// thinking = ระดับการคิดสำหรับงานนี้ (เช่น เกลาบทใช้ MEDIUM) · ใช้เฉพาะโมเดลที่ตั้งระดับการคิดไว้ (รองรับ thinkingLevel)
async function callModel({ model, systemInstruction, text, onChunk, signal, thinking, apiKey }) {
  const ai = clientFor(apiKey);
  const config = { systemInstruction, abortSignal: signal, safetySettings: SAFETY_SETTINGS };
  if (model.thinking) config.thinkingConfig = { thinkingLevel: thinking || model.thinking };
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
      error.partialText = fullText; // ข้อความที่ได้ก่อนขาด (เฟส 3 ก้อน C: เก็บไว้แปลต่อ)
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

module.exports = { callModel, checkKey, SAFETY_SETTINGS };
