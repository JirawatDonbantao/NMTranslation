// สมุดบันทึกคำขอที่ส่งไป Gemini + สถานะโควตาของแต่ละโมเดล
// Google นับคำขอที่ error ด้วย (เห็นจริง 22/20 ในหน้า Rate Limit) จึงต้องบันทึก "ทุกครั้งที่ยิง" ไม่ใช่แค่ตอนสำเร็จ
const db = require('./database');
const { quotaDay } = require('../utils/quotaDay');

const insertCall = db.prepare(
  `INSERT INTO api_usage (model, quota_day, ok, status, input_tokens, output_tokens, duration_ms, created_at)
   VALUES (@model, @quotaDay, @ok, @status, @inputTokens, @outputTokens, @durationMs, @createdAt)`
);

function recordCall({ model, ok, status = null, inputTokens = null, outputTokens = null, durationMs = null, at = Date.now() }) {
  insertCall.run({
    model,
    quotaDay: quotaDay(at),
    ok: ok ? 1 : 0,
    status: status === null ? null : String(status),
    inputTokens,
    outputTokens,
    durationMs,
    createdAt: at,
  });
}

function countToday(model, at = Date.now()) {
  return db.prepare('SELECT COUNT(*) AS n FROM api_usage WHERE model = ? AND quota_day = ?').get(model, quotaDay(at)).n;
}

function countLastMinute(model, at = Date.now()) {
  return db.prepare('SELECT COUNT(*) AS n FROM api_usage WHERE model = ? AND created_at > ?').get(model, at - 60_000).n;
}

// Google ตอบ 429 → จดว่าโมเดลนี้ใช้ไม่ได้ถึงเมื่อไร (ข้ามไปใช้ตัวอื่นแทน ไม่ยิงซ้ำให้เสียโควตา)
function markExhausted(model, untilMs) {
  db.prepare(
    `INSERT INTO model_state (model, exhausted_until) VALUES (?, ?)
     ON CONFLICT (model) DO UPDATE SET exhausted_until = excluded.exhausted_until`
  ).run(model, untilMs);
}

function exhaustedUntil(model) {
  return db.prepare('SELECT exhausted_until AS t FROM model_state WHERE model = ?').get(model)?.t ?? null;
}

module.exports = { recordCall, countToday, countLastMinute, markExhausted, exhaustedUntil };
