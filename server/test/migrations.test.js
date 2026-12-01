// เลขรุ่นโครงตาราง (เฟส 4.3b): รันครั้งเดียวต่อรุ่น · ตารางสองฐานต้องมีคอลัมน์เหมือนกัน · Postgres ปิดการอ่านตรงจากหน้าเว็บ (RLS)
process.env.NMT_DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const sqlite = require('../src/db/database');
const { MIGRATIONS, TABLES, migrate, splitSql, RESET_TRANSLATING, LATEST } = require('../src/db/migrations');
const ALL = MIGRATIONS.map((m) => m.version);

const pgRunner = (pg) => ({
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
});
const sqliteRunner = {
  dialect: 'sqlite',
  exec: async (sql) => sqlite.exec(sql),
  query: async (sql) => sqlite.prepare(sql).all(),
  tx: async (fn) => fn(),
};

let pg;
test.before(async () => {
  pg = new PGlite();
});
test.after(() => pg.close());

test('รุ่นเรียงเลขไม่ซ้ำ ไม่ข้าม · มีครบทั้งสองฐาน', () => {
  assert.deepEqual(MIGRATIONS.map((m) => m.version), Array.from({ length: MIGRATIONS.length }, (_, i) => i + 1));
  assert.equal(LATEST, MIGRATIONS.length);
  for (const m of MIGRATIONS.slice(1)) assert.ok(m.sqlite && m.postgres, `รุ่น ${m.version} ต้องมีทั้ง sqlite และ postgres`);
  assert.deepEqual(splitSql("CREATE TABLE a (x TEXT DEFAULT ';');\n-- โน้ต\nSELECT 1;"), ["CREATE TABLE a (x TEXT DEFAULT ';')", 'SELECT 1']);
});

test('รันครั้งแรกสร้างครบ · รันซ้ำไม่ทำอะไร · SQLite เดิมแค่จดรุ่น ข้อมูลไม่หาย', async () => {
  assert.deepEqual(await migrate(pgRunner(pg)), ALL);
  assert.deepEqual(await migrate(pgRunner(pg)), []);
  // ข้อมูลรุ่นเดิมที่มีลูกอ้างถึงเรื่อง (ตอน ศัพท์ แจ้ง รูป) ต้องอยู่ครบหลังสร้างตาราง series ใหม่ในรุ่น 2
  const sid = sqlite.prepare("INSERT INTO series (name, cover) VALUES ('เดิม', x'0102')").run().lastInsertRowid;
  const cid = sqlite.prepare("INSERT INTO chapters (series_id, position, source_text, source_hash, created_at) VALUES (?, 1, 'a', 'm1', 1)").run(sid).lastInsertRowid;
  const gid = sqlite.prepare("INSERT INTO glossary_entries (series_id, source, target) VALUES (?, 'A', 'เอ')").run(sid).lastInsertRowid;
  sqlite.prepare("INSERT INTO chapter_flags (chapter_id, paragraph_index, reason, created_at) VALUES (?, 0, 'other', 1)").run(cid);
  sqlite.prepare("INSERT INTO character_images (entry_id, data, type, updated_at) VALUES (?, x'00', 'image/png', 1)").run(gid);
  sqlite.prepare("INSERT INTO glossary_rejections (series_id, source_lower) VALUES (?, 'b')").run(sid);
  sqlite.prepare("INSERT INTO translation_cache (source_text, profile, context_hash, translated_text) VALUES ('t', 'novel', 'h', 'แปล')").run();
  sqlite.prepare("INSERT INTO model_state (model, exhausted_until) VALUES ('m', 5)").run();
  assert.deepEqual(await migrate(sqliteRunner), ALL);
  assert.deepEqual(await migrate(sqliteRunner), []);
  assert.deepEqual(sqlite.prepare('SELECT id, name, hex(cover) AS cover, owner_id FROM series').all(), [{ id: Number(sid), name: 'เดิม', cover: '0102', owner_id: 'local' }]);
  const count = (table) => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  assert.deepEqual(['chapters', 'glossary_entries', 'chapter_flags', 'character_images', 'glossary_rejections', 'translation_cache', 'model_state'].map(count), [1, 1, 1, 1, 1, 1, 1]);
  assert.equal(sqlite.pragma('foreign_keys', { simple: true }), 1, 'เปิด foreign key กลับแล้ว');
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  // ลบเรื่อง → ลูกถูกลบตาม (ความสัมพันธ์ยังชี้ตาราง series ใหม่)
  sqlite.prepare("INSERT INTO series (owner_id, name) VALUES ('other', 'เดิม')").run();
  assert.throws(() => sqlite.prepare("INSERT INTO series (owner_id, name) VALUES ('local', 'เดิม')").run(), /UNIQUE/);
  sqlite.prepare('DELETE FROM series WHERE id = ?').run(sid);
  assert.deepEqual(['chapters', 'glossary_entries', 'chapter_flags', 'character_images', 'glossary_rejections'].map(count), [0, 0, 0, 0, 0]);
  sqlite.prepare("DELETE FROM series WHERE owner_id = 'other'").run();
  assert.equal(sqlite.prepare("SELECT role FROM users WHERE id = 'local'").get().role, 'admin');
  assert.deepEqual(sqlite.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all(), MIGRATIONS.map(({ version, name }) => ({ version, name })));
});

