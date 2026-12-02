// กันเว็บอื่นเรียก server ในเครื่อง (25 พ.ย. 2026)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../index');

let server;
test.before(() => {
  server = app.listen(0);
});
test.after(() => server.close());
const call = (headers, method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, path: '/api/series', method, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve([res.statusCode, res.headers['access-control-allow-origin']]));
    });
    req.on('error', reject);
    req.end();
  });

test('เว็บอื่น / origin null / โดเมนแปลกที่ชี้มาเครื่องนี้ = 403 · เครื่องนี้ วงแลน และสคริปต์ = ผ่าน', async () => {
  assert.equal((await call({ Origin: 'https://evil.example' }))[0], 403);
  assert.equal((await call({ Origin: 'https://evil.example', 'Access-Control-Request-Method': 'DELETE' }, 'OPTIONS'))[0], 403);
  assert.equal((await call({ Origin: 'null' }))[0], 403);
  assert.equal((await call({ Origin: 'http://localhost.evil.example' }))[0], 403);
  assert.equal((await call({ Host: 'evil.example:5000' }))[0], 403);
  assert.equal((await call({ 'Sec-Fetch-Site': 'cross-site' }))[0], 403);
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://192.168.1.20:5173', 'http://my-pc:5173']) {
    assert.deepEqual(await call({ Origin: origin }), [200, origin]);
  }
  assert.equal((await call({}))[0], 200);
  assert.equal((await call({ 'Sec-Fetch-Site': 'same-origin' }))[0], 200);
});

test('CORS_ORIGIN = ที่อยู่หน้าเว็บตอน deploy', async () => {
  process.env.CORS_ORIGIN = 'https://nmt.example/';
  try {
    // ผ่านตัวกันเว็บอื่นแล้ว (ไม่ใช่ 403) · มี CORS_ORIGIN = อยู่บนเว็บ ยังไม่ตั้งล็อกอินจึงได้ 503 (test ใน auth.test.js)
    assert.equal((await call({ Origin: 'https://nmt.example', Host: 'api.example' }))[0], 503);
    assert.equal((await call({ Origin: 'https://evil.example', Host: 'api.example' }))[0], 403);
  } finally {
    delete process.env.CORS_ORIGIN;
  }
});

test('ตัวดึงลิงก์: IPv4 แฝงใน IPv6 และ redirect เข้าวงแลนถูกกันก่อนยิง', async () => {
  const { checkUrl, fetchPage } = require('../src/services/linkImport');
  if (checkUrl) await assert.rejects(checkUrl('http://[::ffff:127.0.0.1]/'), /ไม่อนุญาต/);
  else await assert.rejects(fetchPage('http://[::ffff:127.0.0.1]/'), /ไม่อนุญาต/);
});
