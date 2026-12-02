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
// ใช้ได้ก่อนเป็นสมาชิก
const BEFORE_MEMBER = new Set(['GET /me', 'POST /auth/redeem']);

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
  if (user?.status === 'suspended') return res.status(403).json({ error: 'บัญชีนี้ถูกระงับ ติดต่อผู้ดูแล', code: 'SUSPENDED' });
  req.user = user ?? null;
  if (!user && !BEFORE_MEMBER.has(`${req.method} ${req.path}`)) {
    return res.status(403).json({ error: 'บัญชีนี้ยังไม่ได้เป็นสมาชิก ต้องใช้บัตรเชิญก่อน', code: 'NEEDS_INVITE' });
  }
  return runAs(user ? user.id : `pending:${identity.id}`, next);
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(404).json({ error: 'ไม่พบหน้านี้' });
  return next();
}

module.exports = { requireUser, requireAdmin, configProblem, LOCAL_USER };
