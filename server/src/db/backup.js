// สำรอง / กู้ฐานข้อมูล Postgres บนเว็บ (4.9 ขั้น 0)
// - สำรอง: อ่านทุกตารางใน transaction เดียวแบบอ่านอย่างเดียว (REPEATABLE READ = ภาพเดียวกันทั้งไฟล์ ไม่มีครึ่งเก่าครึ่งใหม่)
//   ทุกช่องอ่านเป็นข้อความของ Postgres เอง (bytea = base64, เวลา = UTC ละเอียดถึงไมโครวินาที) → ไม่ขึ้นกับตัวเชื่อมต่อ (pg / PGlite)
//   ตารางที่สิทธิ์ไม่พอ (role อ่านอย่างเดียวไม่เห็น user_keys) = ข้าม แล้วจดชื่อไว้ใน skipped
// - กู้: เฉพาะฐานที่ว่าง (กันทับของจริง) · ตรวจลายนิ้วมือไฟล์ก่อน · ทั้งหมดใน tx เดียว · แล้วอ่านกลับเทียบทุกแถวทุกช่อง
// target / source = { query(sql, params) → { rows } } (pg Client หรือ PGlite)
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { migrate, LATEST } = require('./migrations');
const { TABLES } = require('./copyToPostgres'); // ลำดับแม่ก่อนลูก + คีย์เรียง

const FORMAT = 'nmt-backup';
const FORMAT_VERSION = 1;

const keyColumns = (table) => table.key.split(',').map((s) => s.trim());
const fingerprint = (rows) => crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');

// เรียงด้วยคีย์ใน JS (ไม่พึ่ง collation ของแต่ละฐาน) · คีย์ตัวเลขเทียบเป็นตัวเลข
function sortRows(rows, columns, table) {
  const idx = keyColumns(table).map((k) => columns.findIndex((c) => c.name === k));
  const cmp = (a, b) => {
    if (a === b) return 0;
    if (a === null) return -1;
    if (b === null) return 1;
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb) && String(na) === a && String(nb) === b) return na - nb;
    return a < b ? -1 : 1;
  };
  return rows.sort((x, y) => {
    for (const i of idx) {
      const c = cmp(x[i], y[i]);
      if (c) return c;
    }
    return 0;
  });
}

async function columnsOf(db, name) {
  const { rows } = await db.query(
    'SELECT column_name AS name, data_type AS type FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema() ORDER BY ordinal_position',
    [name]
  );
  return rows.map((r) => ({ name: r.name, type: r.type }));
}

const selectExpr = (c) => (c.type === 'bytea' ? `encode(${c.name}, 'base64')` : `${c.name}::text`);

async function readTables(db) {
  const tables = [];
  const skipped = [];
  for (const table of TABLES) {
    const columns = await columnsOf(db, table.name);
    let rows;
    try {
      // ตารางที่ไม่มีสิทธิ์อ่าน = ล้มที่คำสั่งนี้ → ใช้ SAVEPOINT ไม่ให้ tx ทั้งก้อนเสีย
      await db.query(`SAVEPOINT t_${table.name}`);
      const result = await db.query(`SELECT ${columns.map(selectExpr).join(', ')} FROM ${table.name}`);
      await db.query(`RELEASE SAVEPOINT t_${table.name}`);
      rows = result.rows.map((r) => Object.values(r).map((v) => (v === null || v === undefined ? null : String(v))));
    } catch (error) {
      if (error.code !== '42501') throw error;
      await db.query(`ROLLBACK TO SAVEPOINT t_${table.name}`);
      skipped.push(table.name);
      continue;
    }
    sortRows(rows, columns, table);
    tables.push({ name: table.name, columns, rows, sha256: fingerprint(rows) });
  }
  return { tables, skipped };
}

// อ่านทั้งฐาน (ไม่เขียนอะไร) → ก้อนข้อมูลสำรอง
async function createBackup(source) {
  await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await source.query("SET LOCAL TIME ZONE 'UTC'");
    const version = await source.query('SELECT MAX(version) AS v FROM schema_migrations');
    const { tables, skipped } = await readTables(source);
    return { format: FORMAT, formatVersion: FORMAT_VERSION, createdAt: new Date().toISOString(), schemaVersion: Number(version.rows[0].v), skipped, tables };
  } finally {
    await source.query('ROLLBACK').catch(() => {});
  }
}

const encodeBackup = (backup) => zlib.gzipSync(Buffer.from(JSON.stringify(backup)));
function decodeBackup(buffer) {
  const backup = JSON.parse(zlib.gunzipSync(buffer).toString('utf8'));
  if (backup.format !== FORMAT) throw new Error('ไม่ใช่ไฟล์สำรองของ NMT');
  if (backup.formatVersion !== FORMAT_VERSION) throw new Error(`ไฟล์สำรองแบบที่ ${backup.formatVersion} โค้ดนี้อ่านได้แค่แบบที่ ${FORMAT_VERSION}`);
  return backup;
}

const castOf = (c, n) => (c.type === 'bytea' ? `decode($${n}, 'base64')` : `$${n}::${c.type}`);

