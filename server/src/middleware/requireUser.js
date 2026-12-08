// ทุกคำขอ /api (ยกเว้น /api/health) ต้องมีบัตรผ่านเมื่อเปิดระบบล็อกอิน · เฟส 4.4a
// - ไม่มี / หมดอายุ / ปลอม = 401 · ถูกระงับ = 403
// - login แล้วแต่ยังไม่เป็นสมาชิก (ไม่มีบัตรเชิญ) = ใช้ได้แค่ /me กับ /auth/redeem
// - ผ่านแล้ว = งานทั้งคำขอทำในนามผู้ใช้คนนั้น (runAs → owner_id)
// - ในเครื่อง (ไม่ได้ตั้ง SUPABASE_URL) = ผู้ใช้ 'local' แอดมิน เหมือนเดิม
const auth = require('../services/auth');
const { authEnabled, adminEmail, verifyToken, bearer, AuthError } = auth;
const userKeys = require('../services/userKeys');

// ตั้งค่าที่ขาด (ระบบล็อกอิน / กุญแจเข้ารหัสคีย์) → ข้อความ · null = พร้อม
const configProblem = () => auth.configProblem() || userKeys.configProblem();
const { runAs, LOCAL } = require('../services/owner');
const users = require('../db/userRepo');

const LOCAL_USER = Object.freeze({ id: LOCAL, email: null, name: 'ในเครื่อง', role: 'admin', status: 'active' });
const { TERMS_VERSION } = require('../services/terms');
// ใช้ได้ก่อนเป็นสมาชิก
const BEFORE_MEMBER = new Set(['GET /me', 'POST /auth/redeem']);
// บัญชีถูกระงับยังส่งข้อความหาผู้ดูแลได้ (4.7)
const WHILE_SUSPENDED = new Set(['POST /feedback']);
// ใช้ได้ก่อนยอมรับข้อตกลงรุ่นล่าสุด (4.7)
const BEFORE_TERMS = new Set(['GET /me', 'POST /me/terms', 'POST /feedback']);

async function requireUser(req, res, next) {
  const problem = configProblem();
  if (problem) return res.status(503).json({ error: problem, code: 'AUTH_NOT_CONFIGURED' });
  if (!authEnabled()) {
    req.user = LOCAL_USER;
    return next();
  }
  let identity;
  try {
    identity = await verifyToken(bearer(req.headers.authorization));
  } catch (error) {
    if (!(error instanceof AuthError)) return next(error);
    return res.status(error.code === 'AUTH_UNAVAILABLE' ? 503 : 401).json({ error: error.message, code: error.code });
  }
  req.identity = identity;
  let user = await users.getUser(identity.id);
  if (!user && identity.email && identity.email === adminEmail()) {
    try {
      user = await users.ensureAdmin(identity);
    } catch (error) {
      if (!(error instanceof users.UserError)) return next(error);
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
  }
  const line = `${req.method} ${req.path}`;
  if (user?.status === 'suspended' && !WHILE_SUSPENDED.has(line)) {
    return res.status(403).json({ error: 'บัญชีนี้ถูกระงับ ข้อมูลยังอยู่ครบ ส่งข้อความหาผู้ดูแลได้จากหน้านี้', code: 'SUSPENDED' });
  }
  req.user = user ?? null;
  if (!user && !BEFORE_MEMBER.has(line)) {
    return res.status(403).json({ error: 'บัญชีนี้ยังไม่ได้เป็นสมาชิก ต้องใช้บัตรเชิญก่อน', code: 'NEEDS_INVITE' });
  }
  if (user && user.termsVersion !== TERMS_VERSION && !BEFORE_TERMS.has(line)) {
    return res.status(403).json({ error: 'ข้อตกลงการใช้มีรุ่นใหม่ อ่านและกดยอมรับก่อนใช้ต่อ', code: 'TERMS_REQUIRED' });
  }
  return runAs(user ? user.id : `pending:${identity.id}`, next);
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(404).json({ error: 'ไม่พบหน้านี้' });
  return next();
}

module.exports = { requireUser, requireAdmin, configProblem, LOCAL_USER };
