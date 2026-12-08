// ขีดจำกัดต่อบัญชี (เฟส 4.6) · ใช้หลัง requireUser (รู้แล้วว่าใคร)
// 1) ความถี่: ไม่เกิน N คำขอ/นาที/บัญชี → 429 · บนเว็บ (เปิดล็อกอิน) ค่าเริ่ม 300 · ในเครื่องปิด · NMT_RATE_LIMIT ตั้งเอง (0 = ปิด)
// 2) พื้นที่: สมาชิกใช้ได้ไม่เกิน NMT_SPACE_LIMIT_MB (ค่าเริ่ม 40) · เต็มแล้วเพิ่ม/แก้ไม่ได้ (413) แต่ลบ/อ่านได้เสมอ · แอดมินและในเครื่องไม่จำกัด
// ขนาดคำขอเดียว: express.json จำกัด 32 MB อยู่แล้ว (index.js)
const { authEnabled } = require('../services/auth');
const { usedBytes, limitBytes, MB } = require('../services/space');

const WINDOW_MS = 60_000;
function rateLimit() {
  const raw = process.env.NMT_RATE_LIMIT;
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  }
  return authEnabled() ? 300 : null;
}

// นับแบบหน้าต่างคงที่ 1 นาที (เก็บในหน่วยความจำ: server เดียวพอ · restart แล้วเริ่มนับใหม่)
let windowStart = 0;
let counts = new Map();
function hit(key, now = Date.now()) {
  if (now - windowStart >= WINDOW_MS) {
    windowStart = now;
    counts = new Map();
  }
  const n = (counts.get(key) ?? 0) + 1;
  counts.set(key, n);
  return { n, retryAfter: Math.max(1, Math.ceil((windowStart + WINDOW_MS - now) / 1000)) };
}
const resetRateLimit = () => {
  windowStart = 0;
  counts = new Map();
};

function rateLimiter(req, res, next) {
  const limit = rateLimit();
  if (!limit) return next();
  const key = req.user?.id ?? `pending:${req.identity?.id ?? '?'}`;
  const { n, retryAfter } = hit(key);
  if (n > limit) {
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `ส่งคำขอถี่เกินไป (เกิน ${limit} ครั้งต่อนาที) รอ ${retryAfter} วินาทีแล้วลองใหม่`, code: 'RATE_LIMITED' });
  }
  return next();
}

// เส้นทางที่ไม่เพิ่มข้อมูลเรื่อง/ตอน (บัญชี คีย์ แอดมิน) ไม่ตรวจพื้นที่
// + คำขอที่เป็น POST/PUT แต่ไม่เพิ่มข้อมูล: จำตำแหน่งที่อ่าน (อ่านต่อได้แม้พื้นที่เต็ม), ปิดรายการแจ้ง, ประมาณคำขอ, ดูสำนวนก่อนบันทึก
const SPACE_FREE = /^\/(me|auth|keys|admin)(\/|$)|^\/series\/\d+\/(progress|queue\/estimate|style-rules\/preview)$|^\/flags\/\d+\/resolve$/;
const WRITES = new Set(['POST', 'PUT', 'PATCH']);
const mb = (bytes) => (bytes / MB).toFixed(1);

async function spaceLimiter(req, res, next) {
  if (!WRITES.has(req.method) || SPACE_FREE.test(req.path)) return next();
  const user = req.user;
  const limit = limitBytes();
  if (!limit || !user || user.role === 'admin') return next();
  const used = await usedBytes(user.id);
  const incoming = Number(req.headers['content-length']) || 0;
  if (used >= limit || used + incoming > limit) {
    return res.status(413).json({
      error: `พื้นที่เต็ม: ใช้ไป ${mb(used)} จาก ${mb(limit)} MB${used < limit ? ` (ข้อมูลที่ส่งมา ${mb(incoming)} MB เกินที่เหลือ)` : ''} · ลบตอนหรือล้างถังขยะก่อน`,
      code: 'SPACE_FULL',
      used,
      limit,
    });
  }
  return next();
}

module.exports = { rateLimiter, spaceLimiter, rateLimit, resetRateLimit, WINDOW_MS };
