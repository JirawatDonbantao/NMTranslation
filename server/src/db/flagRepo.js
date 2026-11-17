// แจ้งว่าแปลแปลก (ตาราง chapter_flags) · เหตุผลเป็นรหัสคงที่ หน้าเว็บแปลงเป็นข้อความไทยเอง
const db = require('./database');

const REASONS = ['name', 'confusing', 'leftover', 'meaning', 'other'];
const REASON_LABELS = {
  name: 'ชื่อตัวละครเพี้ยน',
  confusing: 'ประโยคอ่านงง',
  leftover: 'คำหลุดภาษาอังกฤษ',
  meaning: 'ความหมายผิด',
  other: 'อื่นๆ',
};

const COLUMNS = `f.id, f.chapter_id AS chapterId, f.paragraph_index AS paragraphIndex, f.reason, f.note, f.excerpt,
  f.created_at AS createdAt, f.resolved_at AS resolvedAt`;

// เฉพาะที่ยังค้าง เรียงตามย่อหน้า
function listForChapter(chapterId) {
  return db
    .prepare(`SELECT ${COLUMNS} FROM chapter_flags f WHERE f.chapter_id = ? AND f.resolved_at IS NULL ORDER BY f.paragraph_index, f.id`)
    .all(chapterId);
}

// ที่ยังค้างของทั้งเรื่อง (การ์ดงานค้าง/โต๊ะนักแปล) พร้อมชื่อตอน
function listOpenForSeries(seriesId) {
  return db
    .prepare(
      `SELECT ${COLUMNS}, COALESCE(c.title_th, c.title) AS chapterTitle, c.position
       FROM chapter_flags f JOIN chapters c ON c.id = f.chapter_id
       WHERE c.series_id = ? AND f.resolved_at IS NULL ORDER BY c.position, f.paragraph_index`
    )
    .all(seriesId);
}

function addFlag({ chapterId, paragraphIndex, reason, note = '', excerpt = '' }) {
  const info = db
    .prepare(
      `INSERT INTO chapter_flags (chapter_id, paragraph_index, reason, note, excerpt, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(chapterId, paragraphIndex, reason, note, excerpt, Date.now());
  return db.prepare(`SELECT ${COLUMNS} FROM chapter_flags f WHERE f.id = ?`).get(info.lastInsertRowid);
}

function resolveFlag(id) {
  return db.prepare('UPDATE chapter_flags SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL').run(Date.now(), id).changes > 0;
}

// แก้ย่อหน้าแล้ว → ปิดเรื่องที่แจ้งไว้ในย่อหน้านั้นด้วย
function resolveParagraph(chapterId, paragraphIndex) {
  return db
    .prepare('UPDATE chapter_flags SET resolved_at = ? WHERE chapter_id = ? AND paragraph_index = ? AND resolved_at IS NULL')
    .run(Date.now(), chapterId, paragraphIndex).changes;
}

module.exports = { REASONS, REASON_LABELS, listForChapter, listOpenForSeries, addFlag, resolveFlag, resolveParagraph };
