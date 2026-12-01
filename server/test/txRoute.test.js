// ตอบกลับหลัง COMMIT เท่านั้น (บัคที่ CI บน Postgres จริงจับได้ 1 ธ.ค. 2026: ตอบก่อน commit → คำขอถัดไปเห็นของเก่าแล้วเขียนทับ)
process.env.NMT_DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert/strict');
const client = require('../src/db/client');
const { txRoute } = require('../src/utils/txRoute');

const fakeRes = () => {
  const calls = [];
  const res = {
    statusCode: 200,
    status(code) {
      calls.push(['status', code]);
      return res;
    },
    json(body) {
      calls.push(['json', body]);
      return res;
    },
    set: () => res,
  };
  return { res, calls };
};

test('ตอบหลัง tx จบ (commit) ไม่ใช่ระหว่างที่ tx ยังเปิดอยู่ · รหัสสถานะไปด้วย', async () => {
  const original = client.tx;
  let committed = false;
  let seenBeforeCommit = null;
  client.tx = async (fn) => {
    const out = await fn();
    seenBeforeCommit = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    committed = true;
    return out;
  };
  const { res, calls } = fakeRes();
  try {
    await txRoute(async (req, r) => r.status(201).json({ ok: true, committed }))({}, res);
  } finally {
    client.tx = original;
  }
  assert.equal(seenBeforeCommit, 0, 'ยังไม่ได้ตอบระหว่าง tx');
  assert.deepEqual(calls, [['status', 201], ['json', { ok: true, committed: false }]]);
});

test('tx ล้ม = ไม่ตอบอะไรออกไป ส่ง error ต่อให้ตัวจัดการ error', async () => {
  const { res, calls } = fakeRes();
  await assert.rejects(
    txRoute(async (req, r) => {
      r.json({ saved: true });
      throw new Error('พังหลังเตรียมคำตอบ');
    })({}, res),
    /พังหลังเตรียมคำตอบ/
  );
  assert.deepEqual(calls, []);
});

test('ใช้กับฐานข้อมูลจริง: เขียนใน tx แล้วตอบ ข้อมูลอยู่ครบ', async () => {
  await client.run('CREATE TABLE tx_route_items (name TEXT)');
  const { res, calls } = fakeRes();
  await txRoute(async (req, r) => {
    await client.run('INSERT INTO tx_route_items (name) VALUES (?)', ['a']);
    return r.json({ n: (await client.get('SELECT COUNT(*) AS n FROM tx_route_items')).n });
  })({}, res);
  assert.deepEqual(calls, [['json', { n: 1 }]]);
});
