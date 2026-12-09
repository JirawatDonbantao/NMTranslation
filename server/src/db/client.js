// ตัวกลางฐานข้อมูลแบบรอคำตอบ (async) · เฟส 4.3a
// ในเครื่อง = SQLite (database.js) · มี DATABASE_URL = Postgres · NMT_DB=pglite = Postgres จำลองในหน่วยความจำ (ทดสอบ)
// เขียน SQL ครั้งเดียวด้วย ? แล้วตัวกลางแปลงให้ (Postgres ใช้ $1 $2 …, ชื่อคอลัมน์ตัวพิมพ์ผสมต้องอยู่ในเครื่องหมายคำพูด)
//   await db.all(sql, [ค่า]) → แถวทั้งหมด · await db.get(sql, [ค่า]) → แถวแรกหรือ undefined
//   await db.run(sql, [ค่า]) → { changes } · await db.tx(async () => { … }) → ทุกคำสั่งข้างในสำเร็จทั้งหมดหรือไม่เปลี่ยนเลย
// ห้ามรอเน็ต (เรียก AI) ใน tx: ระหว่างนั้นคำสั่งอื่นต้องรอ
const { AsyncLocalStorage } = require('node:async_hooks');

const inTx = new AsyncLocalStorage();
// งานที่แตกออกจาก tx แล้วทำต่อหลัง tx จบ ยังเห็น store เดิม → ดู open ด้วย ไม่งั้นจะคิดว่ายังอยู่ใน tx
const openTx = () => (inTx.getStore()?.open ? inTx.getStore() : null);

// ? → $n (ข้าม ? ที่อยู่ในข้อความ '…') · AS camelCase → AS "camelCase" (Postgres ทำชื่อเป็นตัวเล็กหมดถ้าไม่ครอบ)
const converted = new Map();
function convert(sql, numbered) {
  const key = `${numbered}:${sql}`;
  if (converted.has(key)) return converted.get(key);
  let out = '';
  let n = 0;
  let quoted = false;
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted && numbered ? `$${++n}` : ch;
  }
  out = out.replace(/\bAS ([a-z]+[A-Z][A-Za-z0-9]*)\b/g, 'AS "$1"');
  converted.set(key, out);
  return out;
}

// SQLite / PGlite มีการเชื่อมต่อเดียว: ระหว่าง tx คำสั่งจากงานอื่นต้องรอให้ tx จบก่อน ไม่งั้นจะปนเข้าไปใน tx
// ตรวจ active แล้วเริ่มทำงานต่อทันทีโดยไม่มี await คั่น (ถ้ามี await คั่น อีกงานแทรกเริ่ม tx ได้ = เคยเจอ "cannot start a transaction within a transaction")
function singleConnection({ query, begin, commit, rollback }) {
  let active = null;
  return {
    async query(sql, params) {
      while (active && !openTx()) await active;
      return query(sql, params);
    },
    async tx(fn) {
      if (openTx()) return fn(); // ซ้อนกัน = ใช้ tx เดิม
      while (active) await active;
      let release;
      active = new Promise((resolve) => (release = resolve));
      const store = { open: true };
      try {
        await begin();
        const result = await inTx.run(store, fn);
        await commit();
        return result;
      } catch (error) {
        await rollback().catch(() => {});
        throw error;
      } finally {
        store.open = false;
        active = null;
        release();
      }
    },
  };
}

function sqliteDriver() {
  const raw = require('./database');
  const prepared = new Map();
  const statement = (sql) => {
    if (!prepared.has(sql)) prepared.set(sql, raw.prepare(convert(sql, false)));
    return prepared.get(sql);
  };
  const conn = singleConnection({
    query: async (sql, params) => {
      const s = statement(sql);
      if (s.reader) return { rows: s.all(...params), changes: 0 };
      return { rows: [], changes: s.run(...params).changes };
    },
    begin: async () => raw.exec('BEGIN IMMEDIATE'),
    commit: async () => raw.exec('COMMIT'),
    rollback: async () => raw.exec('ROLLBACK'),
  });
  return { dialect: 'sqlite', ...conn, raw, close: async () => {} };
}

function pgliteDriver() {
  const { PGlite } = require('@electric-sql/pglite');
  // int8 (COUNT, เวลาแบบ ms) → ตัวเลข ให้เหมือน SQLite และ pg ข้างล่าง
  // NMT_PGLITE_DIR = เก็บเป็นไฟล์ (ใช้ลองข้อมูลที่ย้ายแล้วในเครื่อง) · ไม่ตั้ง = ในหน่วยความจำ
  const pg = new PGlite(process.env.NMT_PGLITE_DIR || undefined, { parsers: { 20: (v) => Number(v), 1700: (v) => Number(v) } });
  const conn = singleConnection({
    query: async (sql, params) => {
      const result = await pg.query(convert(sql, true), params);
      return { rows: result.rows, changes: result.affectedRows ?? 0 };
    },
    begin: () => pg.exec('BEGIN'),
    commit: () => pg.exec('COMMIT'),
    rollback: () => pg.exec('ROLLBACK'),
  });
  return { dialect: 'postgres', ...conn, raw: pg, close: () => pg.close() };
}

