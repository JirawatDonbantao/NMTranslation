// สมุดบันทึกคำขอที่ส่งไป Gemini + สถานะโควตาของแต่ละโมเดล
// Google นับคำขอที่ error ด้วย (เห็นจริง 22/20 ในหน้า Rate Limit) จึงต้องบันทึก "ทุกครั้งที่ยิง" ไม่ใช่แค่ตอนสำเร็จ
const db = require('./client');
const { quotaDay } = require('../utils/quotaDay');
const { currentOwner } = require('../services/owner');
// แยกตามเจ้าของ (4.3c): แต่ละบัญชีใช้คีย์ Gemini ของตัวเอง โควตาจึงนับแยกกัน

async function recordCall({ model, ok, status = null, inputTokens = null, outputTokens = null, durationMs = null, at = Date.now() }) {
  await db.run(
    `INSERT INTO api_usage (owner_id, model, quota_day, ok, status, input_tokens, output_tokens, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [currentOwner(), model, quotaDay(at), ok ? 1 : 0, status === null ? null : String(status), inputTokens, outputTokens, durationMs, at]
  );
}

async function countToday(model, at = Date.now()) {
  return (await db.get('SELECT COUNT(*) AS n FROM api_usage WHERE owner_id = ? AND model = ? AND quota_day = ?', [currentOwner(), model, quotaDay(at)])).n;
}

async function countLastMinute(model, at = Date.now()) {
  return (await db.get('SELECT COUNT(*) AS n FROM api_usage WHERE owner_id = ? AND model = ? AND created_at > ?', [currentOwner(), model, at - 60_000])).n;
}

// Google ตอบ 429 → จดว่าโมเดลนี้ใช้ไม่ได้ถึงเมื่อไร (ข้ามไปใช้ตัวอื่นแทน ไม่ยิงซ้ำให้เสียโควตา)
async function markExhausted(model, untilMs) {
  await db.run(
    `INSERT INTO model_state (owner_id, model, exhausted_until) VALUES (?, ?, ?)
     ON CONFLICT (owner_id, model) DO UPDATE SET exhausted_until = excluded.exhausted_until`,
    [currentOwner(), model, untilMs]
  );
}

async function exhaustedUntil(model) {
  return (await db.get('SELECT exhausted_until AS t FROM model_state WHERE owner_id = ? AND model = ?', [currentOwner(), model]))?.t ?? null;
}

module.exports = { recordCall, countToday, countLastMinute, markExhausted, exhaustedUntil };
