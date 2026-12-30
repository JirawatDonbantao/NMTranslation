// ผู้ใช้และบัตรเชิญ (เฟส 4.4c)
// - บัตร 1 ใบ = 1 คน หมดอายุ 7 วัน · เก็บแค่ hash ของรหัส (รหัสเต็มเห็นครั้งเดียวตอนสร้าง)
// - ที่นั่งสมาชิก 10 (ไม่นับแอดมิน) = สมาชิกที่ใช้งานอยู่ + บัตรที่ยังเปิด · ระงับ/ยกเลิกบัตร = คืนที่
// - สร้าง/ใช้บัตร/เปิดบัญชีคืน อยู่ใน tx (Postgres ล็อกด้วย advisory lock) กันสองคนแย่งที่สุดท้าย
const crypto = require('node:crypto');
const db = require('./client');
const rowCache = require('./rowCache');

const INVITE_DAYS = 7;
const MAX_MEMBERS = 10;
const DAY = 86_400_000;
const DELETE_DAYS = 7; // ขอลบบัญชีแล้วรอกี่วันก่อนลบจริง (4.7)

class UserError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const hashCode = (code) => crypto.createHash('sha256').update(String(code).trim()).digest('hex');
const newCode = () => crypto.randomBytes(18).toString('base64url');

const USER_COLUMNS = 'id, email, name, role, status, created_at AS createdAt, terms_version AS termsVersion, delete_after AS deleteAfter';
const getUser = (id) => db.get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [id]);

async function insertUser({ id, email, name }, role) {
  if (email) {
    const other = await db.get('SELECT id FROM users WHERE email = ? AND id <> ?', [email, id]);
    if (other) throw new UserError('อีเมลนี้ผูกกับบัญชีอื่นอยู่แล้ว', 'EMAIL_TAKEN', 409);
  }
  await db.run('INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING', [id, email, name || '', role, 'active', Date.now()]);
  return getUser(id);
}

// แอดมินคนแรก (อีเมลตรง NMT_ADMIN_EMAIL) ไม่ต้องใช้บัตร · ได้ครั้งเดียว: มีแอดมินบนเว็บแล้ว = ไม่ตั้งเพิ่ม (null)
// กันกรณีมีคนสมัครด้วยอีเมลเดียวกันทีหลัง (เช่น ถ้าเผลอปิดยืนยันอีเมลใน Supabase)
const ensureAdmin = (identity) =>
  db.tx(async () => {
    const existing = await getUser(identity.id);
    if (existing) return existing;
    const admins = await db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND id <> 'local'");
    return Number(admins.n) === 0 ? insertUser(identity, 'admin') : null;
  });

async function seats(now = Date.now()) {
  const members = await db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'member' AND status = 'active'");
  const open = await db.get('SELECT COUNT(*) AS n FROM invites WHERE used_by IS NULL AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?', [now]);
  return { members: Number(members.n), openInvites: Number(open.n), used: Number(members.n) + Number(open.n), max: MAX_MEMBERS };
}

function createInvite(createdBy, label = '') {
  return db.tx(async () => {
    const now = Date.now();
    if ((await seats(now)).used >= MAX_MEMBERS) throw new UserError(`ที่นั่งเต็มแล้ว (${MAX_MEMBERS} คน) ยกเลิกบัตรที่ยังไม่ใช้หรือระงับบัญชีก่อน`, 'SEATS_FULL', 409);
    const code = newCode();
    const expiresAt = now + INVITE_DAYS * DAY;
    const row = await db.get('INSERT INTO invites (code_hash, label, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id', [
      hashCode(code),
      String(label).trim().slice(0, 60),
      createdBy,
      expiresAt,
      now,
    ]);
    return { id: row.id, code, expiresAt };
  });
}

function inviteState(row, now = Date.now()) {
  if (row.usedBy || row.usedAt) return 'used'; // usedBy ว่างได้เมื่อบัญชีที่ใช้บัตรถูกลบแล้ว (4.7)
  if (row.revokedAt) return 'revoked';
  if (row.expiresAt <= now) return 'expired';
  return 'open';
}

async function listInvites() {
  const rows = await db.all(
    `SELECT i.id, i.label, i.expires_at AS expiresAt, i.used_by AS usedBy, i.used_at AS usedAt, i.revoked_at AS revokedAt, i.created_at AS createdAt, u.email AS usedEmail
     FROM invites i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.id DESC`
  );
  const now = Date.now();
  return rows.map((row) => ({ ...row, state: inviteState(row, now) }));
}

