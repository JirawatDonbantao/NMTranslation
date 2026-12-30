// PDF กดครั้งเดียว (เฟส 4.2): จัดหน้าเองบน server ด้วย pdfkit โทรศัพท์ได้ไฟล์เลย ไม่พึ่งหน้าพิมพ์ของเบราว์เซอร์
// ฟอนต์ Sarabun (OFL) แปลงจากไฟล์ของหน้าเว็บด้วย scripts/woff2-to-ttf.js · ชุดไทยกับละตินแยกไฟล์ จึงสลับฟอนต์ตามตัวอักษร
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT_DIR = path.join(__dirname, '../../assets/fonts');
const fontData = (name) => fs.readFileSync(path.join(FONT_DIR, `sarabun-${name}.ttf`));

const PAGE = { width: 595.28, height: 841.89, left: 54, right: 54, top: 60, bottom: 66 };
const CONTENT = PAGE.width - PAGE.left - PAGE.right;
const BOTTOM = PAGE.height - PAGE.bottom;
const BODY = { size: 12, line: 21, gap: 10, weight: '400' };
const HEADING = { size: 17, line: 27, gap: 18, weight: '600' };
const TITLE = { size: 26, line: 40, gap: 14, weight: '600' };
// ต้องตรงกับห้องอ่าน: บรรทัดหน้าต่างระบบ [..] 【..】
const SYSTEM_LINE = /^\s*[[【].*[\]】]\s*$/;

// สัญลักษณ์ที่ Sarabun ไม่มี → ตัวใกล้เคียง · นอกนั้นที่ไม่มีในฟอนต์ = ? (นับให้หน้าเว็บบอกผู้ใช้)
const SWAP = { '【': '[', '】': ']', '「': '“', '」': '”', '『': '“', '』': '”', '→': '->', '～': '~', '‑': '-', '‐': '-', '―': '—' };
for (const c of '❖●○★☆◆◇■□▪▫►▶') SWAP[c] = '•';

