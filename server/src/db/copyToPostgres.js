// ตัวย้ายข้อมูล SQLite → Postgres (เฟส 4.3e)
// - ไม่แตะไฟล์ SQLite เดิม (เปิดแบบอ่านอย่างเดียว) → ย้อนกลับได้เสมอ: ใช้ไฟล์เดิมต่อ
// - เขียนทั้งหมดใน transaction เดียว ล้มกลางทาง = ปลายทางไม่มีอะไรเปลี่ยน
// - ปลายทางต้องว่าง (กันย้ายซ้ำแล้วข้อมูลซ้อน)
// - ข้อมูลของ 'local' (ในเครื่อง) กลายเป็นของ owner ที่ระบุ (บัญชีของเจ้าของข้อมูลบนเว็บ)
// - ย้ายเสร็จแล้วอ่านกลับมาเทียบทุกแถวทุกตาราง (นับแถว + เนื้อหาทุกช่อง)
// source = better-sqlite3 · target = { query(sql, params) → { rows } } (pg Client / PGlite)
const crypto = require('node:crypto');
const { migrate, LATEST, splitSql } = require('./migrations');

// ลำดับตามความสัมพันธ์ (แม่ก่อนลูก) · key = เรียงตอนเทียบ · serial = ต้องตั้งเลขถัดไปหลังใส่ id เอง
const TABLES = [
  { name: 'users', key: 'id' },
  { name: 'series', key: 'id', serial: true },
  { name: 'glossary_entries', key: 'id', serial: true },
  { name: 'glossary_rejections', key: 'series_id, source_lower' },
  { name: 'character_images', key: 'entry_id' },
  { name: 'chapters', key: 'id', serial: true },
  { name: 'chapter_flags', key: 'id', serial: true },
  { name: 'translation_cache', key: 'id', serial: true },
  { name: 'api_usage', key: 'id', serial: true },
  { name: 'model_state', key: 'owner_id, model' },
  { name: 'invites', key: 'id', serial: true },
  { name: 'user_keys', key: 'user_id, provider' },
  { name: 'feedback', key: 'id', serial: true },
];
// ช่องที่เก็บ id ผู้ใช้ ('local' → owner)
const OWNER_COLUMNS = new Set(['owner_id', 'user_id', 'created_by', 'used_by']);
// ช่องวันที่แบบข้อความของ SQLite ("2026-11-13 14:22:53" เวลา UTC) → timestamptz
const TEXT_DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

const LOCAL = 'local';

async function targetColumns(target, table) {
  const { rows } = await target.query('SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema()', [table]);
  return new Map(rows.map((r) => [r.column_name, r.data_type]));
}

const toBuffer = (v) => (Buffer.isBuffer(v) ? v : v instanceof Uint8Array ? Buffer.from(v) : v);

// ค่าหนึ่งช่องจาก SQLite → ค่าที่ใส่ Postgres
function convertValue(column, type, value, owner) {
  if (value === null || value === undefined) return null;
  if (OWNER_COLUMNS.has(column) && value === LOCAL) return owner;
  if (type === 'timestamp with time zone' && typeof value === 'string' && TEXT_DATE.test(value)) return `${value.replace(' ', 'T')}Z`;
  if (type === 'bytea') return toBuffer(value);
  return value;
}

// ค่าเพื่อเทียบสองฝั่ง (ชนิดต่างกันแต่ข้อมูลเดียวกัน = เท่ากัน)
function comparable(column, type, value, owner, side) {
  if (value === null || value === undefined) return null;
  if (side === 'source' && OWNER_COLUMNS.has(column) && value === LOCAL) return owner;
  if (type === 'timestamp with time zone') {
    const ms = side === 'source' ? Date.parse(`${String(value).replace(' ', 'T')}Z`) : new Date(value).getTime();
    return Number.isFinite(ms) ? Math.round(ms / 1000) : String(value);
  }
  if (type === 'bytea') return Buffer.from(toBuffer(value)).toString('hex');
  if (type === 'bigint' || type === 'integer' || type === 'double precision') return Number(value);
  return value;
}

