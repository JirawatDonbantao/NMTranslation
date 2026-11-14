// รายการโมเดล Gemini ที่ใช้แปล เรียงตามลำดับที่จะลอง (ตัวแรก = ตัวหลัก ที่เหลือ = สำรอง)
// โควตาฟรีนับ "ต่อโปรเจกต์ ต่อโมเดล" ตัวหนึ่งหมด ตัวอื่นยังใช้ได้ → ระบบสลับไปตัวถัดไปเอง
// ลิมิตมาจากหน้า Rate Limit ใน AI Studio ของโปรเจกต์นี้ (14 พ.ย. 2026) ถ้า Google เปลี่ยน ให้แก้ที่นี่
//
// rpm / rpd = ลิมิตคำขอต่อนาที / ต่อวัน (วัน = รอบเที่ยงคืนเวลาแปซิฟิก)
// thinking  = ระดับการคิดที่ส่งไป (null = ไม่ส่ง ให้โมเดลใช้ค่าเริ่มต้นของมันเอง ใช้กับตัวที่ยังไม่รู้ว่ารองรับ LOW ไหม)
// tier      = 'quality' (แปลดี ใช้ในลำดับปกติ) | 'lite' (โควตาเยอะแต่ยังไม่ได้วัดคุณภาพภาษาไทย)
const MODELS = {
  'gemini-3.6-flash': { label: 'Gemini 3.6 Flash', rpm: 5, rpd: 20, thinking: 'LOW', tier: 'quality' },
  'gemini-3.8-flash': { label: 'Gemini 3.8 Flash', rpm: 5, rpd: 20, thinking: 'LOW', tier: 'quality' },
  'gemini-4-hydrogen': { label: 'Gemini 4 Hydrogen', rpm: 5, rpd: 20, thinking: null, tier: 'quality' },
  'gemini-3-flash-preview': { label: 'Gemini 3 Flash', rpm: 5, rpd: 20, thinking: 'LOW', tier: 'quality' },
  'gemini-3.5-flash-lite': { label: 'Gemini 3.5 Flash Lite', rpm: 15, rpd: 500, thinking: null, tier: 'lite' },
  'gemini-3.1-flash-lite': { label: 'Gemini 3.1 Flash Lite', rpm: 15, rpd: 500, thinking: null, tier: 'lite' },
};

// ลำดับเริ่มต้น: เฉพาะโมเดลคุณภาพ (รุ่น lite ยังไม่เปิดจนกว่าจะทดสอบคุณภาพภาษาไทยแล้ว)
const DEFAULT_CHAIN = ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3-flash-preview'];

// เปลี่ยนลำดับได้ด้วย env เช่น GEMINI_MODELS=gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite
// ระดับการคิดของโมเดลที่ตั้ง thinking ไว้ ปรับรวมได้ด้วย GEMINI_THINKING_LEVEL (เดิม)
function getModelChain() {
  const ids = (process.env.GEMINI_MODELS || DEFAULT_CHAIN.join(','))
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const unknown = ids.filter((id) => !MODELS[id]);
  if (unknown.length) {
    throw new Error(`GEMINI_MODELS มีโมเดลที่ไม่รู้จัก: ${unknown.join(', ')} (เพิ่มใน server/src/config/models.js ก่อน)`);
  }
  const thinkingOverride = process.env.GEMINI_THINKING_LEVEL?.toUpperCase();
  return ids.map((id) => {
    const model = { id, ...MODELS[id] };
    if (model.thinking && thinkingOverride) model.thinking = thinkingOverride;
    return model;
  });
}

module.exports = { MODELS, DEFAULT_CHAIN, getModelChain };