test('ทุกตารางมีคอลัมน์ตรงกันทั้ง SQLite และ Postgres (กันลืมเพิ่มฝั่งใดฝั่งหนึ่ง)', async () => {
  for (const table of TABLES) {
    const lite = sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).sort();
    const post = (await pg.query(`SELECT column_name FROM information_schema.columns WHERE table_name = '${table}'`)).rows.map((r) => r.column_name).sort();
    assert.ok(lite.length > 1, table);
    assert.deepEqual(post, lite, table);
  }
});

test('Postgres: เปิด RLS ทุกตาราง (Supabase อ่านตรงจากหน้าเว็บไม่ได้) · เวลาเป็น BIGINT', async () => {
  const rls = (await pg.query("SELECT relname, relrowsecurity FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace")).rows;
  for (const table of TABLES) assert.equal(rls.find((r) => r.relname === table)?.relrowsecurity, true, table);
  const types = (await pg.query("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND column_name <> 'applied_at' AND column_name LIKE '%\\_at' OR column_name = 'exhausted_until'")).rows;
  // created_at ของตารางรุ่นแรก (SQLite เป็นข้อความวันที่ ไม่ได้อ่านในโค้ด) = timestamptz · ที่เหลือเป็นเวลาแบบ ms = bigint
  const textDates = ['series', 'translation_cache', 'glossary_entries', 'glossary_rejections'];
  assert.ok(types.length > 10);
  for (const c of types) {
    const want = textDates.includes(c.table_name) && c.column_name === 'created_at' ? 'timestamp with time zone' : 'bigint';
    assert.equal(c.data_type, want, `${c.table_name}.${c.column_name}`);
  }
  // ต้นฉบับยาวมากเก็บในแคชได้ (ดัชนีใช้ md5)
  await pg.query("INSERT INTO translation_cache (owner_id, source_text, profile, context_hash, translated_text) VALUES ('local', repeat('x', 400000), 'novel', 'h', 'แปล')");
  await pg.query("INSERT INTO translation_cache (owner_id, source_text, profile, context_hash, translated_text) VALUES ('local', repeat('x', 400000), 'novel', 'h', 'ซ้ำ') ON CONFLICT DO NOTHING");
  assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM translation_cache')).rows[0].n, 1);
});

test('เปิด server: ตอนที่ค้าง "กำลังแปล" กลับสถานะเดิมทั้งสองฐาน', async () => {
  for (const [run, insert] of [
    [(sql) => pg.query(sql), (sql) => pg.query(sql)],
    [(sql) => sqlite.exec(sql), (sql) => sqlite.exec(sql)],
  ]) {
    await insert("INSERT INTO series (owner_id, name) VALUES ('local', 'ค้าง')");
    await insert(`INSERT INTO chapters (series_id, position, source_text, source_hash, status, created_at, queued_at, ai_translation) VALUES
      ((SELECT id FROM series WHERE name = 'ค้าง'), 1, 'a', 'h1', 'translating', 1, 5, NULL),
      ((SELECT id FROM series WHERE name = 'ค้าง'), 2, 'b', 'h2', 'translating', 1, NULL, NULL),
      ((SELECT id FROM series WHERE name = 'ค้าง'), 3, 'c', 'h3', 'translating', 1, NULL, 'แปลแล้ว')`);
    await run(RESET_TRANSLATING);
  }
  const want = [{ status: 'queued' }, { status: 'draft' }, { status: 'done' }];
  assert.deepEqual((await pg.query("SELECT status FROM chapters WHERE source_hash LIKE 'h%' ORDER BY position")).rows, want);
  assert.deepEqual(sqlite.prepare("SELECT status FROM chapters WHERE source_hash LIKE 'h%' ORDER BY position").all(), want);
});
