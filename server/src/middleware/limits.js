// ขีดจำกัด (เฟส 4.6)
// 1) ความถี่ต่อบัญชี (หลัง requireUser): ไม่เกิน N คำขอ/นาที/บัญชี → 429 · บนเว็บ (เปิดล็อกอิน) ค่าเริ่ม 300 · ในเครื่องปิด · NMT_RATE_LIMIT ตั้งเอง (0 = ปิด)
// 2) ความถี่ก่อนล็อกอิน (ก่อน requireUser): IP ที่บัตรผ่านไม่ผ่าน (401) เกิน N ครั้ง/นาที → 429 จนครบนาที
//    กันยิงบัตรปลอมรัวๆ ให้ server ตรวจลายเซ็นจนเหนื่อย · ค่าเริ่ม 60 (บนเว็บ) · NMT_AUTH_FAIL_LIMIT ตั้งเอง (0 = ปิด)
//    นับเฉพาะครั้งที่ไม่ผ่าน: คนที่ใช้งานปกติ (บัตรถูก) ไม่ถูกนับเลย แม้ใช้ IP เดียวกันหลายคน
//    IP จริงหลังตัวกลางของ Render อ่านจาก X-Forwarded-For ตาม app.set('trust proxy') ใน index.js (ดู trustProxy())
// 3) พื้นที่: สมาชิกใช้ได้ไม่เกิน NMT_SPACE_LIMIT_MB (ค่าเริ่ม 40) · เต็มแล้วเพิ่ม/แก้ไม่ได้ (413) แต่ลบ/อ่านได้เสมอ · แอดมินและในเครื่องไม่จำกัด
// ขนาดคำขอเดียว: middleware/bodyLimits.js
const { authEnabled } = require('../services/auth');
const { usedBytes, limitBytes, MB } = require('../services/space');

const WINDOW_MS = 60_000;
// ตัวเลขจาก env: ไม่ตั้ง = ค่าเริ่ม (เฉพาะเมื่อเปิดล็อกอิน) · 0/ติดลบ/ค่าผิด = ปิด
function envLimit(name, fallback) {
  const raw = process.env[name];
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  }
  return authEnabled() ? fallback : null;
}
const rateLimit = () => envLimit('NMT_RATE_LIMIT', 300);
const authFailLimit = () => envLimit('NMT_AUTH_FAIL_LIMIT', 60);

// ตัวนับแบบหน้าต่างคงที่ 1 นาที (เก็บในหน่วยความจำ: server เดียวพอ · restart แล้วเริ่มนับใหม่)
function makeWindow() {
  let start = 0;
  let counts = new Map();
  const roll = (now) => {
    if (now - start >= WINDOW_MS) {
      start = now;
      counts = new Map();
    }
  };
  const retryAfter = (now) => Math.max(1, Math.ceil((start + WINDOW_MS - now) / 1000));
  return {
    hit(key, now = Date.now()) {
      roll(now);
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { n, retryAfter: retryAfter(now) };
    },
    peek(key, now = Date.now()) {
      roll(now);
      return { n: counts.get(key) ?? 0, retryAfter: retryAfter(now) };
    },
    reset() {
      start = 0;
      counts = new Map();
    },
  };
}
const perAccount = makeWindow();
const authFailures = makeWindow();
const resetRateLimit = () => {
  perAccount.reset();
  authFailures.reset();
};

function rateLimiter(req, res, next) {
  const limit = rateLimit();
  if (!limit) return next();
  const key = req.user?.id ?? `pending:${req.identity?.id ?? '?'}`;
  const { n, retryAfter } = perAccount.hit(key);
  if (n > limit) {
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `ส่งคำขอถี่เกินไป (เกิน ${limit} ครั้งต่อนาที) รอ ${retryAfter} วินาทีแล้วลองใหม่`, code: 'RATE_LIMITED' });
  }
  return next();
}

// ก่อน requireUser: IP นี้บัตรไม่ผ่านบ่อยเกิน = ไม่รับคำขอใดๆ จนครบนาที (ไม่ตรวจบัตรเลย = ไม่เปลืองแรง)
function authFailureLimiter(req, res, next) {
  const limit = authFailLimit();
  if (!limit) return next();
  const key = req.ip || req.socket?.remoteAddress || '?';
  const { n, retryAfter } = authFailures.peek(key);
  if (n >= limit) {
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `เข้าสู่ระบบไม่สำเร็จบ่อยเกินไป รอ ${retryAfter} วินาทีแล้วลองใหม่`, code: 'AUTH_RATE_LIMITED' });
  }
  res.on('finish', () => {
    if (res.statusCode === 401) authFailures.hit(key);
  });
  return next();
}

// IP จริงหลังตัวกลาง: NMT_TRUST_PROXY = จำนวนตัวกลาง (บน Render ค่าเริ่ม 3) · ไม่ตั้งในเครื่อง = ไม่เชื่อ X-Forwarded-For (ปลอมได้)
// ตั้งมากเกินจริง = คนปลอม X-Forwarded-For เพื่อหลบตัวนับได้ · ตั้งน้อยเกิน = ทุกคนนับเป็น IP ของตัวกลาง (บล็อกรวมกัน)
// Render ส่งหัวมาเป็น "<ที่คนส่งใส่เอง>, <คนส่ง>, <Cloudflare>, <Render วงใน>" → 3 ชั้นจากขวา = คนส่ง (ค่าเดิม 1 ได้ IP วงใน)
// ตรวจบนเว็บจริง 22 ธ.ค. 2026: ใส่ IP ปลอมไม่ซ้ำกัน 65 ครั้ง = 401 ครบ 60 แล้ว 429
function trustProxy() {
  const raw = process.env.NMT_TRUST_PROXY;
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : false;
  }
  return process.env.RENDER ? 3 : false;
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

module.exports = { rateLimiter, authFailureLimiter, spaceLimiter, rateLimit, authFailLimit, trustProxy, resetRateLimit, WINDOW_MS };
