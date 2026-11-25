// ตอนหนึ่งตอนในไฟล์ดาวน์โหลด: หัวตอน + ย่อหน้า (เฟส 4.2)
const { splitParagraphs } = require('./paragraphs');

// ต้องตรงกับห้องอ่าน (Reader.jsx isTitle)
const isHeading = (line) => /^(?:บทที่|ตอนที่)\s*\d+/.test(line) && line.length < 120;

// หัวตอน: ชื่อเดียวกับในรายการตอน (แก้เลขบท/ชื่อแล้วตรงกัน) > บรรทัดแรกของคำแปล > ชื่อต้นฉบับ · บรรทัดแรกที่เป็นหัวตอนไม่ซ้ำในเนื้อหา
function toBookChapter(row) {
  const lines = splitParagraphs(row.text).map((p) => p.text.trim());
  const first = isHeading(lines[0]) || lines[0] === row.titleTh ? lines[0] : null;
  const heading = row.titleTh || first || row.title;
  return { id: row.id, heading, paragraphs: first ? lines.slice(1) : lines };
}

module.exports = { toBookChapter };