const THAI = /[฀-๿]/;
const CLOSING = /^[”’)\]}…,.!?:;ๆฯ%]+$/u;
const OPENING = /^[“‘([{]+$/u;
const words = new Intl.Segmenter('th', { granularity: 'word' });
const graphemes = new Intl.Segmenter('th', { granularity: 'grapheme' });

class Typesetter {
  constructor(doc) {
    this.doc = doc;
    this.unknown = 0;
    this.widths = new Map();
    for (const weight of ['400', '600']) {
      for (const script of ['thai', 'latin']) doc.registerFont(`${script}-${weight}`, fontData(`${script}-${weight}`));
    }
    const fontOf = (script) => doc.font(`${script}-400`)._font.font;
    this.thai = fontOf('thai');
    this.latin = fontOf('latin');
  }

  // pdfkit จำผลวางอักษรของทุกข้อความไว้จนจบเล่ม ไทยไม่เว้นวรรค = ทุกบรรทัดไม่ซ้ำ เรื่อง 801 ตอนใช้ 1.7 GB
  // ล้างทุกตอน: หน่วยความจำคงที่ (ปิดความจำไปเลยได้ผลเหมือนกันแต่ช้ากว่า 4 เท่า)
  forgetLayouts() {
    for (const font of Object.values(this.doc._fontFamilies)) font.layoutCache = Object.create(null);
  }

  clean(text) {
    let out = '';
    for (const char of text.normalize('NFC')) {
      const code = char.codePointAt(0);
      if (/\s/u.test(char)) out += ' ';
      else if (this.thai.hasGlyphForCodePoint(code) || this.latin.hasGlyphForCodePoint(code)) out += char;
      else if (SWAP[char]) out += SWAP[char];
      else if (!/[\p{Cc}\p{Cf}\p{Mn}]/u.test(char)) {
        out += '?'; // อักขระควบคุม/มองไม่เห็นทิ้งเฉยๆ
        this.unknown++;
      }
    }
    return out.replace(/ +/g, ' ').trim();
  }

  // แบ่งเป็นช่วงฟอนต์เดียวกัน (ช่องว่างไปกับช่วงก่อนหน้า ถ้าฟอนต์นั้นมี)
  runs(text) {
    const list = [];
    for (const char of text) {
      const script = char === ' ' && list.length ? list.at(-1).script : THAI.test(char) ? 'thai' : 'latin';
      if (list.at(-1)?.script === script) list.at(-1).text += char;
      else list.push({ script, text: char });
    }
    return list;
  }

  width(text, style) {
    const key = `${style.weight}|${style.size}|${text}`;
    let value = this.widths.get(key);
    if (value === undefined) {
      value = 0;
      for (const run of this.runs(text)) value += this.doc.font(`${run.script}-${style.weight}`).fontSize(style.size).widthOfString(run.text);
      if (this.widths.size > 20000) this.widths.clear(); // เรื่องยาวมาก ไม่ให้จำไม่รู้จบ
      this.widths.set(key, value);
    }
    return value;
  }

  // ชิ้นที่ห้ามตัดกลาง: คำ + เครื่องหมายปิดที่ตามมา, เครื่องหมายเปิด + คำถัดไป
  pieces(text) {
    const list = [];
    let glue = '';
    for (const { segment } of words.segment(text)) {
      if (OPENING.test(segment)) glue += segment;
      else if (CLOSING.test(segment) && list.length && !glue && list.at(-1) !== ' ') list[list.length - 1] += segment;
      else {
        list.push(glue + segment);
        glue = '';
      }
    }
    if (glue) list.push(glue);
    return list;
  }

  lines(text, style, max = CONTENT) {
    const lines = [];
    let line = '';
    let used = 0;
    const flush = () => {
      if (line.trim()) lines.push(line.trimEnd());
      line = '';
      used = 0;
    };
    const add = (piece, width) => {
      line += piece;
      used += width;
    };
    for (const piece of this.pieces(this.clean(text))) {
      const width = this.width(piece, style);
      if (piece === ' ') {
        if (line) add(piece, width);
      } else if (used + width <= max) add(piece, width);
      else {
        flush();
        if (width <= max) add(piece, width);
        else {
          // คำเดียวยาวเกินบรรทัด: ตัดระหว่างตัวอักษร (ไม่แยกสระ/วรรณยุกต์)
          for (const { segment } of graphemes.segment(piece)) {
            const w = this.width(segment, style);
            if (used + w > max) flush();
            add(segment, w);
          }
        }
      }
    }
    flush();
    return lines;
  }

  draw(text, y, style, align = 'left') {
    const width = align === 'center' ? this.width(text, style) : 0;
    let x = align === 'center' ? PAGE.left + Math.max(0, (CONTENT - width) / 2) : PAGE.left;
    for (const run of this.runs(text)) {
      this.doc.font(`${run.script}-${style.weight}`).fontSize(style.size);
      this.doc.text(run.text, x, y + style.line * 0.7, { lineBreak: false, baseline: 'alphabetic' });
      x += this.doc.widthOfString(run.text);
    }
  }
}

// เขียน PDF ลง stream ทีละหน้า · พักให้งานอื่นของ server ทำทุกตอน · isCancelled() = ผู้ใช้ปิดไปแล้ว หยุด
async function writeBookPdf(book, { single = false, stream, isCancelled = () => false }) {
  const doc = new PDFDocument({ size: [PAGE.width, PAGE.height], margin: 0, autoFirstPage: false, info: { Title: book.series.name, Creator: 'NMT' } });
  const failed = new Promise((_, reject) => doc.on('error', reject));
  failed.catch(() => {});
  doc.pipe(stream);
  const type = new Typesetter(doc);
  let y = 0;
  let pageNumber = 0;
  const newPage = () => {
    doc.addPage();
    pageNumber++;
    type.draw(String(pageNumber), PAGE.height - 46, { ...BODY, size: 10 }, 'center');
    y = PAGE.top;
  };
  const block = (text, style, align) => {
    const lines = type.lines(text, style);
    for (let i = 0; i < lines.length; ) {
      let fit = Math.floor((BOTTOM - y) / style.line);
      const left = lines.length - i;
      // ไม่ทิ้งบรรทัดเดียวไว้ท้ายหน้า / ต้นหน้าถัดไป
      if (fit < left && left > 1 && i === 0 && fit === 1) fit = 0;
      if (left - fit === 1 && fit > 2) fit--;
      if (fit < 1) {
        newPage();
        continue;
      }
      for (const line of lines.slice(i, i + fit)) {
        type.draw(line, y, style, align);
        y += style.line;
      }
      i += fit;
    }
    y += style.gap;
  };

  if (!single) {
    newPage();
    y = PAGE.height * 0.35;
    block(book.series.name, TITLE, 'center');
    block(`${book.chapters.length} ตอน`, BODY, 'center');
  }
  for (const chapter of book.chapters) {
    if (isCancelled()) break;
    newPage();
    doc.outline.addItem(chapter.heading);
    block(chapter.heading, HEADING);
    for (const p of chapter.paragraphs) block(p, BODY, SYSTEM_LINE.test(p) ? 'center' : 'left');
    type.forgetLayouts();
    await new Promise((resolve) => setImmediate(resolve));
    // ปลายทางรับไม่ทัน → รอ (ไม่กองทั้งเล่มไว้ในหน่วยความจำ)
    if (stream.writableNeedDrain && !isCancelled()) {
      await new Promise((resolve) => {
        const done = () => {
          stream.off('drain', done);
          stream.off('close', done);
          resolve();
        };
        stream.on('drain', done);
        stream.on('close', done);
      });
    }
  }
  doc.end();
  return { pages: pageNumber, unknown: type.unknown };
}

// อักขระที่จะกลายเป็น ? (บอกก่อนส่งไฟล์ เพราะหัวข้อความส่งก่อนเนื้อหา)
function countUnknown(book) {
  const type = new Typesetter(new PDFDocument({ autoFirstPage: false }));
  const texts = [book.series.name, ...book.chapters.flatMap((c) => [c.heading, ...c.paragraphs])];
  for (const char of new Set(texts.join('').normalize('NFC'))) type.clean(char);
  return type.unknown;
}

module.exports = { writeBookPdf, countUnknown, Typesetter, BODY, CONTENT };
