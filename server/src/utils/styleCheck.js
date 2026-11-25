// ตัวเตือนสำนวนแปล (0 คำขอ) — นับคำที่ AI ชอบใช้แบบแปลตายตัว แล้วเตือนเมื่อเกินเกณฑ์ต่อบท
// ที่มา: ไล่เทียบฉบับ AI กับฉบับเกลาบท 7–10 + ทดลองบท 11–12 (18 พ.ย. 2026) · เตือนอย่างเดียว ไม่แก้ให้เอง
// max = จำนวนที่ยังถือว่าปกติในหนึ่งบท (เกินจากนี้ = เตือน)
const STYLE_RULES = [
  { word: 'ทว่า', max: 2, hint: 'ใช้ "แต่" แทนบ้าง', except: [] },
  { word: 'สามารถ', max: 2, hint: 'ตัดทิ้ง หรือใช้ "ได้"', except: ['ความสามารถ'] },
  { word: 'ซึ่งหมายความว่า', max: 0, hint: 'ใช้ "แปลว่า" / "ก็คือ"', except: [] },
  { word: 'ผู้ซึ่ง', max: 0, hint: 'ใช้ "ที่" หรือเรียบเรียงใหม่', except: [] },
  { word: 'ได้รับการ', max: 0, hint: 'สำนวนแปล เรียบเรียงใหม่', except: [] },
  { word: 'ทำการ', max: 0, hint: 'ตัดทิ้ง ใช้กริยาตรงๆ', except: ['ทำการบ้าน', 'ทำการค้า', 'ที่ทำการ'] },
  { word: 'ประสบกับ', max: 0, hint: 'ใช้ "เจอ" / "พบ"', except: [] },
];

const occurrences = (text, word) => {
  const list = [];
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) list.push([at, at + word.length]);
  return list;
};
// จุดที่ใช้สำนวนนี้ในข้อความ [[start, end]] · ไม่นับที่อยู่ในคำยกเว้น หรือในคำแปลที่คลังศัพท์สั่งให้ใช้ (targets)
function findStyleMatches(text, rule, targets = []) {
  const found = occurrences(text, rule.word);
  if (!found.length) return found;
  const safe = [...(rule.except ?? []), ...targets].filter((w) => w?.includes(rule.word)).flatMap((w) => occurrences(text, w));
  return found.filter(([a, b]) => !safe.some(([c, d]) => a >= c && b <= d));
}

// คืน [{ word, count, max, hint }] เฉพาะคำที่เกินเกณฑ์ · rules = สำนวนที่ใช้ของเรื่อง
function findStyleHits(text, rules = STYLE_RULES, targets = []) {
  if (!text) return [];
  const hits = [];
  for (const rule of rules) {
    const count = findStyleMatches(text, rule, targets).length;
    if (count > rule.max) hits.push({ word: rule.word, count, max: rule.max, hint: rule.hint });
  }
  return hits;
}

// พิมพ์ผิด/รูปแบบที่เครื่องจับได้แน่ๆ (25 พ.ย. เจอจริงในบท 13–27) · เตือนอย่างเดียว
const TYPO_RULES = [
  { re: /(?:^|[^\u0e01-\u0e2e\u0e31-\u0e3a\u0e47-\u0e4e])[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]|[\u0e48-\u0e4b]{2}|[\u0e34-\u0e37]{2}|[\u0e30\u0e32]\u0e47|\u0e31[\u0e48-\u0e4b]?[\u0e01-\u0e2e]\u0e47/gmu, hint: 'สระหรือวรรณยุกต์ลอย' },
  { re: /เเ/g, hint: 'เ สองตัวแทน แ' },
  { re: /[^\S\n]{2,}(?=\S)/g, hint: 'เว้นวรรคเกิน' },
  { re: /[^\n]{0,8}“\s*$/gm, hint: 'เครื่องหมายคำพูดปิดกลับด้าน' },
  { re: /(ถ้า|แต่|และ|ก็|จะ|ได้|ให้|ของ|เป็น|ว่า)\1(?![ๆ])/g, hint: 'คำซ้ำติดกัน' },
];
function findTypoHits(text) {
  if (!text) return [];
  const hits = [];
  for (const { re, hint } of TYPO_RULES) {
    const found = [...text.matchAll(re)];
    if (!found.length) continue;
    const { index, 0: m } = found[0];
    const word = text.slice(Math.max(0, index - 8), index + m.length + 8).replace(/\s+/g, ' ').trim();
    hits.push({ word, count: found.length, max: 0, hint, typo: true });
  }
  return hits;
}

module.exports = { STYLE_RULES, TYPO_RULES, findStyleHits, findStyleMatches, findTypoHits };
