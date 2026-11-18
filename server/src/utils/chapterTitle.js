// จัดชื่อตอนให้เป็นแบบเดียวกันทั้งเรื่อง (ไม่แตะฐานข้อมูล ทดสอบแบบ offline ได้)
//   ต้นฉบับ: "Chapter 7: Three Slaves and a Hero"   ไทย: "บทที่ 7: ทาสสามคนกับหนึ่งฮีโร่"
//   ตอนที่ไม่มีเลข (หรือเลข 0) = ตอนนำ ไม่ใส่เลข ไม่นับเป็นบท เช่น "The Nightmare Spell" / "มนต์ฝันร้าย"
// รับหัวตอนได้หลายแบบ: "Chapter 7 - 7: X", "Ch. 7 – X", "บท 2: X", "บทที่ 3 X", "ตอนที่ 4 - X", "Episode 5: X"
// และชื่อไฟล์ที่ขึ้นต้นด้วยเลข: "7Three Slaves and a Hero.txt", "8 Nothing at All.txt", "Chapter1 Nightmare Begins.txt"

const MAX_TITLE = 120;
const PREFIX = String.raw`(?:chapter|ch\.?|episode|ep\.?|บทที่|บท|ตอนที่|ตอน)`;
// หลังเลขบทอาจมีตัวคั่น และเลขซ้ำอีกรอบแบบ "Chapter 7 - 7: X"
const AFTER_NUMBER = String.raw`\s*(?:[-–—:.)]\s*)?(?:\d+\s*[-–—:.]\s*)?`;
const HEADING = new RegExp(String.raw`^\s*${PREFIX}\s*(\d+)\b${AFTER_NUMBER}(.*)$`, 'i');
const LEADING_NUMBER = /^\s*(\d+)\s*[-–—:._)]?\s*(.*)$/;

const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
const stripExtension = (name) => (name ?? '').replace(/\.[a-z0-9]{1,5}$/i, '');

// แยกหัวตอนเป็น { number, name } · ไม่ใช่หัวตอน = null
// allowBareNumber: ยอมรับเลขนำหน้าโดยไม่มีคำว่า Chapter (ใช้กับชื่อไฟล์เท่านั้น ข้อความในเนื้อเรื่องห้ามใช้)
function parseHeading(text, { allowBareNumber = false } = {}) {
  const line = clean(text);
  if (!line) return null;
  const heading = HEADING.exec(line);
  if (heading) {
    const number = Number(heading[1]);
    let name = clean(heading[2]);
    // หัวตอนซ้ำจากเว็บต้นทาง "Chapter 15 - Chapter 15 - 15: X" → ตัดหัวที่ซ้ำเลขเดิมออก (เจอจริง Shadow Slave บท 15–20)
    for (let again = HEADING.exec(name); again && Number(again[1]) === number; again = HEADING.exec(name)) {
      name = clean(again[2]);
    }
    return { number, name };
  }
  if (allowBareNumber) {
    const bare = LEADING_NUMBER.exec(line);
    if (bare) return { number: Number(bare[1]), name: clean(bare[2]) };
  }
  return null;
}

// เลขที่นับเป็นบทจริง (1 ขึ้นไป) · 0/null = ตอนนำ
const chapterNumber = (number) => (Number.isInteger(number) && number > 0 ? number : null);

function formatSourceTitle(number, name) {
  const n = chapterNumber(number);
  const label = clean(name);
  if (n === null) return label;
  return label ? `Chapter ${n}: ${label}` : `Chapter ${n}`;
}

function formatThaiTitle(number, name) {
  const n = chapterNumber(number);
  const label = clean(name);
  if (n === null) return label;
  return label ? `บทที่ ${n}: ${label}` : `บทที่ ${n}`;
}

// ชื่อไทยจากบรรทัดแรกของคำแปล ("บท 2: คาราวานทาส", "ตอนที่ 7 - 7: X", "X") → ชื่อแบบเดียวกันทั้งเรื่อง
function thaiTitleFromLine(line, number) {
  const parsed = parseHeading(line);
  const name = parsed ? parsed.name : clean(line);
  return formatThaiTitle(number ?? parsed?.number ?? null, name);
}

module.exports = { MAX_TITLE, parseHeading, chapterNumber, formatSourceTitle, formatThaiTitle, thaiTitleFromLine, stripExtension };