function hashRows(rows) {
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

// rows ของทั้งสองฝั่งในรูปที่เทียบได้
async function readBoth(source, target, table, columns, owner) {
  const names = [...columns.keys()];
  const order = table.key;
  const src = source.prepare(`SELECT ${names.join(', ')} FROM ${table.name} ORDER BY ${order}`).all();
  // คีย์ที่มี 'local' (model_state) เรียงต่างกันหลังเปลี่ยนเจ้าของ → เรียงใหม่ฝั่งต้นทางหลังแปลง
  const norm = (row, side) => names.map((c) => comparable(c, columns.get(c), row[c], owner, side));
  const keyCols = order.split(',').map((s) => s.trim());
  const sortKey = (row) => JSON.stringify(keyCols.map((k) => row[names.indexOf(k)]));
  const a = src.map((r) => norm(r, 'source')).sort((x, y) => (sortKey(x) < sortKey(y) ? -1 : sortKey(x) > sortKey(y) ? 1 : 0));
  const { rows: dst } = await target.query(`SELECT ${names.join(', ')} FROM ${table.name} ORDER BY ${order}`);
  const b = dst.map((r) => norm(r, 'target')).sort((x, y) => (sortKey(x) < sortKey(y) ? -1 : sortKey(x) > sortKey(y) ? 1 : 0));
  return { names, source: a, target: b };
}

// ดูก่อน (dryRun) หรือย้ายจริง · คืนรายงาน { tables: [{ name, rows, bytes }], verified, problems }
async function copyToPostgres({ source, target, owner = LOCAL, ownerEmail = null, ownerName = '', dryRun = true, log = () => {} }) {
  const problems = [];
  // 1) ต้นทางต้องเป็นรุ่นล่าสุด (เปิด server ในเครื่องหนึ่งครั้งจะขึ้นรุ่นเอง)
  const version = source.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_migrations'").get()
    ? source.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v
    : 0;
  if (version !== LATEST) throw new Error(`ฐานข้อมูลในเครื่องอยู่รุ่น ${version} ต้องเป็นรุ่น ${LATEST} (เปิด server ในเครื่องหนึ่งครั้งก่อน)`);
  if (typeof owner !== 'string' || !owner.trim()) throw new Error('ต้องระบุเจ้าของ (owner)');

  // 2) ปลายทาง: สร้างตาราง/ขึ้นรุ่นล่าสุด (ไม่ลบอะไร) แล้วต้องว่าง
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
  if (!dryRun) await migrate(runner);
  const tablesExist = (await target.query("SELECT 1 FROM information_schema.tables WHERE table_name = 'series' AND table_schema = current_schema()")).rows.length > 0;
  if (tablesExist) {
    const { rows } = await target.query('SELECT (SELECT COUNT(*) FROM series) + (SELECT COUNT(*) FROM chapters) + (SELECT COUNT(*) FROM glossary_entries) AS n');
    if (Number(rows[0].n) > 0) throw new Error('ฐานข้อมูลปลายทางมีข้อมูลอยู่แล้ว ย้ายซ้ำไม่ได้ (กันข้อมูลซ้อน)');
  }

  // 3) นับสิ่งที่จะย้าย
  const report = [];
  for (const table of TABLES) {
    const rows = source.prepare(`SELECT * FROM ${table.name}`).all();
    const bytes = rows.reduce((n, r) => n + Object.values(r).reduce((m, v) => m + (typeof v === 'string' ? Buffer.byteLength(v) : Buffer.isBuffer(v) ? v.length : 8), 0), 0);
    report.push({ name: table.name, rows: rows.length, bytes });
  }
  if (dryRun) return { dryRun: true, version, owner, tables: report, verified: false, problems };

  // 4) ย้ายใน transaction เดียว
  await runner.tx(async () => {
    // เจ้าของบนเว็บ: บัญชีแอดมิน (ข้อมูลของ local ทั้งหมดเป็นของคนนี้)
    if (owner !== LOCAL) {
      await target.query(
        `INSERT INTO users (id, email, name, role, status, created_at) VALUES ($1, $2, $3, 'admin', 'active', $4)
         ON CONFLICT (id) DO UPDATE SET role = 'admin', status = 'active'`,
        [owner, ownerEmail, ownerName, Date.now()]
      );
    }
    for (const table of TABLES) {
      const columns = await targetColumns(target, table.name);
      const sourceCols = Object.keys(source.prepare(`SELECT * FROM ${table.name} LIMIT 1`).get() ?? {});
      const names = [...columns.keys()].filter((c) => sourceCols.includes(c));
      const rows = source.prepare(`SELECT ${names.join(', ') || '1'} FROM ${table.name}`).all();
      let copied = 0;
      for (const row of rows) {
        // ผู้ใช้ local: ปลายทางมีอยู่แล้วจากรุ่น 2 และถ้ามีเจ้าของบนเว็บก็ไม่ต้องย้าย local
        if (table.name === 'users' && row.id === LOCAL) continue;
        const values = names.map((c) => convertValue(c, columns.get(c), row[c], owner));
        const placeholders = names.map((_, i) => `$${i + 1}`).join(', ');
        await target.query(`INSERT INTO ${table.name} (${names.join(', ')}) VALUES (${placeholders})`, values);
        copied += 1;
      }
      if (table.serial) await target.query(`SELECT setval(pg_get_serial_sequence('${table.name}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${table.name}), 1))`);
      log(`${table.name}: ${copied} แถว`);
    }
  });

  // 5) อ่านกลับมาเทียบทุกแถว
  for (const table of TABLES) {
    if (table.name === 'users') continue; // local → owner เทียบผ่านตารางอื่นแล้ว
    const columns = await targetColumns(target, table.name);
    const sourceCols = Object.keys(source.prepare(`SELECT * FROM ${table.name} LIMIT 1`).get() ?? {});
    for (const c of [...columns.keys()]) if (!sourceCols.includes(c) && sourceCols.length) columns.delete(c);
    if (!sourceCols.length) {
      const n = Number((await target.query(`SELECT COUNT(*) AS n FROM ${table.name}`)).rows[0].n);
      if (n !== 0) problems.push(`${table.name}: ต้นทางว่างแต่ปลายทางมี ${n} แถว`);
      continue;
    }
    const both = await readBoth(source, target, table, columns, owner);
    if (both.source.length !== both.target.length) problems.push(`${table.name}: จำนวนแถวไม่เท่ากัน ${both.source.length} → ${both.target.length}`);
    else if (hashRows(both.source) !== hashRows(both.target)) {
      const at = both.source.findIndex((r, i) => JSON.stringify(r) !== JSON.stringify(both.target[i]));
      const col = both.names.find((_, j) => JSON.stringify(both.source[at][j]) !== JSON.stringify(both.target[at][j]));
      problems.push(`${table.name}: เนื้อหาไม่ตรงที่แถว ${at + 1} ช่อง ${col}`);
    }
  }
  return { dryRun: false, version, owner, tables: report, verified: problems.length === 0, problems };
}

module.exports = { copyToPostgres, TABLES, convertValue, splitSql };
