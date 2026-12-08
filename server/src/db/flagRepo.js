// แจ้งว่าแปลแปลก (ตาราง chapter_flags) · เหตุผลเป็นรหัสคงที่ หน้าเว็บแปลงเป็นข้อความไทยเอง
const db = require('./client');
const { currentOwner } = require('../services/owner');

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
  return db.all(`SELECT ${COLUMNS} FROM chapter_flags f WHERE f.chapter_id = ? AND f.resolved_at IS NULL ORDER BY f.paragraph_index, f.id`, [chapterId]);
}

// ที่ยังค้างของทั้งเรื่อง (การ์ดงานค้าง/โต๊ะนักแปล) พร้อมชื่อตอน
function listOpenForSeries(seriesId) {
  return db.all(
    `SELECT ${COLUMNS}, COALESCE(c.title_th, c.title) AS chapterTitle, c.position
     FROM chapter_flags f JOIN chapters c ON c.id = f.chapter_id
     WHERE c.series_id = ? AND c.deleted_at IS NULL AND f.resolved_at IS NULL ORDER BY c.position, f.paragraph_index`,
    [seriesId]
  );
}

async function addFlag({ chapterId, paragraphIndex, reason, note = '', excerpt = '' }) {
  const { id } = await db.get(
    `INSERT INTO chapter_flags (chapter_id, paragraph_index, reason, note, excerpt, created_at)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    [chapterId, paragraphIndex, reason, note, excerpt, Date.now()]
  );
  return db.get(`SELECT ${COLUMNS} FROM chapter_flags f WHERE f.id = ?`, [id]);
}

async function resolveFlag(id) {
  // เฉพาะของเจ้าของปัจจุบัน (4.6: ชั้นที่สอง ต่อจากตัวกันที่ทางเข้า)
  return (
    await db.run(
      `UPDATE chapter_flags SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL
       AND chapter_id IN (SELECT c.id FROM chapters c JOIN series s ON s.id = c.series_id WHERE s.owner_id = ?)`,
      [Date.now(), id, currentOwner()]
    )
  ).changes > 0;
}

// แก้ย่อหน้าแล้ว → ปิดเรื่องที่แจ้งไว้ในย่อหน้านั้นด้วย
async function resolveParagraph(chapterId, paragraphIndex) {
  return (
    await db.run('UPDATE chapter_flags SET resolved_at = ? WHERE chapter_id = ? AND paragraph_index = ? AND resolved_at IS NULL', [
      Date.now(),
      chapterId,
      paragraphIndex,
    ])
  ).changes;
}

// แทรก/ลบบรรทัดคำแปล (ซ่อมย่อหน้าที่ AI ตกหล่น/เติมเอง) → เลขย่อหน้าของเรื่องที่แจ้งไว้เลื่อนตาม · delta = +1 แทรก, -1 ลบ
async function shiftParagraphs(chapterId, from, delta) {
  if (delta < 0) await resolveParagraph(chapterId, from); // บรรทัดที่ถูกลบ = เรื่องที่แจ้งไว้ตรงนั้นจบไปด้วย
  await db.run('UPDATE chapter_flags SET paragraph_index = paragraph_index + ? WHERE chapter_id = ? AND paragraph_index >= ?', [
    delta,
    chapterId,
    delta < 0 ? from + 1 : from,
  ]);
}

module.exports = { REASONS, REASON_LABELS, listForChapter, listOpenForSeries, addFlag, resolveFlag, resolveParagraph, shiftParagraphs };
