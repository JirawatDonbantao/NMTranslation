process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const db = require('../src/db/database');

test('/api/health: ปกติ 200 · ฐานข้อมูลไม่ตอบ 503 · ไม่บอกข้อมูลอื่น', async () => {
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}/api/health`;
  try {
    const ok = await fetch(url, { headers: { Origin: 'https://elsewhere.example' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
    const real = db.prepare;
    db.prepare = () => {
      throw new Error('db down');
    };
    try {
      const bad = await fetch(url);
      assert.equal(bad.status, 503);
      assert.deepEqual(await bad.json(), { ok: false });
    } finally {
      db.prepare = real;
    }
  } finally {
    server.close();
  }
});