async function revokeInvite(id) {
  return (await db.run('UPDATE invites SET revoked_at = ? WHERE id = ? AND used_by IS NULL AND used_at IS NULL AND revoked_at IS NULL', [Date.now(), id])).changes > 0;
}

const REDEEM_ERRORS = {
  missing: ['บัตรเชิญไม่ถูกต้อง ตรวจลิงก์อีกครั้ง', 'INVITE_INVALID'],
  used: ['บัตรเชิญนี้ถูกใช้ไปแล้ว ขอบัตรใหม่จากผู้ดูแล', 'INVITE_USED'],
  revoked: ['บัตรเชิญนี้ถูกยกเลิกแล้ว ขอบัตรใหม่จากผู้ดูแล', 'INVITE_REVOKED'],
  expired: ['บัตรเชิญหมดอายุแล้ว (ใช้ได้ 7 วัน) ขอบัตรใหม่จากผู้ดูแล', 'INVITE_EXPIRED'],
};

// ใช้บัตรเชิญ: ตัวตนที่ login แล้วแต่ยังไม่เป็นสมาชิก → สมาชิก
function redeemInvite(identity, code) {
  return db.tx(async () => {
    const existing = await getUser(identity.id);
    if (existing) return existing;
    if (typeof code !== 'string' || code.trim().length < 10 || code.length > 100) throw new UserError(...REDEEM_ERRORS.missing);
    const row = await db.get('SELECT id, expires_at AS expiresAt, used_by AS usedBy, used_at AS usedAt, revoked_at AS revokedAt FROM invites WHERE code_hash = ?', [hashCode(code)]);
    const state = row ? inviteState(row) : 'missing';
    if (state !== 'open') throw new UserError(...REDEEM_ERRORS[state]);
    const user = await insertUser(identity, 'member');
    await db.run('UPDATE invites SET used_by = ?, used_at = ? WHERE id = ?', [identity.id, Date.now(), row.id]);
    return user;
  });
}

// รายชื่อ + จำนวนการใช้ (ไม่มีเนื้อหา ไม่มีคีย์)
async function listUsers() {
  const since = Date.now() - 30 * DAY;
  return db.all(
    `SELECT u.id, u.email, u.name, u.role, u.status, u.created_at AS createdAt, u.delete_after AS deleteAfter,
       (SELECT COUNT(*) FROM series s WHERE s.owner_id = u.id) AS seriesCount,
       (SELECT COUNT(*) FROM chapters c JOIN series s ON s.id = c.series_id WHERE s.owner_id = u.id AND c.deleted_at IS NULL) AS chapterCount,
       (SELECT COUNT(*) FROM api_usage a WHERE a.owner_id = u.id AND a.created_at > ?) AS requests30d
     FROM users u WHERE u.id <> 'local' ORDER BY u.role, u.created_at`,
    [since]
  );
}

// ระงับ / เปิดใช้คืน (แอดมินระงับไม่ได้ กันล็อกตัวเองออก)
function setStatus(id, status) {
  if (!['active', 'suspended'].includes(status)) throw new UserError('สถานะไม่ถูกต้อง', 'BAD_STATUS');
  return db.tx(async () => {
    const user = await getUser(id);
    if (!user || user.id === 'local') throw new UserError('ไม่พบผู้ใช้นี้', 'NOT_FOUND', 404);
    if (user.role === 'admin') throw new UserError('ระงับบัญชีผู้ดูแลไม่ได้', 'ADMIN_LOCKED', 409);
    if (user.status === status) return user;
    if (status === 'active' && (await seats()).used >= MAX_MEMBERS) throw new UserError(`ที่นั่งเต็มแล้ว (${MAX_MEMBERS} คน) เปิดใช้คืนไม่ได้`, 'SEATS_FULL', 409);
    await db.run('UPDATE users SET status = ? WHERE id = ?', [status, id]);
    return getUser(id);
  });
}

// ---------- 4.7 ข้อตกลง / ลบบัญชี ----------
async function acceptTerms(id, version) {
  await db.run('UPDATE users SET terms_version = ?, terms_accepted_at = ? WHERE id = ?', [version, Date.now(), id]);
  return getUser(id);
}

