const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanWebText, isUiLine } = require('../src/utils/webText');
const { splitItems } = require('../src/utils/chapters');

// หน้าเว็บนิยายที่ก๊อปทั้งหน้า (Ctrl+A) · หัวตอนซ้ำ (breadcrumb + หัวเรื่อง) · เมนู · ปุ่มตอนก่อน/ถัดไป · ท้ายเว็บ
const PAGE = [
  'Home',
  'Novels',
  'Shadow Slave',
  'Chapter 11 - 11: Crossroads',
  '',
  'Chapter 11 - 11: Crossroads',
  '',
  'The three of them stood motionless, looking down in uneasy silence.',
  '',
  '"We have to go." Hero said.',
  '',
  'Next.',
  '',
  '« Prev | Next »',
  'Comments (23)',
  'Tip: You can use left, right, A and D keyboard keys to browse between chapters.',
  '© 2026 Some Novel Site',
  'https://example.com/chapters/12/',
].join('\n');

test('บรรทัดเมนู/ปุ่ม/ท้ายเว็บถูกตัด แต่บทพูดและประโยคเนื้อเรื่องไม่ถูกแตะ', async () => {
  const clean = cleanWebText(PAGE);
  for (const junk of ['Home', 'Novels', '« Prev | Next »', 'Comments (23)', 'Tip:', '© 2026', 'https://']) {
    assert.ok(!clean.includes(junk), `ยังมี ${junk}`);
  }
  assert.ok(clean.includes('"We have to go." Hero said.'));
  assert.ok(clean.includes('Next.'), 'Next. มีจุด = ประโยคในเรื่อง ไม่ใช่ปุ่ม');
  assert.ok(clean.includes('Shadow Slave'), 'ชื่อเรื่องสั้นๆ ไม่อยู่ในรายการเมนู = เก็บไว้');
});

test('isUiLine: ไม่ตัดบรรทัดยาว บรรทัดมีเครื่องหมายคำพูด หรือคำที่เป็นส่วนของประโยค', async () => {
  assert.equal(isUiLine('Next chapter'), true);
  assert.equal(isUiLine('→'), true);
  assert.equal(isUiLine('"Next!"'), false);
  assert.equal(isUiLine('He said that the next chapter of his life would begin tomorrow, and he was ready for it.'), false);
  assert.equal(isUiLine(''), false);
});

test('วางทั้งหน้าเว็บ → ได้ตอนเดียว ไม่มีตอนปลอมจากหัวซ้ำหรือหัวเว็บ', async () => {
  const chapters = splitItems([{ text: PAGE }]);
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].number, 11);
  assert.match(chapters[0].text, /^Chapter 11 - 11: Crossroads\n\nThe three of them/);
});

test('วางหลายตอนรวด (มีเมนูคั่น) → แยกตอนถูก ตัดเมนูทุกตอน', async () => {
  const two = [
    'Chapter 1: Start',
    'Line one of chapter one is long enough to be a real sentence in the story.',
    'Next Chapter',
    'Chapter 2: Middle',
    'Line one of chapter two is long enough to be a real sentence in the story.',
    'Previous Chapter',
  ].join('\n');
  const chapters = splitItems([{ text: two }]);
  assert.deepEqual(
    chapters.map((c) => c.number),
    [1, 2]
  );
  assert.ok(chapters.every((c) => !/Chapter$/m.test(c.text.split('\n').slice(1).join('\n'))));
});

test('บรรทัดแรก "21: First Performance" (ไม่มีคำว่า Chapter) = บทที่ 21 · ประโยคที่ขึ้นต้นด้วยเลขไม่นับ', async () => {
  const [c] = splitItems([{ text: ' 21: First Performance\nHis words hung in silence. The Sleepers looked at Sunny.' }]);
  assert.equal(c.number, 21);
  assert.equal(c.title, 'Chapter 21: First Performance');
  const [s] = splitItems([{ text: '3. He counted the coins slowly, one by one, and frowned.\nMore story.' }]);
  assert.equal(s.number, null, 'จบด้วยจุด = ประโยค ไม่ใช่ชื่อตอน');
});

test('บทนำยาวก่อนหัวตอนแรกยังเป็นตอนของมันเอง (ไม่ถูกตัดเป็นหัวเว็บ)', async () => {
  const prologue = `${'This is the prologue of the story and it keeps going. '.repeat(8)}\n\nChapter 1: A\nBody one.\n\nChapter 2: B\nBody two.`;
  assert.equal(splitItems([{ text: prologue }]).length, 3);
});
