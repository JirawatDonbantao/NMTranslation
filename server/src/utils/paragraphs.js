// จับคู่ย่อหน้าต้นฉบับ ↔ คำแปล (ใช้ร่วม: เติม ? คืน, ปุ่ม "ดูต้นฉบับ" ในห้องอ่าน, และงานเฟสหลัง)
// prompt บังคับให้คำแปลมีจำนวนย่อหน้า (บรรทัดที่มีเนื้อหา) เท่าต้นฉบับ จึงจับคู่ตามลำดับได้
// ถ้าจำนวนไม่เท่ากัน = จับคู่ไม่ได้แน่ๆ → aligned: false (ผู้เรียกต้องไม่เดา)

// ย่อหน้า = บรรทัดที่มีเนื้อหา คืน [{ index (เลขบรรทัดในข้อความเดิม), text }]
function splitParagraphs(text) {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((line, index) => ({ index, text: line }))
    .filter((p) => p.text.trim());
}

// คืน { aligned, pairs: [{ source, translation }] } · ถ้าไม่ aligned → pairs มีแค่คำแปล (source = null)
function alignParagraphs(sourceText, translation) {
  const source = splitParagraphs(sourceText);
  const target = splitParagraphs(translation);
  const aligned = source.length > 0 && source.length === target.length;
  return {
    aligned,
    pairs: target.map((p, i) => ({ source: aligned ? source[i].text.trim() : null, translation: p.text.trim() })),
    sourceCount: source.length,
    translationCount: target.length,
  };
}

module.exports = { splitParagraphs, alignParagraphs };
