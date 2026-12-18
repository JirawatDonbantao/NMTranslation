// สำรอง/กู้ฐานข้อมูลบนเว็บ (4.9 ขั้น 0): อ่านทุกตารางใน snapshot เดียว → ไฟล์ → กู้ลงฐานว่าง → อ่านกลับเทียบทุกแถวทุกช่อง
// ต้นทางและปลายทางเป็น PGlite (Postgres จำลอง) · ไม่แตะฐานข้อมูลจริง
const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { migrate, splitSql } = require('../src/db/migrations');
const { createBackup, restoreBackup, encodeBackup, decodeBackup } = require('../src/db/backup');

const wrap = (pg) => ({ query: (sql, params) => pg.query(sql, params) });

async function freshDb() {
  const pg = new PGlite();
  const runner = {
    dialect: 'postgres',
    exec: (sql) => pg.query(sql),
    query: async (sql) => (await pg.query(sql)).rows,
    tx: async (fn) => {
      await pg.query('BEGIN');
      try {
        const out = await fn();
        await pg.query('COMMIT');
        return out;
      } catch (error) {
        await pg.query('ROLLBACK');
        throw error;
      }
    },
  };
  await migrate(runner);
  return pg;
}

async function seed(pg) {
  const statements = `
INSERT INTO users (id, email, name, role, status, created_at) VALUES ('u-admin', 'a@example.com', 'แอดมิน', 'admin', 'active', 1765400000000);
INSERT INTO users (id, email, name, role, status, created_at) VALUES ('u-two', 'b@example.com', '', 'member', 'active', 1765400000001);
INSERT INTO series (name, owner_id, created_at, cover) VALUES ('เรื่องทดสอบ "อัญประกาศ"', 'u-admin', '2026-12-11 10:46:12.123456+00', decode('89504e470d0a1a0a00ff', 'hex'));
INSERT INTO series (name, owner_id) VALUES ('เรื่องของบัญชีรอง', 'u-two');
INSERT INTO chapters (series_id, position, title, source_text, source_hash, status, created_at) VALUES (1, 1, 'บทที่ 1', E'บรรทัดแรก\\nบรรทัดสอง', 'h1', 'draft', 1765400000000);
INSERT INTO glossary_entries (series_id, source, target) VALUES (1, 'Saint', 'นักบุญ');
INSERT INTO user_keys (user_id, provider, encrypted, last4, updated_at) VALUES ('u-two', 'gemini', 'v1:xx', 'abcd', 1);`;
  for (const s of splitSql(statements)) await pg.query(s);
}

test('สำรองแล้วกู้ลงฐานว่าง ได้ข้อมูลตรงทุกแถวทุกช่อง (รวมรูป เวลาละเอียดถึงไมโครวินาที ภาษาไทย)', async () => {
  const source = await freshDb();
  await seed(source);
  const backup = decodeBackup(encodeBackup(await createBackup(wrap(source))));
  const counts = Object.fromEntries(backup.tables.map((t) => [t.name, t.rows.length]));
  assert.equal(counts.series, 2);
  assert.equal(counts.chapters, 1);
  assert.equal(counts.user_keys, 1);

  const target = await freshDb();
  const result = await restoreBackup(backup, wrap(target));
  assert.deepEqual(result.problems, []);
  assert.equal(result.verified, true);

  const { rows } = await target.query("SELECT encode(cover, 'hex') AS cover, created_at::text AS at FROM series WHERE id = 1");
  assert.equal(rows[0].cover, '89504e470d0a1a0a00ff');
  assert.match(rows[0].at, /10:46:12\.123456/);
  // เลขถัดไปต้องต่อจากของเดิม ไม่ชน id ที่กู้มา
  const next = await target.query("INSERT INTO series (name, owner_id) VALUES ('ใหม่', 'u-admin') RETURNING id");
  assert.equal(next.rows[0].id, 3);
  await source.close();
  await target.close();
});

test('ตารางที่อ่านไม่ได้ (role อ่านอย่างเดียวไม่เห็น user_keys) = บอกว่าข้าม ไม่ล้มทั้งไฟล์', async () => {
  const source = await freshDb();
  await seed(source);
  const denied = {
    query: (sql, params) => {
      if (/FROM user_keys/.test(sql)) {
        const error = new Error('permission denied for table user_keys');
        error.code = '42501';
        return Promise.reject(error);
      }
      return source.query(sql, params);
    },
  };
  const backup = await createBackup(denied);
  assert.deepEqual(backup.skipped, ['user_keys']);
  const target = await freshDb();
  const result = await restoreBackup(backup, wrap(target));
  assert.equal(result.verified, true);
  assert.equal((await target.query('SELECT COUNT(*)::int AS n FROM user_keys')).rows[0].n, 0);
  await source.close();
  await target.close();
});

test('กู้ลงฐานที่มีข้อมูลอยู่แล้วไม่ได้ (กันทับของจริง) และไม่เปลี่ยนอะไร', async () => {
  const source = await freshDb();
  await seed(source);
  const backup = await createBackup(wrap(source));
  await assert.rejects(restoreBackup(backup, wrap(source)), /มีข้อมูลอยู่แล้ว/);
  assert.equal((await source.query('SELECT COUNT(*)::int AS n FROM series')).rows[0].n, 2);
  await source.close();
});

test('ไฟล์สำรองถูกแก้/เสีย = จับได้ก่อนกู้', async () => {
  const source = await freshDb();
  await seed(source);
  const backup = await createBackup(wrap(source));
  backup.tables.find((t) => t.name === 'chapters').rows[0][0] = '999';
  const target = await freshDb();
  await assert.rejects(restoreBackup(backup, wrap(target)), /ไฟล์สำรองไม่ตรงกับลายนิ้วมือ.*chapters/);
  assert.equal((await target.query('SELECT COUNT(*)::int AS n FROM chapters')).rows[0].n, 0);
  await source.close();
  await target.close();
});

test('ไฟล์สำรองรุ่นโครงตารางไม่ตรงกับโค้ด = ไม่กู้ (ต้องใช้โค้ดรุ่นเดียวกับตอนสำรอง)', async () => {
  const source = await freshDb();
  const backup = await createBackup(wrap(source));
  backup.schemaVersion = 999;
  const target = await freshDb();
  await assert.rejects(restoreBackup(backup, wrap(target)), /รุ่น 999/);
  await source.close();
  await target.close();
});

test('เก็บไฟล์สำรองแค่ 4 ไฟล์ล่าสุด ลบไฟล์เก่าเอง และไม่แตะไฟล์อื่นในโฟลเดอร์', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { pruneBackups } = require('../src/db/backup');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmt-prune-'));
  const names = ['nmt-20261201-0100.json.gz', 'nmt-20261208-0100.json.gz', 'nmt-20261215-0100.json.gz', 'nmt-20261218-0614.json.gz', 'nmt-20261222-0100.json.gz', 'nmt-20261229-0100.json.gz'];
  for (const n of names) fs.writeFileSync(path.join(dir, n), 'x');
  fs.writeFileSync(path.join(dir, 'โน้ต.txt'), 'ห้ามลบ');
  const removed = pruneBackups(dir, 4);
  assert.deepEqual(removed, ['nmt-20261201-0100.json.gz', 'nmt-20261208-0100.json.gz']);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...names.slice(2), 'โน้ต.txt'].sort());
  fs.rmSync(dir, { recursive: true, force: true });
});
