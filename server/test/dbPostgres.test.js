// ตัวกลางฐานข้อมูลบน Postgres จริง (CI ตั้ง DATABASE_URL) · ในเครื่องที่ไม่มี DATABASE_URL = ข้าม
const test = require('node:test');
if (!process.env.DATABASE_URL || process.env.NMT_DB === 'pglite') {
  test('Postgres จริง: ข้าม (ไม่มี DATABASE_URL)', { skip: true }, () => {});
} else {
  process.env.NMT_TEST_ISOLATE = '1';
  require('./dbContract')(require('../src/db/client'));
}
