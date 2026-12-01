// ตัวแยกตอน + จับคู่ย่อหน้า + แนวเรื่องใน prompt (offline ไม่แตะ DB)
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  splitText,
  splitItems,
  titleOf,
  translatedTitleOf,
  chapterNumberOf,
  chapterInfoOf,
  normalizeTranslatedHeading,
} = require('../src/utils/chapters');
const { alignParagraphs, splitParagraphs } = require('../src/utils/paragraphs');
const { buildGlossaryBlock } = require('../src/services/glossary');

test('ข้อความยาวที่มีหัวตอนหลายหัว ถูกตัดเป็นหลายตอน (อังกฤษ/ไทย ปนกันได้)', async () => {
  const text = 'Chapter 1: Start\n\nHello.\n\nบท 2: Caravan\n\nWorld.\n\nตอนที่ 3\nEnd.';
  const parts = splitText(text);
  assert.equal(parts.length, 3);
  assert.equal(parts[1], 'บท 2: Caravan\n\nWorld.');
});

test('หัวตอนเดียวหรือไม่มีหัว = ทั้งก้อนคือหนึ่งตอน · ข้อความก่อนหัวแรกเป็นตอนแยก', async () => {
  assert.equal(splitText('Chapter 9\nOnly one.').length, 1);
  assert.equal(splitText('No heading here.\nStill same.').length, 1);
  const withIntro = splitText('Author note line.\nChapter 1\nA\nChapter 2\nB');
  assert.deepEqual(withIntro, ['Author note line.', 'Chapter 1\nA', 'Chapter 2\nB']);
  // คำว่า chapter กลางประโยคไม่ใช่หัวตอน
  assert.equal(splitText('He read chapter 3 of the book.\nChapter 1\nA').length, 1);
});

test('ชื่อตอน: บรรทัดแรกที่เหมือนหัวเรื่อง ไม่งั้นใช้ชื่อไฟล์', async () => {
  assert.equal(titleOf('Chapter 1: Nightmare Begins\n\nA frail-looking young man...'), 'Chapter 1: Nightmare Begins');
  assert.equal(titleOf('The Nightmare Spell\n\n[This chapter...]'), 'The Nightmare Spell');
  assert.equal(titleOf('He walked in. It was cold.\nMore.', 'ตอนพิเศษ.txt'), 'ตอนพิเศษ');
});

test('ชื่อตอนไทย: บรรทัดแรกของคำแปล เฉพาะเมื่อต้นฉบับขึ้นต้นด้วยหัวตอน', async () => {
  assert.equal(translatedTitleOf('Chapter 2: Road\n\nText.', 'บทที่ 2: ถนน\n\nข้อความ'), 'บทที่ 2: ถนน');
  assert.equal(translatedTitleOf('He walked in. It was cold.\nMore.', 'เขาเดินเข้ามา\nต่อ'), null);
  assert.equal(translatedTitleOf('Chapter 2\nA', 'เขาเดินเข้ามาแล้วพูดว่า “ไป”'), null);
});

test('จัดชื่อตอนให้เป็นแบบเดียวกัน: หัวตอนหลายแบบ + ชื่อไฟล์ที่ขึ้นต้นด้วยเลข', async () => {
  const info = (text, name) => chapterInfoOf(text, name);
  assert.deepEqual(info('Chapter 7 - 7: Three Slaves and a Hero\n\nx', '7Three Slaves and a Hero.txt'), {
    number: 7,
    title: 'Chapter 7: Three Slaves and a Hero',
  });
  assert.deepEqual(info('บท 2: Slave Caravan\n\nx'), { number: 2, title: 'Chapter 2: Slave Caravan' });
  // หัวตอนซ้ำจากเว็บต้นทาง (Shadow Slave บท 15–20)
  assert.deepEqual(info('Chapter 15 - Chapter 15 - 15: Shadow Slave\n\nx'), { number: 15, title: 'Chapter 15: Shadow Slave' });
  assert.equal(translatedTitleOf('Chapter 15 - Chapter 15 - 15: Shadow Slave', 'บทที่ 15 - บทที่ 15 - 15: ทาสเงา\nx'), 'บทที่ 15: ทาสเงา');
  // เลขต่างกัน = ไม่ใช่หัวซ้ำ ไม่ตัด
  assert.deepEqual(info('Chapter 3: Chapter 4 Plan\n\nx'), { number: 3, title: 'Chapter 3: Chapter 4 Plan' });
  assert.deepEqual(info('Chapter1 Nightmare Begins\nx'), { number: 1, title: 'Chapter 1: Nightmare Begins' });
  // บรรทัดแรกเป็นเนื้อเรื่อง → ใช้เลขและชื่อจากชื่อไฟล์
  assert.deepEqual(info('He walked in. It was cold.\nMore.', '8 Nothing at All.txt'), { number: 8, title: 'Chapter 8: Nothing at All' });
  // ตอนนำ (ไม่มีเลข / เลข 0)
  assert.deepEqual(info('The Nightmare Spell\n\n[x]', '0 The Nightmare Spell En.txt'), { number: 0, title: 'The Nightmare Spell' });
  assert.deepEqual(info('He walked in.', 'ตอนพิเศษ.txt'), { number: null, title: 'ตอนพิเศษ' });
});

