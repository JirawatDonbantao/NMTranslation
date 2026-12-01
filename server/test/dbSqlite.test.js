// ตัวกลางฐานข้อมูลบน SQLite (ในเครื่อง)
process.env.NMT_DB_PATH = ':memory:';
delete process.env.DATABASE_URL;
delete process.env.NMT_DB;
require('./dbContract')(require('../src/db/client'));
