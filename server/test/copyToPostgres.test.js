// ตัวย้าย SQLite → Postgres (เฟส 4.3e): ดูก่อนไม่เขียน · ย้ายครบทุกแถวทุกช่อง · ล้มกลางทาง = ปลายทางว่าง · ย้ายซ้ำไม่ได้
// ต้นทางสร้างผ่าน API จริง (ไฟล์ชั่วคราว) · ปลายทาง PGlite (Postgres จำลอง)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmt-copy-'));
// Postgres จริงใน CI (job server-postgres ตั้ง DATABASE_URL) ใช้เป็นปลายทางอีกชั้น · ต้นทางยังเป็น SQLite เสมอ
const REAL_POSTGRES = process.env.NMT_DB === 'pglite' ? null : process.env.DATABASE_URL;
process.env.NMT_DB_PATH = path.join(dir, 'source.db');
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
delete process.env.DATABASE_URL;
delete process.env.NMT_DB;
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { PGlite } = require('@electric-sql/pglite');
const app = require('../index');
const sql = require('./sql');
const { copyToPostgres } = require('../src/db/copyToPostgres');
const usage = require('../src/db/usageRepo');
const memory = require('../src/db/translationMemory');

let server;
let base;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  server.close();
  // Windows ลบไฟล์ที่ยังเปิดอยู่ไม่ได้ (server ยังถือ SQLite) → ปิดก่อน แล้วลบแบบไม่ซีเรียส
  require('../src/db/client').raw.close();
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // ไฟล์ชั่วคราวใน temp ของระบบ ลบไม่ได้ก็ไม่เป็นไร
  }
});
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return text ? JSON.parse(text) : null;
};
const pglite = () => new PGlite({ parsers: { 20: (v) => Number(v) } });
const OWNER = '7f3a1c2e-0000-4000-8000-000000000001';

// ข้อมูลครบทุกแบบที่มีในเรื่องจริง
async function seed() {
  const series = await call('POST', '/series', { name: 'Shadow ทดสอบ', styleNote: 'โน้ต', genres: ['แฟนตาซี'] });
  await call('PUT', `/series/${series.id}/cover`, { dataUrl: `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 0, 1, 2, 255]).toString('base64')}` });
  const { added } = await call('POST', `/series/${series.id}/chapters`, {
    items: [1, 2, 3].map((n) => ({ text: `Chapter ${n}: C${n}\n\n'Thought ${n}?'\n\nLine ${n}.` })),
  });
  for (const c of added) await sql.run("UPDATE chapters SET status = 'done', ai_translation = ? WHERE id = ?", [`บทที่ ${c.number}: ซี\n\n‘คิด ${c.number}?’\n\nบรรทัด ${c.number}`, c.id]);
  await call('PUT', `/chapters/${added[0].id}/paragraphs/2`, { text: 'แก้แล้ว “ภาษาไทย” ’ quote' });
  await call('POST', `/chapters/${added[0].id}/flags`, { paragraphIndex: 1, reason: 'name', note: 'ชื่อ' });
  await call('DELETE', `/chapters/${added[2].id}`); // อยู่ในถังขยะ
  const entry = await call('POST', `/series/${series.id}/glossary`, { source: 'Nephis', target: 'เนฟิส', kind: 'character', avoid: 'เนฟีส' });
  await call('PUT', `/glossary/${entry.id}`, { profile: { self: 'ฉัน', aliases: [{ name: 'Changing Star', type: 'true' }] } });
  await call('PUT', `/glossary/${entry.id}/image`, { dataUrl: `data:image/webp;base64,${Buffer.from([1, 2, 3, 4]).toString('base64')}` });
  const gone = await call('POST', `/series/${series.id}/glossary`, { source: 'Gone', target: 'หาย' });
  await call('DELETE', `/glossary/${gone.id}`); // ปฏิเสธ
  await call('PUT', `/series/${series.id}/style-rules`, { word: 'ราวกับว่า', max: 1, hint: '', except: [], isNew: true });
  await memory.saveTranslation('Hello', 'novel', 'h', 'สวัสดี', 'm');
  await usage.recordCall({ model: 'gemini-x', ok: true, inputTokens: 10 });
  await usage.markExhausted('gemini-x', 1_900_000_000_000);
  return { series, added };
}

