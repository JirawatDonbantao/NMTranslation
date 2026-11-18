// ตัวเตือนสำนวนแปล (0 คำขอ) — นับคำที่ AI ชอบใช้แบบแปลตายตัว แล้วเตือนเมื่อเกินเกณฑ์ต่อบท
// ที่มา: ไล่เทียบฉบับ AI กับฉบับเกลาบท 7–10 + ทดลองบท 11–12 (18 พ.ย. 2026) · เตือนอย่างเดียว ไม่แก้ให้เอง
// max = จำนวนที่ยังถือว่าปกติในหนึ่งบท (เกินจากนี้ = เตือน)
const STYLE_RULES = [
  { word: 'ทว่า', max: 2, hint: 'ใช้ "แต่" แทนบ้าง' },
  { word: 'สามารถ', max: 2, hint: 'ตัดทิ้ง หรือใช้ "ได้"' },
  { word: 'ซึ่งหมายความว่า', max: 0, hint: 'ใช้ "แปลว่า" / "ก็คือ"' },
  { word: 'ผู้ซึ่ง', max: 0, hint: 'ใช้ "ที่" หรือเรียบเรียงใหม่' },
  { word: 'ได้รับการ', max: 0, hint: 'สำนวนแปล เรียบเรียงใหม่' },
  { word: 'ทำการ', max: 0, hint: 'ตัดทิ้ง ใช้กริยาตรงๆ' },
  { word: 'ประสบกับ', max: 0, hint: 'ใช้ "เจอ" / "พบ"' },
];

// คืน [{ word, count, max, hint }] เฉพาะคำที่เกินเกณฑ์
function findStyleHits(text) {
  if (!text) return [];
  const hits = [];
  for (const rule of STYLE_RULES) {
    const count = text.split(rule.word).length - 1;
    if (count > rule.max) hits.push({ word: rule.word, count, max: rule.max, hint: rule.hint });
  }
  return hits;
}

module.exports = { STYLE_RULES, findStyleHits };
