// ตัวกลางฐานข้อมูลบน Postgres จำลอง (PGlite ในหน่วยความจำ ไม่ต้องลง Postgres) · Postgres จริงทดสอบใน CI
process.env.NMT_DB = 'pglite';
const test = require('node:test');
const db = require('../src/db/client');
test.after(() => db.close());
require('./dbContract')(db);