test('ดูก่อน: นับให้ ไม่เขียนอะไรลงปลายทาง · ต้นทางต้องเป็นรุ่นล่าสุด', async () => {
  await seed();
  const source = new Database(process.env.NMT_DB_PATH, { readonly: true });
  const pg = pglite();
  try {
    const dry = await copyToPostgres({ source, target: pg, owner: OWNER, dryRun: true });
    const rows = Object.fromEntries(dry.tables.map((t) => [t.name, t.rows]));
    assert.deepEqual([rows.series, rows.chapters, rows.glossary_entries, rows.character_images, rows.chapter_flags, rows.glossary_rejections], [1, 3, 1, 1, 1, 1]);
    assert.equal((await pg.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = 'public'")).rows[0].n, 0, 'ปลายทางยังว่าง');
    const old = new Database(':memory:');
    await assert.rejects(copyToPostgres({ source: old, target: pg, owner: OWNER }), /รุ่น 0/);
  } finally {
    source.close();
    await pg.close();
  }
});

test('ย้ายจริง: ครบทุกแถวทุกช่อง (ข้อความไทย รูป วันที่ ตอนในถัง) · local → เจ้าของบนเว็บ · id ต่อจากเดิม · ย้ายซ้ำไม่ได้', async () => {
  const source = new Database(process.env.NMT_DB_PATH, { readonly: true });
  const pg = pglite();
  try {
    const result = await copyToPostgres({ source, target: pg, owner: OWNER, ownerEmail: 'watt@example.com', dryRun: false });
    assert.deepEqual(result.problems, []);
    assert.equal(result.verified, true);
    const one = async (q) => (await pg.query(q)).rows[0];
    assert.deepEqual(await one('SELECT owner_id, name FROM series'), { owner_id: OWNER, name: 'Shadow ทดสอบ' });
    assert.deepEqual(await one(`SELECT role, email FROM users WHERE id = '${OWNER}'`), { role: 'admin', email: 'watt@example.com' });
    assert.equal((await one("SELECT COUNT(*) AS n FROM chapters WHERE deleted_at IS NOT NULL")).n, 1);
    assert.equal((await one("SELECT encode(cover, 'hex') AS h FROM series")).h, '89504e47000102ff');
    assert.equal((await one('SELECT owner_id FROM model_state')).owner_id, OWNER);
    assert.match((await one("SELECT edited_translation AS t FROM chapters WHERE edited_translation IS NOT NULL")).t, /แก้แล้ว “ภาษาไทย”/);
    // เพิ่มเรื่องใหม่หลังย้าย: id ไม่ชนของเดิม
    const next = await one(`INSERT INTO series (owner_id, name) VALUES ('${OWNER}', 'ใหม่') RETURNING id`);
    assert.ok(next.id > (await one("SELECT MIN(id) AS m FROM series")).m);
    await assert.rejects(copyToPostgres({ source, target: pg, owner: OWNER, dryRun: false }), /มีข้อมูลอยู่แล้ว/);
  } finally {
    source.close();
    await pg.close();
  }
});

test('ล้มกลางทาง = ปลายทางไม่มีข้อมูลค้างครึ่ง (ย้อนทั้งหมด)', async () => {
  const source = new Database(process.env.NMT_DB_PATH, { readonly: true });
  const pg = pglite();
  const failing = {
    query: (q, params) => {
      if (/^INSERT INTO chapter_flags/.test(q)) return Promise.reject(new Error('เน็ตหลุด'));
      return pg.query(q, params);
    },
  };
  try {
    await assert.rejects(copyToPostgres({ source, target: failing, owner: OWNER, dryRun: false }), /เน็ตหลุด/);
    assert.equal((await pg.query('SELECT COUNT(*) AS n FROM series')).rows[0].n, 0);
    assert.equal((await pg.query('SELECT COUNT(*) AS n FROM chapters')).rows[0].n, 0);
    // ลองใหม่ได้หลังล้ม
    const again = await copyToPostgres({ source, target: pg, owner: OWNER, dryRun: false });
    assert.equal(again.verified, true);
  } finally {
    source.close();
    await pg.close();
  }
});

test('ตรวจหลังย้ายจับข้อมูลไม่ตรงได้จริง', async () => {
  const source = new Database(process.env.NMT_DB_PATH, { readonly: true });
  const pg = pglite();
  // ปลายทางที่แอบเปลี่ยนคำแปลระหว่างเขียน
  const lossy = {
    query: (q, params) => (/^INSERT INTO chapters/.test(q) ? pg.query(q, params.map((v) => (typeof v === 'string' && v.startsWith('บทที่ 2') ? `${v}!` : v))) : pg.query(q, params)),
  };
  try {
    const result = await copyToPostgres({ source, target: lossy, owner: OWNER, dryRun: false });
    assert.equal(result.verified, false);
    assert.match(result.problems.join(), /chapters: เนื้อหาไม่ตรง/);
  } finally {
    source.close();
    await pg.close();
  }
});

test('Postgres จริง (CI): ย้ายครบและตรงทุกแถว', { skip: !REAL_POSTGRES && 'ไม่มี DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const { pgConfig } = require('../src/db/pgConfig');
  const source = new Database(process.env.NMT_DB_PATH, { readonly: true });
  const client = new Client(pgConfig(REAL_POSTGRES));
  await client.connect();
  const schema = `copy_${process.pid}_${Date.now().toString(36)}`;
  try {
    await client.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}`);
    const result = await copyToPostgres({ source, target: client, owner: OWNER, dryRun: false });
    assert.deepEqual(result.problems, []);
    assert.equal(result.verified, true);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await client.end();
    source.close();
  }
});
