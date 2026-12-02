// ตรวจบัตรผ่าน (JWT) จาก Supabase Auth · เฟส 4.4a
// - เปิดเมื่อมี SUPABASE_URL (ในเครื่องไม่ตั้ง = ไม่มี login ข้อมูลเป็นของ 'local' เหมือนเดิม)
// - บนเว็บ (Render / production / มี CORS_ORIGIN) แต่ไม่ได้ตั้ง SUPABASE_URL = ไม่ยอมเปิด (กันเผลอเปิดโล่ง)
// - ตรวจลายเซ็นด้วยกุญแจสาธารณะของโปรเจค (JWKS) ไม่ต้องเก็บความลับใน server · ตรวจผู้ออกบัตร/ผู้รับ/วันหมดอายุ
const { createRemoteJWKSet, jwtVerify } = require('jose');

const supabaseUrl = () => (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const authEnabled = () => Boolean(supabaseUrl());
const onWeb = () => Boolean(process.env.RENDER || process.env.NODE_ENV === 'production' || (process.env.CORS_ORIGIN || '').trim());
// อีเมลของแอดมิน: login ครั้งแรกด้วยอีเมลนี้ = เป็นแอดมินโดยไม่ต้องมีบัตรเชิญ
const adminEmail = () => (process.env.NMT_ADMIN_EMAIL || '').trim().toLowerCase() || null;

class AuthError extends Error {
  constructor(message, code = 'AUTH_INVALID') {
    super(message);
    this.code = code;
  }
}

// ตั้งค่าไม่ครบบนเว็บ → ข้อความบอกว่าขาดอะไร (null = พร้อม)
function configProblem() {
  if (onWeb() && !authEnabled()) return 'server อยู่บนเว็บแต่ยังไม่ได้ตั้ง SUPABASE_URL (ระบบล็อกอิน) จึงไม่ยอมเปิด';
  if (authEnabled()) {
    try {
      const url = new URL(supabaseUrl());
      if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) return 'SUPABASE_URL ต้องขึ้นต้นด้วย https://';
    } catch {
      return 'SUPABASE_URL ไม่ใช่ที่อยู่ที่ถูกต้อง';
    }
  }
  return null;
}

// กุญแจตรวจลายเซ็น: ดึงจาก Supabase (แคชในตัว jose) · test แทนด้วยกุญแจที่สร้างเอง
let testKeys = null;
let remote = null;
let remoteFor = null;
function keys() {
  if (testKeys) return testKeys;
  const url = supabaseUrl();
  if (remoteFor !== url) {
    remote = createRemoteJWKSet(new URL(`${url}/auth/v1/.well-known/jwks.json`), { cooldownDuration: 30_000, timeoutDuration: 10_000 });
    remoteFor = url;
  }
  return remote;
}
const useTestKeys = (resolver) => {
  testKeys = resolver;
};

// error ที่แปลว่า "บัตรนี้ใช้ไม่ได้" (ให้ login ใหม่) · error อื่น (ดึงกุญแจจาก Supabase ไม่ได้ ฯลฯ) = ชั่วคราว ไม่ไล่ผู้ใช้ออก
const INVALID_TOKEN = new Set([
  'ERR_JWT_CLAIM_VALIDATION_FAILED',
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
  'ERR_JWS_INVALID',
  'ERR_JWT_INVALID',
  'ERR_JOSE_ALG_NOT_ALLOWED',
  'ERR_JOSE_NOT_SUPPORTED',
  'ERR_JWKS_NO_MATCHING_KEY',
  'ERR_JWKS_MULTIPLE_MATCHING_KEYS',
]);

// บัตรผ่าน → ตัวตน { id, email, name } หรือโยน AuthError
async function verifyToken(token) {
  if (!token) throw new AuthError('ต้องเข้าสู่ระบบก่อน', 'AUTH_REQUIRED');
  let payload;
  try {
    ({ payload } = await jwtVerify(token, keys(), {
      issuer: `${supabaseUrl()}/auth/v1`,
      audience: 'authenticated',
      algorithms: ['ES256', 'RS256', 'EdDSA'],
      clockTolerance: 30,
    }));
  } catch (error) {
    if (error.code === 'ERR_JWT_EXPIRED') throw new AuthError('การเข้าสู่ระบบหมดอายุ เข้าสู่ระบบใหม่อีกครั้ง', 'AUTH_EXPIRED');
    if (INVALID_TOKEN.has(error.code)) throw new AuthError('บัตรผ่านไม่ถูกต้อง เข้าสู่ระบบใหม่อีกครั้ง');
    console.error('ตรวจบัตรผ่านไม่ได้ (ดึงกุญแจจาก Supabase ไม่ได้?)', error.code || error.message);
    throw new AuthError('ตรวจการเข้าสู่ระบบไม่ได้ชั่วคราว ลองใหม่อีกครั้ง', 'AUTH_UNAVAILABLE');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) throw new AuthError('บัตรผ่านไม่ถูกต้อง');
  if (payload.role !== 'authenticated') throw new AuthError('บัตรผ่านไม่ใช่ของผู้ใช้');
  if (payload.is_anonymous) throw new AuthError('ต้องเข้าสู่ระบบด้วยบัญชีจริง');
  const meta = payload.user_metadata || {};
  return {
    id: payload.sub,
    email: typeof payload.email === 'string' && payload.email ? payload.email.toLowerCase() : null,
    name: String(meta.full_name || meta.name || '').slice(0, 80),
  };
}

const bearer = (header) => {
  const match = /^Bearer\s+(\S+)$/i.exec(String(header || ''));
  return match ? match[1] : null;
};

module.exports = { AuthError, authEnabled, onWeb, adminEmail, configProblem, verifyToken, bearer, supabaseUrl, useTestKeys };