// ชื่อเล่น (4.9 feedback #3): ใช้ช่อง name เดิม · ซ้ำกับคนอื่นได้ · ว่าง = ไม่มีชื่อ (หน้าเว็บโชว์ "ยังไม่ตั้งชื่อ" ไม่โชว์อีเมล)
const MAX_NAME = 40;
function cleanName(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) throw new UserError('ชื่อเล่นต้องเป็นข้อความธรรมดา', 'BAD_NAME');
  const name = value.replace(/\s+/g, ' ').trim();
  if ([...name].length > MAX_NAME) throw new UserError(`ชื่อเล่นยาวได้ไม่เกิน ${MAX_NAME} ตัวอักษร`, 'NAME_TOO_LONG');
  return name;
}
async function setName(id, value) {
  const name = cleanName(value);
  await db.run('UPDATE users SET name = ? WHERE id = ?', [name, id]);
  return getUser(id);
}

// ขอลบบัญชี: ลบจริงเมื่อครบ DELETE_DAYS · ผู้ดูแลลบตัวเองไม่ได้ (กันเว็บไม่มีผู้ดูแล) · ขอซ้ำ = วันเดิม
async function requestDeletion(id, now = Date.now()) {
  return db.tx(async () => {
    const user = await getUser(id);
    if (!user || user.id === 'local') throw new UserError('ไม่พบบัญชีนี้', 'NOT_FOUND', 404);
    if (user.role === 'admin') throw new UserError('บัญชีผู้ดูแลลบจากหน้านี้ไม่ได้', 'ADMIN_LOCKED', 409);
    if (!user.deleteAfter) await db.run('UPDATE users SET delete_after = ? WHERE id = ?', [now + DELETE_DAYS * DAY, id]);
    return getUser(id);
  });
}

async function cancelDeletion(id) {
  await db.run('UPDATE users SET delete_after = NULL WHERE id = ?', [id]);
  return getUser(id);
}

async function dueDeletions(now = Date.now()) {
  return (await db.all('SELECT id FROM users WHERE delete_after IS NOT NULL AND delete_after <= ?', [now])).map((r) => r.id);
}

// ลบบัญชีจริง (ครบ 7 วัน): เรื่อง (ตอน/ศัพท์/รูป/แจ้ง ลบตาม) แคช บันทึกคำขอ คีย์ ข้อความที่เคยส่ง แถวผู้ใช้
// บัตรเชิญที่เคยใช้คงไว้ (used_at) แต่ไม่ชี้ไปที่ใครแล้ว · ทิ้งข้อความเตือนผู้ดูแลให้ลบบัญชีล็อกอินใน Supabase เอง
// คืนอีเมล (หรือ null ถ้าไม่ได้ลบ เช่น ยกเลิกไปแล้ว)
function purgeUser(id, now = Date.now()) {
  return db.tx(async () => {
    const user = await getUser(id);
    if (!user || !user.deleteAfter || user.deleteAfter > now || user.role === 'admin') return null;
    rowCache.clear();
    await db.run('DELETE FROM series WHERE owner_id = ?', [id]);
    for (const table of ['translation_cache', 'api_usage', 'model_state']) await db.run(`DELETE FROM ${table} WHERE owner_id = ?`, [id]);
    await db.run('DELETE FROM user_keys WHERE user_id = ?', [id]);
    await db.run('DELETE FROM feedback WHERE user_id = ?', [id]);
    await db.run('UPDATE invites SET used_by = NULL WHERE used_by = ?', [id]);
    await db.run('DELETE FROM users WHERE id = ?', [id]);
    await db.run("INSERT INTO feedback (user_id, kind, message, page, created_at) VALUES (NULL, 'account_deleted', ?, '', ?)", [
      `ลบข้อมูลบัญชี ${user.email || id} ครบแล้ว · เหลือบัญชีล็อกอินใน Supabase (Authentication → Users) ให้ลบเอง · id ${id}`,
      now,
    ]);
    return user.email || id;
  });
}

module.exports = { UserError, INVITE_DAYS, MAX_MEMBERS, DELETE_DAYS, acceptTerms, requestDeletion, cancelDeletion, dueDeletions, purgeUser, getUser, ensureAdmin, seats, createInvite, listInvites, revokeInvite, redeemInvite, listUsers, setStatus, hashCode, setName, MAX_NAME };
