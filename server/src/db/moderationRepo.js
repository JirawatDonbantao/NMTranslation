// ข้อความถึงผู้ดูแล + ระงับเรื่อง (เฟส 4.7)
// - ข้อความ: ผู้ใช้กด "แจ้งเรา" (ปัญหา / ละเมิด / ติดต่อ / ขอทบทวน) · ระบบเพิ่มเอง: account_deleted (เตือนให้ลบบัญชีล็อกอิน)
// - ระงับเรื่อง: ผู้ดูแลเห็นแค่ชื่อเรื่อง เจ้าของ จำนวนตอน (ไม่เห็นเนื้อหา) · เจ้าของยังอ่าน/ดาวน์โหลด/ลบได้
const db = require('./client');

const USER_KINDS = ['bug', 'abuse', 'contact', 'appeal'];
const MAX_MESSAGE = 2000;
const MAX_PAGE = 200;
const MAX_REASON = 300;
const DAILY_LIMIT = 20; // ข้อความต่อบัญชีต่อ 24 ชม. (กันส่งรัว)
const DAY = 86_400_000;

class ModerationError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// ตรวจข้อความที่ผู้ใช้ส่งมา → { kind, message, page, seriesId } หรือโยน ModerationError
function cleanFeedback(body) {
  const kind = body?.kind;
  if (!USER_KINDS.includes(kind)) throw new ModerationError('เลือกประเภทข้อความก่อน', 'BAD_KIND');
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) throw new ModerationError('พิมพ์ข้อความก่อนส่ง', 'EMPTY_MESSAGE');
  if (message.length > MAX_MESSAGE) throw new ModerationError(`ข้อความยาวเกินไป (ไม่เกิน ${MAX_MESSAGE} ตัวอักษร)`, 'MESSAGE_TOO_LONG');
  const page = typeof body.page === 'string' ? body.page.slice(0, MAX_PAGE) : '';
  const seriesId = Number.isSafeInteger(body.seriesId) && body.seriesId > 0 ? body.seriesId : null;
  return { kind, message, page, seriesId };
}

// seriesId ต้องเป็นเรื่องของคนส่ง (ไม่งั้นทิ้ง ไม่บอกว่ามีเรื่องนี้อยู่)
async function addFeedback(userId, input, now = Date.now()) {
  return db.tx(async () => {
    const recent = await db.get('SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?', [userId, now - DAY]);
    if (Number(recent.n) >= DAILY_LIMIT) throw new ModerationError(`วันนี้ส่งข้อความครบ ${DAILY_LIMIT} ครั้งแล้ว ส่งใหม่พรุ่งนี้`, 'FEEDBACK_LIMIT', 429);
    let seriesId = input.seriesId;
    if (seriesId && !(await db.get('SELECT id FROM series WHERE id = ? AND owner_id = ?', [seriesId, userId]))) seriesId = null;
    const row = await db.get('INSERT INTO feedback (user_id, kind, message, page, series_id, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', [
      userId,
      input.kind,
      input.message,
      input.page,
      seriesId,
      now,
    ]);
    return { id: row.id };
  });
}

// open = ยังไม่จัดการ (เรียงเก่าก่อน) · done = จัดการแล้ว (ล่าสุดก่อน 100 รายการ)
async function listFeedback(state = 'open') {
  const done = state === 'done';
  return db.all(
    `SELECT f.id, f.kind, f.message, f.page, f.created_at AS createdAt, f.resolved_at AS resolvedAt,
       u.email, f.series_id AS seriesId, s.name AS seriesName, s.suspended_at AS seriesSuspendedAt
     FROM feedback f LEFT JOIN users u ON u.id = f.user_id LEFT JOIN series s ON s.id = f.series_id AND s.owner_id = f.user_id
     WHERE f.resolved_at IS ${done ? 'NOT NULL' : 'NULL'}
     ORDER BY ${done ? 'f.resolved_at DESC' : 'f.created_at'}, f.id LIMIT 100`
  );
}

async function openFeedbackCount() {
  return Number((await db.get('SELECT COUNT(*) AS n FROM feedback WHERE resolved_at IS NULL')).n);
}

// จัดการแล้ว / ย้อนกลับเป็นยังไม่จัดการ
async function setFeedbackResolved(id, resolved) {
  return (await db.run('UPDATE feedback SET resolved_at = ? WHERE id = ?', [resolved ? Date.now() : null, id])).changes > 0;
}

// เรื่องทั้งหมดในเว็บ (ผู้ดูแล): ชื่อ เจ้าของ จำนวนตอน สถานะระงับ · ไม่มีเนื้อหา
async function listAllSeries() {
  return db.all(
    `SELECT s.id, s.name, u.email AS ownerEmail, s.owner_id AS ownerId, s.suspended_at AS suspendedAt, s.suspend_reason AS suspendReason,
       (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL) AS chapterCount
     FROM series s LEFT JOIN users u ON u.id = s.owner_id ORDER BY s.suspended_at IS NULL, LOWER(u.email), LOWER(s.name)`
  );
}

async function seriesOwner(id) {
  return (await db.get('SELECT owner_id AS owner FROM series WHERE id = ?', [id]))?.owner ?? null;
}

// ระงับ (ต้องมีเหตุผล) / ปลด · คืน false ถ้าไม่มีเรื่องนี้
async function suspendSeries(id, reason) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) throw new ModerationError('ใส่เหตุผลก่อน (เจ้าของเรื่องจะเห็น)', 'REASON_REQUIRED');
  if (text.length > MAX_REASON) throw new ModerationError(`เหตุผลยาวเกินไป (ไม่เกิน ${MAX_REASON} ตัวอักษร)`, 'REASON_TOO_LONG');
  return (await db.run('UPDATE series SET suspended_at = ?, suspend_reason = ? WHERE id = ?', [Date.now(), text, id])).changes > 0;
}

async function unsuspendSeries(id) {
  return (await db.run("UPDATE series SET suspended_at = NULL, suspend_reason = '' WHERE id = ?", [id])).changes > 0;
}

module.exports = {
  ModerationError,
  USER_KINDS,
  MAX_MESSAGE,
  DAILY_LIMIT,
  cleanFeedback,
  addFeedback,
  listFeedback,
  openFeedbackCount,
  setFeedbackResolved,
  listAllSeries,
  seriesOwner,
  suspendSeries,
  unsuspendSeries,
};