function postgresDriver(url) {
  const { Pool, types } = require('pg');
  types.setTypeParser(20, (v) => Number(v)); // COUNT(*) เป็น bigint → ตัวเลข
  types.setTypeParser(1700, (v) => Number(v));
  // allowExitOnIdle: ไม่มีงานค้าง = ให้โปรเซสจบได้ (สคริปต์/test) · server มีพอร์ตเปิดค้างอยู่แล้ว
  // test บน Postgres จริง: แต่ละโปรเซสใช้ schema ของตัวเอง (ไฟล์ test รันพร้อมกันได้ ไม่เห็นข้อมูลกัน)
  // ตั้ง search_path ตอนเชื่อมต่อ (options) และสร้าง schema ครั้งเดียวก่อนคำสั่งแรก
  // (เดิมยิง CREATE/SET ใน pool.on('connect') โดยไม่รอ → คำสั่งถัดไปซ้อนใน connection เดียว = คำเตือน pg "already executing a query" ซึ่ง pg 9 จะพัง · ตรวจก่อน 4.8)
  const schema = process.env.NMT_TEST_ISOLATE === '1' ? `t_${process.pid}_${Date.now().toString(36)}` : null;
  const extra = { max: Number(process.env.NMT_DB_POOL) || 5, allowExitOnIdle: true, ...(schema ? { options: `-c search_path=${schema}` } : {}) };
  const pool = new Pool(require('./pgConfig').pgConfig(url, extra));
  let prepared = null;
  const prepare = () => (schema ? (prepared ??= pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)) : null);
  const run = async (client, sql, params) => {
    const result = await client.query(convert(sql, true), params);
    return { rows: result.rows, changes: result.rowCount ?? 0 };
  };
  return {
    dialect: 'postgres',
    raw: pool,
    // บนเว็บ (ไม่มี schema test) ไม่มีขั้นเตรียม → เรียกตรงเหมือนเดิม
    query: (sql, params) => (schema ? prepare().then(() => run(openTx()?.client ?? pool, sql, params)) : run(openTx()?.client ?? pool, sql, params)),
    async tx(fn) {
      if (openTx()) return fn();
      if (schema) await prepare();
      const client = await pool.connect();
      const store = { client, open: true };
      try {
        await client.query('BEGIN');
        // Postgres ปกติ (READ COMMITTED) สอง tx อ่านพร้อมกันแล้วเขียนทับกันได้ → ล็อกเดียวทั้งระบบ ให้ tx เรียงคิวแบบ SQLite
        // V1 คนใช้น้อย tx สั้น (ไม่มีเรียก AI ข้างใน) · ถ้าช้าค่อยเปลี่ยนเป็นล็อกรายแถว (SELECT … FOR UPDATE)
        await client.query('SELECT pg_advisory_xact_lock(4300)');
        const result = await inTx.run(store, fn);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        store.open = false;
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function pick() {
  if (process.env.NMT_DB === 'pglite') return pgliteDriver();
  if (process.env.DATABASE_URL) return postgresDriver(process.env.DATABASE_URL);
  return sqliteDriver();
}

let driver = null;
const current = () => (driver ??= pick());

// ก่อนคำสั่งแรก: รันรุ่นโครงตารางที่ยังไม่ได้รัน + คืนสถานะตอนที่ค้าง "กำลังแปล" (server ดับกลางทาง) · ล้ม = ลองใหม่ครั้งหน้า
let readyPromise = null;
function ready() {
  readyPromise ??= (async () => {
    const d = current();
    const { migrate, RESET_TRANSLATING } = require('./migrations');
    const query = async (sql) => (await d.query(sql, [])).rows;
    await migrate({ dialect: d.dialect, exec: (sql) => d.query(sql, []), query, tx: (fn) => d.tx(fn) });
    await d.query(RESET_TRANSLATING, []);
  })().catch((error) => {
    readyPromise = null;
    throw error;
  });
  return readyPromise;
}
const params = (list) => (Array.isArray(list) ? list : list === undefined ? [] : [list]);

const db = {
  get dialect() {
    return current().dialect;
  },
  // ใช้ได้เฉพาะงานพิเศษ (ทดสอบ / ตั้งตาราง) ห้ามใช้ในโค้ดทั่วไป
  get raw() {
    return current().raw;
  },
  async all(sql, list) {
    await ready();
    return (await current().query(sql, params(list))).rows;
  },
  async get(sql, list) {
    await ready();
    return (await current().query(sql, params(list))).rows[0];
  },
  async run(sql, list) {
    await ready();
    const { changes } = await current().query(sql, params(list));
    return { changes };
  },
  async tx(fn) {
    await ready();
    return current().tx(fn);
  },
  ready,
  insideTx: () => Boolean(openTx()), // อยู่ใน tx อยู่ไหม (ไม่ใช่ async)
  close: () => current().close(),
  convert,
};

module.exports = db;
