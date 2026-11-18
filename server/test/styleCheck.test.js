const test = require('node:test');
const assert = require('node:assert');
const { findStyleHits } = require('../src/utils/styleCheck');

test('ทว่าไม่เกิน 2 ครั้ง ไม่เตือน', () => {
  assert.deepStrictEqual(findStyleHits('ทว่าเขาเดิน ทว่าเธอหยุด'), []);
});

test('ทว่าเกิน 2 ครั้ง เตือนพร้อมจำนวน', () => {
  const hits = findStyleHits('ทว่า ก ทว่า ข ทว่า ค');
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].word, 'ทว่า');
  assert.strictEqual(hits[0].count, 3);
});

test('คำที่ห้ามเลย (ผู้ซึ่ง, ได้รับการ) เตือนตั้งแต่ครั้งแรก', () => {
  const words = findStyleHits('ซันนี่ผู้ซึ่งไม่เคยพูด การได้รับการยืนยัน').map((h) => h.word);
  assert.deepStrictEqual(words.sort(), ['ผู้ซึ่ง', 'ได้รับการ'].sort());
});

test('ข้อความว่าง ไม่เตือน', () => {
  assert.deepStrictEqual(findStyleHits(''), []);
  assert.deepStrictEqual(findStyleHits(null), []);
});
