const test = require('node:test');
const assert = require('node:assert');
const { findStyleHits } = require('../src/utils/styleCheck');

test('ทว่าไม่เกิน 2 ครั้ง ไม่เตือน', async () => {
  assert.deepStrictEqual(findStyleHits('ทว่าเขาเดิน ทว่าเธอหยุด'), []);
});

test('ทว่าเกิน 2 ครั้ง เตือนพร้อมจำนวน', async () => {
  const hits = findStyleHits('ทว่า ก ทว่า ข ทว่า ค');
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].word, 'ทว่า');
  assert.strictEqual(hits[0].count, 3);
});

test('คำที่ห้ามเลย (ผู้ซึ่ง, ได้รับการ) เตือนตั้งแต่ครั้งแรก', async () => {
  const words = findStyleHits('ซันนี่ผู้ซึ่งไม่เคยพูด การได้รับการยืนยัน').map((h) => h.word);
  assert.deepStrictEqual(words.sort(), ['ผู้ซึ่ง', 'ได้รับการ'].sort());
});

test('ข้อความว่าง ไม่เตือน', async () => {
  assert.deepStrictEqual(findStyleHits(''), []);
  assert.deepStrictEqual(findStyleHits(null), []);
});

test('พิมพ์ผิดที่เครื่องจับได้: สระลอย เว้นวรรคเกิน คำซ้ำ คำพูดปิดกลับด้าน · ข้อความปกติไม่เตือน', async () => {
  const { findTypoHits } = require('../src/utils/styleCheck');
  const hints = (t) => findTypoHits(t).map((h) => h.hint);
  assert.deepEqual(hints('จากนั้น็นึกขึ้นได้'), ['สระหรือวรรณยุกต์ลอย']);
  assert.deepEqual(hints('สถาบัน  คุณจะได้'), ['เว้นวรรคเกิน']);
  assert.deepEqual(hints('“ฟังนะ ถ้าถ้านายคิด”'), ['คำซ้ำติดกัน']);
  assert.deepEqual(hints('“เข้าใจกันไหม?!“'), ['เครื่องหมายคำพูดปิดกลับด้าน']);
  assert.deepEqual(hints('“น้ำ ก็ ได้” เขาว่า\n\nเช้าๆ ค่ำๆ พื้นที่ที่เขาอยู่ มันก็ดี วันก็ยาว น็อต'), []);
  assert.deepEqual(hints('“น้ำ ก็ ได้” เขาว่า\n\nเช้าๆ ค่ำๆ ญี่ปุ่น ผู้ใหญ่ เปี๊ยะ ทั้งนั้น กว่ำ'), []);
});