// กู้ลงฐานว่าง · คืน { tables: [{ name, rows }], skipped, verified, problems }
async function restoreBackup(backup, target, { log = () => {} } = {}) {
  if (backup.schemaVersion !== LATEST) throw new Error(`ไฟล์สำรองเป็นโครงตารางรุ่น ${backup.schemaVersion} แต่โค้ดนี้รุ่น ${LATEST} · ใช้โค้ดรุ่นเดียวกับตอนสำรอง (git checkout tag ที่ตรงกัน)`);
  const bad = backup.tables.filter((t) => fingerprint(t.rows) !== t.sha256).map((t) => t.name);
  if (bad.length) throw new Error(`ไฟล์สำรองไม่ตรงกับลายนิ้วมือ (ไฟล์เสียหรือถูกแก้): ${bad.join(', ')}`);

  const runner = {
    dialect: 'postgres',
    exec: (sql) => target.query(sql),
    query: async (sql) => (await target.query(sql)).rows,
    tx: async (fn) => {
      await target.query('BEGIN');
      try {
        const out = await fn();
        await target.query('COMMIT');
        return out;
      } catch (error) {
        await target.query('ROLLBACK');
        throw error;
      }
    },
  };
  await migrate(runner);
  const { rows: used } = await target.query(
    "SELECT (SELECT COUNT(*) FROM series) + (SELECT COUNT(*) FROM chapters) + (SELECT COUNT(*) FROM glossary_entries) + (SELECT COUNT(*) FROM users WHERE id <> 'local') AS n"
  );
  if (Number(used[0].n) > 0) throw new Error('ฐานข้อมูลปลายทางมีข้อมูลอยู่แล้ว กู้ทับไม่ได้ (กันข้อมูลจริงหาย) · กู้ลงฐานใหม่ที่ว่างเท่านั้น');

  await runner.tx(async () => {
    await target.query("SET LOCAL TIME ZONE 'UTC'");
    // ผู้ใช้ 'local' ถูกสร้างตอนขึ้นรุ่น 2 → ลบออกก่อน แล้วใส่ตามไฟล์สำรอง (ถ้ามี)
    await target.query("DELETE FROM users WHERE id = 'local'");
    for (const table of TABLES) {
      const saved = backup.tables.find((t) => t.name === table.name);
      if (!saved) continue;
      const present = new Set((await columnsOf(target, table.name)).map((c) => c.name));
      const missing = saved.columns.filter((c) => !present.has(c.name)).map((c) => c.name);
      if (missing.length) throw new Error(`${table.name}: ฐานปลายทางไม่มีช่อง ${missing.join(', ')}`);
      const names = saved.columns.map((c) => c.name).join(', ');
      const values = saved.columns.map((c, i) => castOf(c, i + 1)).join(', ');
      const sql = `INSERT INTO ${table.name} (${names}) VALUES (${values})`;
      for (const row of saved.rows) await target.query(sql, row);
      if (table.serial) await target.query(`SELECT setval(pg_get_serial_sequence('${table.name}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${table.name}), 1))`);
      log(`${table.name}: ${saved.rows.length} แถว`);
    }
  });

  // อ่านกลับแล้วเทียบ: จำนวนแถว + ลายนิ้วมือทุกตาราง
  const problems = [];
  await target.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  let after;
  try {
    await target.query("SET LOCAL TIME ZONE 'UTC'");
    after = await readTables(target);
  } finally {
    await target.query('ROLLBACK').catch(() => {});
  }
  for (const saved of backup.tables) {
    const got = after.tables.find((t) => t.name === saved.name);
    if (!got) problems.push(`${saved.name}: อ่านกลับไม่ได้`);
    else if (got.rows.length !== saved.rows.length) problems.push(`${saved.name}: จำนวนแถวไม่เท่ากัน ${saved.rows.length} → ${got.rows.length}`);
    else if (got.sha256 !== saved.sha256) {
      const at = saved.rows.findIndex((r, i) => JSON.stringify(r) !== JSON.stringify(got.rows[i]));
      const col = saved.columns.find((_, j) => saved.rows[at][j] !== got.rows[at][j])?.name;
      problems.push(`${saved.name}: เนื้อหาไม่ตรงที่แถว ${at + 1} ช่อง ${col}`);
    }
  }
  for (const name of backup.skipped ?? []) {
    const n = Number((await target.query(`SELECT COUNT(*) AS n FROM ${name}`)).rows[0].n);
    if (n !== 0) problems.push(`${name}: ไม่ได้สำรอง แต่ปลายทางมี ${n} แถว`);
  }
  return {
    tables: backup.tables.map((t) => ({ name: t.name, rows: t.rows.length })),
    skipped: backup.skipped ?? [],
    verified: problems.length === 0,
    problems,
  };
}

// เก็บแค่ keep ไฟล์ล่าสุด (ชื่อ nmt-YYYYMMDD-HHMM.json.gz เรียงตามชื่อ = เรียงตามเวลา) · ไฟล์อื่นในโฟลเดอร์ไม่แตะ · คืนชื่อไฟล์ที่ลบ
const BACKUP_NAME = /^nmt-\d{8}-\d{4}\.json\.gz$/;
function pruneBackups(dir, keep = 4) {
  const fs = require('node:fs');
  const path = require('node:path');
  const files = fs.readdirSync(dir).filter((n) => BACKUP_NAME.test(n)).sort();
  const removed = files.slice(0, Math.max(0, files.length - keep));
  for (const name of removed) fs.unlinkSync(path.join(dir, name));
  return removed;
}

module.exports = { createBackup, restoreBackup, encodeBackup, decodeBackup, pruneBackups, FORMAT_VERSION };
