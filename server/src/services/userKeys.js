// คีย์ Gemini ส่วนตัวของแต่ละบัญชี (เฟส 4.5a)
// - เข้ารหัส AES-256-GCM ก่อนลงฐานข้อมูล · กุญแจเข้ารหัสอยู่ใน env (NMT_KEY_SECRET) แยกจากฐานข้อมูล
//   ฐานข้อมูลหลุดอย่างเดียว = อ่านคีย์ไม่ได้ · ผูกกับ id ผู้ใช้ (AAD) ย้ายแถวไปให้คนอื่นแล้วถอดไม่ได้
// - เปลี่ยนกุญแจ: ตั้งของใหม่ใน NMT_KEY_SECRET ของเก่าใน NMT_KEY_SECRET_PREVIOUS แล้วรัน scripts/rotate-key-secret.js
// - หน้าเว็บเห็นแค่ 4 ตัวท้าย · ไม่ลง log · ไม่ส่งคีย์กลับ
// - ในเครื่อง (ไม่มีระบบล็อกอิน) ใช้ GEMINI_API_KEY ใน server/.env เหมือนเดิม
const crypto = require('node:crypto');
const db = require('../db/client');
const { currentOwner, LOCAL } = require('./owner');
const { authEnabled } = require('./auth');

const PROVIDER = 'gemini';

class KeyError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// ข้อความใน env → กุญแจ 32 ไบต์ (รับ base64 หรือ hex) · ผิดรูป = null
function parseSecret(text) {
  const value = String(text || '').trim();
  if (!value) return null;
  const buffer = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  return buffer.length === 32 ? buffer : null;
}
const fingerprint = (secret) => crypto.createHash('sha256').update(secret).digest('hex').slice(0, 8);
const currentSecret = () => parseSecret(process.env.NMT_KEY_SECRET);
function secretsByFingerprint() {
  const map = new Map();
  for (const secret of [currentSecret(), parseSecret(process.env.NMT_KEY_SECRET_PREVIOUS)]) if (secret) map.set(fingerprint(secret), secret);
  return map;
}

// ตั้งค่าไม่ครบ → ข้อความ (null = พร้อม) · บนเว็บต้องมีกุญแจเข้ารหัส ไม่งั้นเก็บคีย์ไม่ได้
function configProblem() {
  if (process.env.NMT_KEY_SECRET && !currentSecret()) return 'NMT_KEY_SECRET ต้องเป็นค่าสุ่มยาว 32 ไบต์ (base64 44 ตัว หรือ hex 64 ตัว) สร้างด้วย: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"';
  if (authEnabled() && !currentSecret()) return 'ยังไม่ได้ตั้ง NMT_KEY_SECRET (กุญแจเข้ารหัสคีย์ของผู้ใช้)';
  return null;
}

const b64 = (buffer) => buffer.toString('base64url');
function encrypt(userId, plain) {
  const secret = currentSecret();
  if (!secret) throw new KeyError('server ยังไม่ได้ตั้งกุญแจเข้ารหัส (NMT_KEY_SECRET)', 'KEY_SECRET_MISSING', 503);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret, iv);
  cipher.setAAD(Buffer.from(String(userId)));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', fingerprint(secret), b64(iv), b64(cipher.getAuthTag()), b64(data)].join('.');
}
function decrypt(userId, stored) {
  const [version, fp, iv, tag, data] = String(stored).split('.');
  const secret = secretsByFingerprint().get(fp);
  if (version !== 'v1' || !secret) throw new KeyError('ถอดรหัสคีย์ไม่ได้ (กุญแจเข้ารหัสถูกเปลี่ยน?) ใส่คีย์ใหม่อีกครั้ง', 'KEY_UNREADABLE', 409);
  const decipher = crypto.createDecipheriv('aes-256-gcm', secret, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(String(userId)));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    throw new KeyError('ถอดรหัสคีย์ไม่ได้ ใส่คีย์ใหม่อีกครั้ง', 'KEY_UNREADABLE', 409);
  }
}

// รูปแบบคีย์คร่าวๆ (ตรวจจริงด้วยการถาม Google) · ตัดช่องว่างที่ติดมาตอนคัดลอก
function cleanKey(key) {
  const value = String(key ?? '').trim();
  if (value.length < 20 || value.length > 200 || /\s/.test(value)) throw new KeyError('รูปแบบคีย์ไม่ถูกต้อง คัดลอกคีย์จาก Google AI Studio มาทั้งหมด', 'KEY_FORMAT');
  return value;
}

// ใช้คีย์ของระบบ (server/.env) ได้ไหม: เฉพาะในเครื่องที่ไม่มีระบบล็อกอิน
const usesServerKey = (owner = currentOwner()) => !authEnabled() && owner === LOCAL;

async function keyInfo(owner = currentOwner()) {
  if (usesServerKey(owner)) return { source: 'server', has: Boolean(process.env.GEMINI_API_KEY), last4: '', updatedAt: null };
  const row = await db.get('SELECT last4, updated_at AS updatedAt FROM user_keys WHERE user_id = ? AND provider = ?', [owner, PROVIDER]);
  return { source: 'personal', has: Boolean(row), last4: row?.last4 ?? '', updatedAt: row?.updatedAt ?? null };
}

async function save(owner, key) {
  const value = cleanKey(key);
  await db.run(
    `INSERT INTO user_keys (user_id, provider, encrypted, last4, key_version, updated_at) VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT (user_id, provider) DO UPDATE SET encrypted = excluded.encrypted, last4 = excluded.last4, updated_at = excluded.updated_at`,
    [owner, PROVIDER, encrypt(owner, value), value.slice(-4), Date.now()]
  );
  return keyInfo(owner);
}

async function remove(owner) {
  return (await db.run('DELETE FROM user_keys WHERE user_id = ? AND provider = ?', [owner, PROVIDER])).changes > 0;
}

// คีย์ที่ใช้เรียก Gemini ของเจ้าของงานตอนนี้ · ไม่มี = KeyError NO_API_KEY
async function keyForCurrentOwner() {
  const owner = currentOwner();
  if (usesServerKey(owner)) return process.env.GEMINI_API_KEY || null;
  const row = await db.get('SELECT encrypted FROM user_keys WHERE user_id = ? AND provider = ?', [owner, PROVIDER]);
  if (!row) throw new KeyError('ยังไม่ได้ใส่คีย์ Gemini ของคุณ ไปที่เมนูบัญชี → คีย์ Gemini', 'NO_API_KEY');
  return decrypt(owner, row.encrypted);
}

// เข้ารหัสทุกแถวใหม่ด้วยกุญแจปัจจุบัน (หลังเปลี่ยน NMT_KEY_SECRET) · คืน { updated, failed }
async function reencryptAll() {
  const rows = await db.all('SELECT user_id AS userId, provider, encrypted FROM user_keys');
  let updated = 0;
  const failed = [];
  for (const row of rows) {
    try {
      const plain = decrypt(row.userId, row.encrypted);
      await db.run('UPDATE user_keys SET encrypted = ? WHERE user_id = ? AND provider = ?', [encrypt(row.userId, plain), row.userId, row.provider]);
      updated += 1;
    } catch {
      failed.push(row.userId);
    }
  }
  return { updated, failed };
}

module.exports = { KeyError, configProblem, keyInfo, save, remove, keyForCurrentOwner, reencryptAll, encrypt, decrypt, usesServerKey, cleanKey };
