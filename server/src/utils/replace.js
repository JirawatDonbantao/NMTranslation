// ค้น-แทนที่คำในคำแปล (ใช้ตอนแก้ศัพท์แล้วอยากเปลี่ยนทุกตอนที่แปลไปแล้ว)
// ภาษาไทยไม่เว้นวรรคระหว่างคำ → แทนที่ตรงตัวอักษรอาจไปโดนคำที่ยาวกว่า เช่น "มนต์" อยู่ใน "มนต์ฝันร้าย"
// วิธีกัน: คำที่ "ป้องกัน" (ศัพท์อื่นที่มีคำนี้อยู่ข้างใน + คำใหม่เองถ้ามีคำเดิมอยู่ข้างใน) ถูกปิดไว้ก่อนแทนที่ แล้วค่อยคืน

// ตัวปิดใช้อักษร Private Use (ไม่มีในข้อความจริง และไม่ใช่ตัวเลข ไม่งั้นแทนที่ "1" จะไปโดนตัวปิดเอง)
const MASK = (i) => `${String.fromCharCode(0xe100 + i)}`;
const UNMASK = /([-])/g;
const PRIVATE_USE = /[-]/;

// คำที่ต้องป้องกัน: ยาวกว่าคำที่จะเปลี่ยน และมีคำนั้นอยู่ข้างใน (เรียงยาวก่อน)
function protectedTerms(from, candidates) {
  return [...new Set(candidates)]
    .filter((term) => typeof term === 'string' && term.length > from.length && term.includes(from))
    .sort((a, b) => b.length - a.length)
    .slice(0, 0xf8ff - 0xe100);
}

function mask(text, terms) {
  let out = text;
  terms.forEach((term, i) => {
    out = out.split(term).join(MASK(i));
  });
  return out;
}

const unmask = (text, terms) => text.replace(UNMASK, (_, c) => terms[c.charCodeAt(0) - 0xe100]);

// คืน { count, text (หลังแทนที่), examples: [ข้อความรอบจุดที่เจอ] }
function replaceInText(text, from, to, terms, maxExamples = 2) {
  const masked = mask(text, terms);
  const parts = masked.split(from);
  const count = parts.length - 1;
  if (count === 0) return { count, text, examples: [] };
  const examples = [];
  let offset = 0;
  for (let i = 0; i < parts.length - 1 && examples.length < maxExamples; i += 1) {
    offset += parts[i].length;
    const before = unmask(masked.slice(Math.max(0, offset - 25), offset), terms).replace(/^.*\n/s, '');
    const after = unmask(masked.slice(offset + from.length, offset + from.length + 25), terms).replace(/\n.*$/s, '');
    examples.push({ before, after });
    offset += from.length;
  }
  return { count, text: unmask(parts.join(to), terms), examples };
}

module.exports = { protectedTerms, replaceInText, PRIVATE_USE };
