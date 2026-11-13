// งานหลังแปลที่โค้ดทำได้แน่นอนกว่าการสั่ง Gemini ใน prompt (Gemini ทำตามกฎไม่สม่ำเสมอข้ามรอบ)
// 1) แปลงเครื่องหมายคำพูดตรง " เป็นแบบโค้ง “ ” และ ' เป็น ‘ ’ ตามที่นิยายไทยใช้ + ลบ : ก่อนบทพูด
// 2) หาคำหรืออักษรต้นฉบับที่หลุดมาในคำแปล (อังกฤษ / ญี่ปุ่น / จีน / เกาหลี) เพื่อเตือนผู้ใช้ ไม่แปลใหม่อัตโนมัติเพราะเสียโควตา

// แปลง " ทีละบรรทัด: ตัวที่ 1, 3, 5... เป็นตัวเปิด “ ตัวที่ 2, 4... เป็นตัวปิด ”
// นับใหม่ทุกบรรทัด เพราะนิยายอังกฤษเวลาบทพูดยาวหลายย่อหน้า ย่อหน้าแรกจะมีแค่ตัวเปิด แล้วย่อหน้าถัดไปเปิดใหม่
function normalizeQuotes(text) {
  return text
    .split('\n')
    .map((line) => {
      let open = true;
      return line.replace(/"/g, () => {
        const mark = open ? '“' : '”';
        open = !open;
        return mark;
      });
    })
    .join('\n');
}

// ' ใช้กับความคิดในใจแบบ 'อะไรนะ?' → ‘อะไรนะ?’ แปลงเฉพาะบรรทัดที่มีจำนวนคู่ (กันไปแตะ apostrophe ในคำอังกฤษที่หลุดมา)
function normalizeSingleQuotes(text) {
  return text
    .split('\n')
    .map((line) => {
      const count = (line.match(/'/g) || []).length;
      if (count === 0 || count % 2 !== 0) return line;
      let open = true;
      return line.replace(/'/g, () => {
        const mark = open ? '‘' : '’';
        open = !open;
        return mark;
      });
    })
    .join('\n');
}

// ภาษาไทยไม่ใส่ : ท้ายบรรทัดบรรยายก่อนบทพูด ("เขาพูดต่อ:" แล้วขึ้นบรรทัดใหม่เป็น “...”) ลบออก
function removeColonBeforeDialogue(text) {
  const lines = text.split('\n');
  return lines
    .map((line, index) => {
      if (!/[:：]\s*$/.test(line) || line.trimStart().startsWith('[')) return line;
      const next = lines.slice(index + 1).find((l) => l.trim());
      return next && /^\s*[“"‘']/.test(next) ? line.replace(/\s*[:：]\s*$/, '') : line;
    })
    .join('\n');
}

const LEFTOVER_PATTERNS = [
  { type: 'อังกฤษ', regex: /[A-Za-z][A-Za-z'’-]*[A-Za-z]/g },
  { type: 'ญี่ปุ่น/จีน', regex: /[぀-ヿ㐀-䶿一-鿿]+/g },
  { type: 'เกาหลี', regex: /[가-힯ᄀ-ᇿ]+/g },
];

const MAX_WARNINGS = 20;

// คืนรายการคำที่หลุด: { type, text, line, count } เรียงตามบรรทัดที่เจอครั้งแรก (คำซ้ำนับรวมกัน)
function findLeftovers(text) {
  const found = new Map();
  text.split('\n').forEach((lineText, index) => {
    for (const { type, regex } of LEFTOVER_PATTERNS) {
      for (const match of lineText.matchAll(regex)) {
        const key = `${type}:${match[0]}`;
        const existing = found.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          found.set(key, { type, text: match[0], line: index + 1, count: 1 });
        }
      }
    }
  });
  return [...found.values()].sort((a, b) => a.line - b.line).slice(0, MAX_WARNINGS);
}

function postprocessTranslation(text) {
  const normalized = removeColonBeforeDialogue(normalizeSingleQuotes(normalizeQuotes(text)));
  return { text: normalized, leftovers: findLeftovers(normalized) };
}

module.exports = {
  normalizeQuotes,
  normalizeSingleQuotes,
  removeColonBeforeDialogue,
  findLeftovers,
  postprocessTranslation,
};
