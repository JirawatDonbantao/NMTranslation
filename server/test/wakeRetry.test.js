// server บนเว็บกำลังตื่น: ตัวกลางตอบ 502 (ไม่มีหัว CORS เบราว์เซอร์จึงเห็นเป็น "เชื่อมต่อไม่ได้") → หน้าเว็บรอแล้วลองใหม่เอง
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../client/src/lib/wakeRetry.js')).href);
const reply = (status, type) => new Response('x', { status, headers: { 'Content-Type': type } });
const JSON_TYPE = 'application/json; charset=utf-8';

// เวลาปลอม: sleep เดินนาฬิกาเอง
function clock() {
  let time = 0;
  return { now: () => time, sleep: async (ms) => void (time += ms) };
}

test('แยกออก: ตัวกลางตอบแทน = กำลังตื่น · server เราตอบ error เอง = ไม่ใช่', async () => {
  const { looksAsleep } = await load();
  assert.equal(looksAsleep(undefined), true); // fetch ล้ม
  assert.equal(looksAsleep(reply(502, 'text/html; charset=utf-8')), true);
  assert.equal(looksAsleep(reply(503, 'text/html')), true);
  assert.equal(looksAsleep(reply(503, JSON_TYPE)), false);
  assert.equal(looksAsleep(reply(500, 'text/html')), false);
  assert.equal(looksAsleep(reply(200, JSON_TYPE)), false);
});

test('รอจนตื่น: หลายคำขอรอด้วยกัน ถามรอบเดียว · แจ้งเริ่ม/จบ', async () => {
  const { createWaker } = await load();
  const seen = [];
  let probes = 0;
  const waker = createWaker({ ...clock(), probe: async () => ++probes === 4, onChange: (on) => seen.push(on) });
  assert.deepEqual(await Promise.all([waker.wait(), waker.wait(), waker.wait()]), [true, true, true]);
  assert.equal(probes, 4);
  assert.deepEqual(seen, [true, false]);
});

test('ไม่ตื่นภายในเวลา: เลิกรอ แล้วครั้งหน้ารอใหม่ได้ · ถามแล้วล้มไม่หลุดออกมา', async () => {
  const { createWaker } = await load();
  let probes = 0;
  const waker = createWaker({
    ...clock(),
    limit: 30_000,
    every: 3000,
    probe: async () => {
      probes++;
      throw new Error('offline');
    },
  });
  assert.equal(await waker.wait(), false);
  assert.equal(probes, 10);
  assert.equal(await waker.wait(), false);
  assert.equal(probes, 20);
});
