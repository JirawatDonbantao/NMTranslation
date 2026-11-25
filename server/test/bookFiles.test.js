// ไฟล์ดาวน์โหลด (client/src/lib/bookFiles.js, bookPlan.js) · เปิด docx กลับด้วยตัวอ่านของหน้าเพิ่มตอน
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (name) => import(pathToFileURL(path.join(__dirname, '../../client/src/lib', name)).href);
const book = {
  series: { name: 'เรื่อง <ทดสอบ> & "ก"' },
  chapters: [
    { id: 1, heading: 'บทที่ 1: น้ำ', paragraphs: ['“ผู้ใหญ่” <b>&amp;\u0007 ก็ 😀', '[ระบบ: ตื่น]', '# ไม่ใช่หัวข้อ'] },
    { id: 2, heading: 'บทที่ 2: ไฟ', paragraphs: ['จบ'] },
  ],
};

test('ชื่อไฟล์: ตัดอักขระต้องห้าม ชื่อสงวน จุดท้าย และความยาว', async () => {
  const { safeFileName, bookFileName } = await load('bookFiles.js');
  assert.equal(safeFileName('บทที่ 1: ก/ข?'), 'บทที่ 1- ก-ข-');
  assert.equal(safeFileName('con'), '_con');
  assert.equal(safeFileName('ชื่อ... '), 'ชื่อ');
  assert.equal(safeFileName('\u202e\n'), 'NMT');
  assert.ok(Buffer.byteLength(`${safeFileName('ก'.repeat(500))}.docx`) <= 255);
  assert.ok(bookFileName({ ...book, series: { name: 'ก'.repeat(200) } }, true).includes('บทที่ 1'));
});

test('TXT มี BOM/CRLF · Markdown กันหัวข้อปลอม', async () => {
  const { toTxt, toMarkdown } = await load('bookFiles.js');
  assert.equal(toTxt({ ...book, chapters: [book.chapters[1]] }, true), '\ufeffบทที่ 2: ไฟ\r\n\r\nจบ\r\n');
  assert.ok(toTxt(book, false).includes('* * *'));
  assert.ok(toMarkdown(book).includes('## บทที่ 1: น้ำ') && toMarkdown(book).includes('\\# ไม่ใช่หัวข้อ'));
});

test('Word: zip เปิดกลับได้ ข้อความครบ XML สะอาด ขึ้นหน้าใหม่ทุกตอน', async () => {
  const { toDocx, docxParts } = await load('bookFiles.js');
  const { openZip, readImportFiles } = await load('importFiles.js');
  const bytes = new Uint8Array(await (await toDocx(book, false)).arrayBuffer());
  assert.ok(openZip(bytes));
  const result = await readImportFiles([new File([bytes], 'a.docx')]);
  const document = docxParts(book, false)['word/document.xml'];
  const text = JSON.stringify(result);
  for (const part of ['เรื่อง <ทดสอบ> & "ก"', '“ผู้ใหญ่” <b>&amp; ก็ 😀', '[ระบบ: ตื่น]', 'จบ']) assert.ok(text.includes(JSON.stringify(part).slice(1, -1)), part);
  assert.ok(!document.includes('\u0007'));
  assert.equal(document.split('<w:pageBreakBefore/>').length - 1, 1);
  assert.ok(!docxParts(book, true)['word/document.xml'].includes('"Title"'));
});

test('เลือกตอน: ข้ามที่ยังไม่แปล เตือนที่ไม่ครบ ช่วงสลับหัวท้ายได้', async () => {
  const { bookPlan } = await load('bookPlan.js');
  const list = [
    { id: 5, hasTranslation: true },
    { id: 3, hasTranslation: false },
    { id: 9, hasTranslation: true, manualCounts: { done: 1, total: 4 } },
    { id: 7, hasTranslation: true, error: 'ย่อหน้าหาย 1' },
  ];
  const ids = (plan) => plan.included.map((c) => c.id);
  const all = bookPlan(list, { scope: 'all' });
  assert.deepEqual([ids(all), all.skipped.length, all.incomplete.map((x) => x.reason), all.from], [[5, 9, 7], 1, ['แปลเองยังไม่ครบ 1/4', 'ย่อหน้าหาย 1'], null]);
  assert.deepEqual(ids(bookPlan(list, { scope: 'one', chapterId: 9 })), [9]);
  const range = bookPlan(list, { scope: 'range', from: 9, to: 5 });
  assert.deepEqual([ids(range), range.from, range.to], [[5, 9], 5, 9]);
});
