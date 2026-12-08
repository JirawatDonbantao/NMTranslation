// กันข้ามบัญชี (เฟส 4.6): ตรวจเจ้าของที่จุดเดียวก่อนเข้าทุกเส้นทางที่มีเลขของในที่อยู่
//   /series/:id/…  /chapters/:id/…  /flags/:id/…  /glossary/:entryId/…
// ของคนอื่น / ไม่มีอยู่ / เลขไม่ถูกต้อง = 404 "ไม่พบ" (ไม่บอกว่ามีอยู่) · ตอนในถังขยะยังเป็นของเจ้าของเดิม (กู้คืน/ลบถาวรได้)
// เลขที่ส่งมาใน body (เช่น seriesId ของแปลด่วน, otherId ของรวมตัวละคร) กันอีกชั้นที่ตัวดึงข้อมูลใน db/* (กรองตามเจ้าของ)
// เพิ่มชนิดของใหม่ในที่อยู่ = เพิ่มใน KINDS · test/crossAccount.test.js ไล่ยิงทุกเส้นทางด้วยบัญชีอื่น
const db = require('../db/client');
const { currentOwner } = require('../services/owner');

const KINDS = {
  series: { sql: 'SELECT owner_id AS owner FROM series WHERE id = ?', missing: 'ไม่พบเรื่องนี้' },
  chapters: {
    sql: 'SELECT s.owner_id AS owner FROM chapters c JOIN series s ON s.id = c.series_id WHERE c.id = ?',
    missing: 'ไม่พบตอนนี้',
  },
  flags: {
    sql: `SELECT s.owner_id AS owner FROM chapter_flags f JOIN chapters c ON c.id = f.chapter_id JOIN series s ON s.id = c.series_id
          WHERE f.id = ?`,
    missing: 'ไม่พบรายการแจ้งนี้',
  },
  glossary: {
    sql: 'SELECT s.owner_id AS owner FROM glossary_entries g JOIN series s ON s.id = g.series_id WHERE g.id = ?',
    missing: 'ไม่พบศัพท์นี้',
  },
};
// i = ไม่สนตัวพิมพ์: Express จับคู่ที่อยู่แบบไม่สนตัวพิมพ์ (/SERIES/1 ไปถึง route /series/:id) · เจอ 8 ธ.ค. 2026 ตอนไล่หาบัค
const PATH = /^\/(series|chapters|flags|glossary)\/([^/]+)/i;
const MAX_ID = 2 ** 53 - 1;

// ของที่เป็นของบัญชีนี้หรือไม่ (ใช้ใน test และที่อื่นได้)
async function owns(kind, id) {
  const row = await db.get(KINDS[kind].sql, [id]);
  return Boolean(row) && row.owner === currentOwner();
}

async function ownership(req, res, next) {
  const match = PATH.exec(req.path);
  if (!match) return next();
  const [, rawKind, raw] = match;
  const kind = rawKind.toLowerCase();
  const id = /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : null;
  if (!id || id > MAX_ID || !(await owns(kind, id))) return res.status(404).json({ error: KINDS[kind].missing });
  return next();
}

module.exports = { ownership, owns, KINDS };
