// กดหยุดแล้วรอ server เก็บของค้าง (client/src/lib/settle.js) · บัคจริง 25 พ.ย.: หน้าเรื่องค้าง “กำลังแปล”
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const lib = import(pathToFileURL(path.join(__dirname, '../../client/src/lib/settle.js')).href);

test('รอจนเลิกกำลังแปล · ถามไม่ได้ชั่วคราวลองใหม่ · ไม่รอตลอดไป · ออกจากหน้าแล้วเลิก', async () => {
  const { waitSettled } = await lib;
  const steps = ['translating', new Error('net'), 'translating', 'draft'];
  let asked = 0;
  const next = async () => {
    const s = steps[asked++];
    if (s instanceof Error) throw s;
    return s;
  };
  assert.deepEqual([await waitSettled(next, { delayMs: 1 }), asked], [true, 4]);
  let n = 0;
  assert.equal(await waitSettled(async () => (n++, 'translating'), { tries: 5, delayMs: 1 }), false);
  assert.equal(n, 5);
  assert.equal(await waitSettled(async () => assert.fail('ต้องไม่ถาม'), { isCancelled: () => true }), false);
});
