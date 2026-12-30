// PDF จาก server (services/bookPdf.js): วางอักษรไทย ตัดบรรทัด ไฟล์จริง
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const PDFDocument = require('pdfkit');
const { BODY, CONTENT, Typesetter, countUnknown, writeBookPdf } = require('../src/services/bookPdf');

const book = { series: { name: 'เรื่อง' }, chapters: [{ id: 1, heading: 'บทที่ 1: ก', paragraphs: ['ผู้ใหญ่ที่ฝันร้าย', '[ระบบ]'] }, { id: 2, heading: 'บทที่ 2: ข', paragraphs: ['ก'.repeat(6000)] }] };
const make = async (options) => {
  const stream = new PassThrough();
  const parts = [];
  stream.on('data', (d) => parts.push(d));
  const ended = new Promise((resolve) => stream.on('end', resolve));
  const result = await writeBookPdf(book, { stream, ...options });
  await ended;
  return { ...result, bytes: Buffer.concat(parts) };
};

test('อักษรไทย: วรรณยุกต์บนสระและ ป ฝ ฟ ใช้รูปเฉพาะของฟอนต์ ไม่ลอยไม่ซ้อน', async () => {
  const type = new Typesetter(new PDFDocument({ autoFirstPage: false }));
  const names = (word) => type.thai.layout(word).glyphs.map((g) => g.name);
  assert.ok(names('ที่').includes('uni0E48.small'));
  assert.deepEqual(names('ปั้น').slice(1, 3), ['uni0E31.narrow', 'uni0E49.small']);
  assert.ok(names('ญู').includes('yoYingthai.less'));
});

test('ตัดบรรทัด: ไม่เกินความกว้าง ข้อความครบ ไม่ขึ้นบรรทัดด้วยเครื่องหมายปิด ไม่แยกสระ', async () => {
  const type = new Typesetter(new PDFDocument({ autoFirstPage: false }));
  const text = '“ผู้ใหญ่บ้านเดินไปที่ริมน้ำ” แล้วมองดูท้องฟ้าที่มืดครึ้มอย่างเงียบๆ (The Nightmare Spell) '.repeat(12).trim();
  const lines = type.lines(text, BODY);
  assert.ok(lines.length > 5);
  for (const line of lines) {
    assert.ok(type.width(line, BODY) <= CONTENT + 1, line);
    assert.doesNotMatch(line, /^[”’)ๆฯ.,!?\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/);
    assert.doesNotMatch(line, /[“‘(]$/);
  }
  assert.equal(lines.join('').replace(/ /g, ''), text.replace(/ /g, ''));
  assert.equal(type.lines('กี่'.repeat(400), BODY).join(''), 'กี่'.repeat(400));
});

test('สัญลักษณ์: แทนตัวใกล้เคียง · ที่ไม่มีในฟอนต์เป็น ? และนับ', async () => {
  const type = new Typesetter(new PDFDocument({ autoFirstPage: false }));
  assert.equal(type.clean('❖ 【ระบบ】\u0007\u200b'), '• [ระบบ]');
  assert.equal(type.clean('漢'), '?');
  assert.equal(countUnknown({ series: { name: 'ก' }, chapters: [{ heading: '漢', paragraphs: ['漢字'] }] }), 2);
});

test('ไฟล์ PDF: ปก + ขึ้นหน้าใหม่ทุกตอน · ตอนเดียวไม่มีปก · ยกเลิกแล้วหยุด', async () => {
  const all = await make();
  assert.equal(all.bytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(all.bytes.subarray(-8).toString().includes('%%EOF'));
  assert.equal((all.bytes.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, all.pages);
  assert.ok(all.pages >= 4);
  assert.equal((await make({ single: true })).pages, all.pages - 1);
  assert.equal((await make({ isCancelled: () => true })).pages, 1);
});

// เรื่องยาวเคยใช้หน่วยความจำ 1.7 GB (801 ตอน) เพราะ pdfkit จำผลวางอักษรของทุกบรรทัดจนจบเล่ม · server บนเว็บมี 512 MB
test('เรื่องยาว: หน่วยความจำไม่โตตามจำนวนตอน', { timeout: 120_000 }, () => {
  const script = `
    const { Writable } = require('node:stream');
    const { writeBookPdf } = require('./src/services/bookPdf');
    const words = ['ผู้ใหญ่', 'ที่', 'ฝันร้าย', 'เดิน', 'ริมน้ำ', 'มองดู', 'ท้องฟ้า', 'เงียบ', 'อย่าง', 'ดาบ', 'เงา', 'ปีศาจ'];
    let seed = 1;
    const word = () => words[(seed = (seed * 48271) % 2147483647) % words.length];
    const chapter = (n) => ({ id: n, heading: 'บทที่ ' + n, paragraphs: Array.from({ length: 60 }, () => Array.from({ length: 50 }, word).join('')) });
    const book = { series: { name: 'เรื่อง' }, chapters: Array.from({ length: 150 }, (_, i) => chapter(i + 1)) };
    (async () => {
      const result = await writeBookPdf(book, { stream: new Writable({ write: (c, e, done) => done() }) });
      console.log('pages ' + result.pages);
    })();
  `;
  const run = spawnSync(process.execPath, ['--max-old-space-size=160', '-e', script], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr.split('\n').find((l) => l.includes('FATAL')) ?? run.stderr.slice(0, 500));
  assert.match(run.stdout, /pages \d{3,}/);
});
