// Unit test แบบ offline (ไม่เรียก Gemini) รันด้วย: npm run test:unit
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeQuotes, findLeftovers, postprocessTranslation } = require('../src/utils/postprocess');

test('แปลง " เป็นคู่ “ ”', () => {
  assert.equal(normalizeQuotes('"หยุดก่อน" เขาพูด "มีธุระอะไร"'), '“หยุดก่อน” เขาพูด “มีธุระอะไร”');
});

test('นับคู่ใหม่ทุกบรรทัด (บทพูดหลายย่อหน้าที่ย่อหน้าแรกไม่ปิด)', () => {
  const input = '"ย่อหน้าแรกยังไม่จบ\n"ย่อหน้าสองจบแล้ว"';
  assert.equal(normalizeQuotes(input), '“ย่อหน้าแรกยังไม่จบ\n“ย่อหน้าสองจบแล้ว”');
});

test('ไม่แตะเครื่องหมายโค้งที่มีอยู่แล้ว และข้อความที่ไม่มีเครื่องหมาย', () => {
  assert.equal(normalizeQuotes('“ถูกแล้ว”'), '“ถูกแล้ว”');
  assert.equal(normalizeQuotes('ไม่มีบทพูด\n\nย่อหน้าสอง'), 'ไม่มีบทพูด\n\nย่อหน้าสอง');
});

test('เจอคำอังกฤษที่หลุด พร้อมเลขบรรทัดและจำนวนครั้ง', () => {
  const result = findLeftovers('บรรทัดแรก\nเขาใช้ Hollow Sight แล้ว\n(End) และ Sight อีกครั้ง');
  assert.deepEqual(result, [
    { type: 'อังกฤษ', text: 'Hollow', line: 2, count: 1 },
    { type: 'อังกฤษ', text: 'Sight', line: 2, count: 2 },
    { type: 'อังกฤษ', text: 'End', line: 3, count: 1 },
  ]);
});

test('เจออักษรญี่ปุ่นและเกาหลีที่หลุด', () => {
  const result = findLeftovers('แสงสว่างス\n안녕 นะ');
  assert.deepEqual(result.map((r) => [r.type, r.text]), [
    ['ญี่ปุ่น/จีน', 'ス'],
    ['เกาหลี', '안녕'],
  ]);
});

test('ไม่เตือนตัวเลข ตัวอักษรเดี่ยว หรือข้อความไทยล้วน', () => {
  assert.deepEqual(findLeftovers('เวลาที่เหลือ: 71:59:58 ระดับ A'), []);
});

test('postprocessTranslation ทำทั้งสองอย่าง', () => {
  const { text, leftovers } = postprocessTranslation('"สวัสดี" (End)');
  assert.equal(text, '“สวัสดี” (End)');
  assert.equal(leftovers.length, 1);
});

test('แปลง \' เป็น ‘ ’ เฉพาะบรรทัดที่มีจำนวนคู่', () => {
  const { normalizeSingleQuotes } = require('../src/utils/postprocess');
  assert.equal(normalizeSingleQuotes("'อะไรนะ?'"), '‘อะไรนะ?’');
  assert.equal(normalizeSingleQuotes("he don't"), "he don't");
});

test('ลบ : ท้ายบรรทัดบรรยายที่ตามด้วยบทพูด แต่ไม่แตะข้อความระบบ', () => {
  const { removeColonBeforeDialogue } = require('../src/utils/postprocess');
  assert.equal(removeColonBeforeDialogue('เขาพูดต่อ:\n\n“ฟังนะ”'), 'เขาพูดต่อ\n\n“ฟังนะ”');
  assert.equal(removeColonBeforeDialogue('รายการ:\n- หนึ่ง'), 'รายการ:\n- หนึ่ง');
  assert.equal(removeColonBeforeDialogue('[เป้าหมาย:\n“x”'), '[เป้าหมาย:\n“x”');
});
