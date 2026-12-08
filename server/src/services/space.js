// พื้นที่ที่แต่ละบัญชีใช้ (เฟส 4.6) · นับเป็นไบต์จริง (ไทย 1 ตัว = 3 ไบต์)
// นับ: ต้นฉบับ/คำแปล/ฉบับแก้/คำแปลค้าง/สรุป/ผลเกลาของทุกตอน (รวมในถังขยะ), ปกเรื่อง, รูปตัวละคร, คลังศัพท์, รายการแจ้ง
// ไม่นับ: แคชคำแปล (ระบบเก็บเอง ผู้ใช้ลบเองไม่ได้ และซ้ำกับคำแปลในตอนอยู่แล้ว), บันทึกคำขอ
const db = require('../db/client');

const MB = 1024 * 1024;
// เสนอ 40 MB ต่อคน (plan-phase4 4.6) · แอดมินไม่จำกัด · ตั้งเองได้ด้วย NMT_SPACE_LIMIT_MB (0 = ไม่จำกัด)
function limitBytes() {
  const raw = process.env.NMT_SPACE_LIMIT_MB;
  const mb = raw === undefined || raw === '' ? 40 : Number(raw);
  return Number.isFinite(mb) && mb > 0 ? Math.round(mb * MB) : null;
}

async function usedBytes(owner) {
  await db.ready();
  const len = (col) => (db.dialect === 'postgres' ? `COALESCE(octet_length(${col}), 0)` : `COALESCE(LENGTH(CAST(${col} AS BLOB)), 0)`);
  const mine = 'SELECT id FROM series WHERE owner_id = ?';
  const parts = [
    [`SELECT COALESCE(SUM(${len('cover')} + ${len('name')} + ${len('style_note')} + ${len('synopsis')} + ${len('style_rules')}), 0) AS n FROM series WHERE owner_id = ?`],
    [
      `SELECT COALESCE(SUM(${['source_text', 'ai_translation', 'edited_translation', 'partial_translation', 'summary', 'refine_json', 'title', 'title_th'].map(len).join(' + ')}), 0) AS n
       FROM chapters WHERE series_id IN (${mine})`,
    ],
    [`SELECT COALESCE(SUM(${['source', 'target', 'note', 'avoid', 'profile'].map(len).join(' + ')}), 0) AS n FROM glossary_entries WHERE series_id IN (${mine})`],
    [`SELECT COALESCE(SUM(${len('i.data')}), 0) AS n FROM character_images i JOIN glossary_entries g ON g.id = i.entry_id WHERE g.series_id IN (${mine})`],
    [
      `SELECT COALESCE(SUM(${len('f.note')} + ${len('f.excerpt')}), 0) AS n FROM chapter_flags f JOIN chapters c ON c.id = f.chapter_id
       WHERE c.series_id IN (${mine})`,
    ],
  ];
  let total = 0;
  for (const [sql] of parts) total += Number((await db.get(sql, [owner])).n) || 0;
  return total;
}

module.exports = { usedBytes, limitBytes, MB };