test('ชื่อไทยและหัวตอนของคำแปลเป็น "บทที่ N: ชื่อ" เสมอ · ตอนนำไม่มีเลข', async () => {
  assert.equal(translatedTitleOf('Chapter 7 - 7: Three', 'ตอนที่ 7 - 7: ทาสสามคน\nx'), 'บทที่ 7: ทาสสามคน');
  assert.equal(translatedTitleOf('บท 2: Slave Caravan', 'บท 2: คาราวานทาส\nx', 2), 'บทที่ 2: คาราวานทาส');
  assert.equal(translatedTitleOf('The Nightmare Spell', 'มนต์ฝันร้าย\nx', 0), 'มนต์ฝันร้าย');
  assert.equal(normalizeTranslatedHeading('บท 2: X\n\na', 'บท 2: คาราวานทาส\n\nย่อหน้า', 2), 'บทที่ 2: คาราวานทาส\n\nย่อหน้า');
  // บรรทัดแรกของคำแปลไม่ใช่หัวตอน (AI ตกชื่อบท) → ไม่แตะ
  assert.equal(normalizeTranslatedHeading('Chapter 3: X\n\na', 'เขาเดินเข้ามาแล้วพูดว่า “ไปกันเถอะ” ก่อนจะหันหลังกลับไปมองทางที่ผ่านมาอีกครั้งหนึ่งอย่างช้าๆ.', 3).startsWith('เขา'), true);
});

test('เลขตอนจากชื่อไฟล์/หัวตอน', async () => {
  assert.equal(chapterNumberOf('Chapter1 Nightmare Begins.txt'), 1);
  assert.equal(chapterNumberOf('0 The Nightmare Spell En.txt'), 0);
  assert.equal(chapterNumberOf('บท 3: The Strings of Fate'), 3);
  assert.equal(chapterNumberOf('The Strings of Fate'), null);
});

test('หลายไฟล์ที่มีเลขตอนครบ → เรียงตามเลข · มีไฟล์ไม่มีเลข → ตามลำดับที่ส่ง', async () => {
  const sorted = splitItems([
    { name: '2 Slave Caravan.txt', text: 'บท 2: Slave Caravan\n\nSunny dreamt.' },
    { name: 'Chapter1 Nightmare Begins.txt', text: 'Chapter 1: Nightmare Begins\n\nA man.' },
    { name: '0 The Nightmare Spell En.txt', text: 'The Nightmare Spell\n\n[Info]' },
  ]);
  // ชื่อแบบเดียวกันทั้งเรื่อง: "Chapter N: ชื่อ" · เลข 0 = ตอนนำ ไม่ใส่เลข
  assert.deepEqual(sorted.map((c) => c.title), ['The Nightmare Spell', 'Chapter 1: Nightmare Begins', 'Chapter 2: Slave Caravan']);
  assert.deepEqual(sorted.map((c) => c.number), [0, 1, 2]);
  assert.deepEqual(sorted.map((c) => c.words), [4, 6, 6]);
  assert.equal(new Set(sorted.map((c) => c.hash)).size, 3);

  const kept = splitItems([{ name: 'b.txt', text: 'B\nbody.' }, { name: '1.txt', text: 'Chapter 1\nA' }]);
  assert.deepEqual(kept.map((c) => c.title), ['B', 'Chapter 1']);
});

test('จับคู่ย่อหน้า: เท่ากัน = aligned, ไม่เท่า = ไม่เดา', async () => {
  const ok = alignParagraphs('A.\n\nB?\n', 'เอ\n\nบี?');
  assert.equal(ok.aligned, true);
  assert.deepEqual(ok.pairs, [{ source: 'A.', translation: 'เอ' }, { source: 'B?', translation: 'บี?' }]);
  const bad = alignParagraphs('A.\nB.\nC.', 'เอ\nบี');
  assert.equal(bad.aligned, false);
  assert.deepEqual(bad.pairs.map((p) => p.source), [null, null]);
  assert.deepEqual(splitParagraphs('x\n\n y').map((p) => p.index), [0, 2]);
});

test('แนวเรื่องเข้า prompt เฉพาะเมื่อมี (ไม่มี = prompt เหมือนเดิมทุกตัวอักษร)', async () => {
  assert.equal(buildGlossaryBlock([], 'note'), buildGlossaryBlock([], 'note', []));
  const withGenre = buildGlossaryBlock([], '', ['แฟนตาซี', 'ระบบ/เกม']);
  assert.match(withGenre, /SERIES GENRE: แฟนตาซี, ระบบ\/เกม\./);
});

test('เพิ่มตอน: ตัดลิงก์ markdown ออกจากต้นฉบับ', async () => {
  const [ch] = splitItems([{ name: '', text: 'Chapter 3 Test\n\nHe ran. [Next chapter](https://example.com/4)' }]);
  assert.equal(ch.text.includes('https://'), false);
  assert.equal(ch.text.includes('Next chapter'), true);
});
