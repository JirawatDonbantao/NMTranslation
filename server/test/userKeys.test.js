// คีย์ Gemini ส่วนตัว (เฟส 4.5): เข้ารหัส · ไม่หลุดไปในคำตอบ/log/ฐานข้อมูล · ใช้คีย์ถูกคน · ไม่มีคีย์/คีย์เสีย = หยุดเฉพาะคนนั้น
// คิวแยกรายบัญชี พร้อมกันไม่เกิน 2 · ตัวเรียก Gemini เป็นของปลอม (ไม่มีคำขอออกไปจริง)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
delete process.env.NMT_DISABLE_GEMINI;
const SUPABASE = 'https://keys-test.supabase.co';
process.env.SUPABASE_URL = SUPABASE;
const crypto = require('node:crypto');
const OLD_SECRET = crypto.randomBytes(32).toString('base64');
process.env.NMT_KEY_SECRET = OLD_SECRET;
process.env.NMT_FIRST_CHUNK_MS = '5000';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SignJWT, generateKeyPair } = require('jose');
const app = require('../index');
const auth = require('../src/services/auth');
const userKeys = require('../src/services/userKeys');
const modelClient = require('../src/services/modelClient');
const queue = require('../src/services/queueWorker');
const chapterRepo = require('../src/db/chapterRepo');
const sql = require('./sql');

const KEYS = { amy: 'AIzaSyAMY-0000000000000000000000000001', ben: 'AIzaSyBEN-0000000000000000000000000002', cat: 'AIzaSyCAT-0000000000000000000000000003' };
const BAD = 'AIzaSyBAD-0000000000000000000000000009';
const people = {
  amy: { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'amy@example.com' },
  ben: { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'ben@example.com' },
  cat: { id: 'cccccccc-0000-4000-8000-000000000003', email: 'cat@example.com' },
};

let server;
let base;
let signing;
const calls = []; // { apiKey } ทุกครั้งที่เรียกโมเดล
let gate = null; // Promise ที่โมเดลปลอมรอ (ทดสอบทำพร้อมกัน)
let inFlight = 0;
let maxInFlight = 0;
const logs = [];
const originals = {};

test.before(async () => {
  signing = await generateKeyPair('ES256');
  auth.useTestKeys(signing.publicKey);
  for (const who of Object.values(people)) {
    await sql.run("INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, '', 'member', 'active', ?)", [who.id, who.email, Date.now()]);
  }
  originals.callModel = modelClient.callModel;
  originals.checkKey = modelClient.checkKey;
  modelClient.checkKey = async (key) => {
    if (key === BAD) throw Object.assign(new Error('API key not valid. Please pass a valid API key.'), { status: 400 });
    return { ok: true };
  };
  modelClient.callModel = async ({ apiKey, onChunk }) => {
    calls.push({ apiKey });
    if (apiKey === BAD) throw Object.assign(new Error('API key not valid. Please pass a valid API key.'), { status: 400 });
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (gate) await gate;
      const text = 'บทที่ 1: เอ\n\nสวัสดี';
      onChunk?.(text);
      return { text, finishReason: 'STOP', usage: {}, chunksEmitted: 1 };
    } finally {
      inFlight -= 1;
    }
  };
  for (const level of ['log', 'error', 'warn', 'info']) {
    originals[level] = console[level];
    console[level] = (...args) => {
      logs.push(args.map(String).join(' '));
      originals[level](...args);
    };
  }
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  Object.assign(modelClient, { callModel: originals.callModel, checkKey: originals.checkKey });
  for (const level of ['log', 'error', 'warn', 'info']) console[level] = originals[level];
  auth.useTestKeys(null);
  server.close();
});

async function token(who) {
  return new SignJWT({ email: who.email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256' })
    .setSubject(who.id)
    .setIssuer(`${SUPABASE}/auth/v1`)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(signing.privateKey);
}
const raw = [];
// ข้อตกลง (4.7): test ชุดนี้ไม่ได้ทดสอบเรื่องข้อตกลง → เจอ TERMS_REQUIRED แล้วกดยอมรับให้เองหนึ่งครั้ง (ทดสอบข้อตกลงจริงใน terms.test.js)
const { TERMS_VERSION } = require('../src/services/terms');
async function call(method, url, who, body) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${await token(who)}` };
  let res = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) });
  if (res.status === 403 && (await res.clone().json().catch(() => null))?.code === 'TERMS_REQUIRED') {
    await fetch(`${base}/me/terms`, { method: 'POST', headers, body: JSON.stringify({ version: TERMS_VERSION, adult: true, inThailand: true }) });
    res = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) });
  }
  const text = await res.text();
  raw.push(text);
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}
async function seriesWithChapter(who, name) {
  const series = (await call('POST', '/series', who, { name })).data;
  const { added } = (await call('POST', `/series/${series.id}/chapters`, who, { items: [{ text: `Chapter 1: A\n\nHello from ${name}.` }] })).data; // ต้นฉบับไม่ซ้ำ (ไม่ไปเจอคำแปลที่เก็บไว้)
  return { series, chapterId: added[0].id };
}

test('เข้ารหัส: ถอดกลับได้ · ผูกกับเจ้าของ (ย้ายแถวให้คนอื่นแล้วถอดไม่ได้) · แก้ข้อมูลแล้วถอดไม่ได้', () => {
  const stored = userKeys.encrypt('amy', KEYS.amy);
  assert.ok(!stored.includes(KEYS.amy) && !stored.includes(KEYS.amy.slice(6)));
  assert.equal(userKeys.decrypt('amy', stored), KEYS.amy);
  assert.throws(() => userKeys.decrypt('ben', stored), /ถอดรหัส/);
  const parts = stored.split('.');
  parts[4] = `${parts[4].slice(0, -2)}AA`;
  assert.throws(() => userKeys.decrypt('amy', parts.join('.')), /ถอดรหัส/);
  assert.notEqual(userKeys.encrypt('amy', KEYS.amy), stored, 'เข้ารหัสซ้ำได้ผลต่างกัน (iv สุ่ม)');
});

test('ยังไม่มีคีย์: แปลไม่ได้ บอกให้ใส่คีย์ · ตอนไม่ถูกติดป้าย "แปลไม่สำเร็จ" · ไม่มีคำขอออกไป', async () => {
  assert.deepEqual((await call('GET', '/keys/gemini', people.amy)).data, { source: 'personal', has: false, last4: '', updatedAt: null });
  const { chapterId } = await seriesWithChapter(people.amy, 'เรื่องของเอมี่');
  const res = await call('POST', `/chapters/${chapterId}/translate/stream`, people.amy, {});
  const error = res.text.trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'error');
  assert.equal(error.needsKey, true);
  assert.match(error.error, /ยังไม่ได้ใส่คีย์/);
  assert.equal((await sql.get('SELECT status FROM chapters WHERE id = ?', [chapterId])).status, 'draft');
  assert.equal(calls.length, 0);
});

test('ใส่คีย์: Google ไม่รับ = ไม่บันทึก · รับ = บันทึกแบบเข้ารหัส เห็นแค่ 4 ตัวท้าย · คีย์เต็มไม่อยู่ในคำตอบ/log/ฐานข้อมูล', async () => {
  const bad = await call('PUT', '/keys/gemini', people.amy, { key: BAD });
  assert.deepEqual([bad.status, bad.data.code], [400, 'API_KEY_INVALID']);
  assert.equal((await call('GET', '/keys/gemini', people.amy)).data.has, false);
  assert.equal((await call('PUT', '/keys/gemini', people.amy, { key: 'short' })).data.code, 'KEY_FORMAT');

  const saved = await call('PUT', '/keys/gemini', people.amy, { key: `  ${KEYS.amy}\n` });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.data.has, saved.data.last4], [true, KEYS.amy.slice(-4)]);
  assert.deepEqual((await call('POST', '/keys/gemini/test', people.amy)).data, { ok: true, checked: true });
  const row = await sql.get('SELECT encrypted, last4 FROM user_keys WHERE user_id = ?', [people.amy.id]);
  assert.ok(row.encrypted.startsWith('v1.') && !row.encrypted.includes(KEYS.amy));
  for (const key of [KEYS.amy, BAD]) {
    assert.ok(!raw.some((text) => text.includes(key)), 'ไม่มีคีย์เต็มในคำตอบ');
    assert.ok(!logs.some((line) => line.includes(key)), 'ไม่มีคีย์เต็มใน log');
  }
});

test('แปลด้วยคีย์ของเจ้าของเรื่อง · คีย์เสียกลางทาง = หยุดทันที ไม่ลองโมเดลอื่นให้เปลืองคำขอ', async () => {
  const { chapterId } = await seriesWithChapter(people.amy, 'เรื่องที่สอง');
  calls.length = 0;
  const ok = await call('POST', `/chapters/${chapterId}/translate/stream`, people.amy, {});
  assert.match(ok.text, /"type":"done"/);
  assert.deepEqual(calls.map((c) => c.apiKey), [KEYS.amy]);

  // คีย์ถูกปิดทีหลัง (บันทึกตรงลงฐาน ข้ามการตรวจ) → 1 คำขอแล้วหยุด บอกให้ใส่ใหม่
  await sql.run('UPDATE user_keys SET encrypted = ? WHERE user_id = ?', [userKeys.encrypt(people.amy.id, BAD), people.amy.id]);
  calls.length = 0;
  const { chapterId: next } = await seriesWithChapter(people.amy, 'เรื่องที่สาม');
  const res = await call('POST', `/chapters/${next}/translate/stream`, people.amy, {});
  const error = res.text.trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.type === 'error');
  assert.deepEqual([error.needsKey, calls.length], [true, 1]);
  assert.match(error.error, /คีย์ Gemini ใช้ไม่ได้/);
  assert.equal((await sql.get('SELECT status FROM chapters WHERE id = ?', [next])).status, 'draft');
  await call('PUT', '/keys/gemini', people.amy, { key: KEYS.amy });
});

test('คิว: คนไม่มีคีย์หยุดเฉพาะคิวตัวเอง (บอกเหตุผล) คนอื่นแปลต่อ · ใส่คีย์แล้วคิวทำต่อเอง', async () => {
  const ben = await seriesWithChapter(people.ben, 'เรื่องของเบน');
  const amy = await seriesWithChapter(people.amy, 'คิวของเอมี่');
  calls.length = 0;
  await call('POST', `/series/${ben.series.id}/queue`, people.ben, {});
  await call('POST', `/series/${amy.series.id}/queue`, people.amy, {});
  await queue.whenIdle();
  const benStatus = (await call('GET', `/series/${ben.series.id}/queue`, people.ben)).data;
  assert.deepEqual([benStatus.phase, benStatus.needsKey, benStatus.queued], ['stopped', true, 1]);
  assert.match(benStatus.run.lastError, /ยังไม่ได้ใส่คีย์/);
  assert.equal((await sql.get('SELECT status FROM chapters WHERE id = ?', [amy.chapterId])).status, 'done');
  assert.deepEqual(calls.map((c) => c.apiKey), [KEYS.amy]);

  await call('PUT', '/keys/gemini', people.ben, { key: KEYS.ben });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queue.whenIdle();
  assert.equal((await sql.get('SELECT status FROM chapters WHERE id = ?', [ben.chapterId])).status, 'done');
  assert.deepEqual(calls.map((c) => c.apiKey), [KEYS.amy, KEYS.ben]);
});

test(`คิวทำพร้อมกันได้ไม่เกิน ${queue.MAX_PARALLEL} บัญชี คนที่สามรอแล้วได้ทำต่อ`, async () => {
  await call('PUT', '/keys/gemini', people.cat, { key: KEYS.cat });
  const work = [];
  for (const name of ['amy', 'ben', 'cat']) work.push({ name, ...(await seriesWithChapter(people[name], `พร้อมกัน ${name}`)) });
  let open;
  gate = new Promise((resolve) => {
    open = resolve;
  });
  maxInFlight = 0;
  calls.length = 0;
  for (const w of work) await call('POST', `/series/${w.series.id}/queue`, people[w.name], {});
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(inFlight, queue.MAX_PARALLEL);
  const waiting = (await call('GET', `/series/${work[2].series.id}/queue`, people.cat)).data;
  assert.equal(waiting.phase, 'waiting_other');
  gate = null;
  open();
  await queue.whenIdle();
  assert.equal(maxInFlight, queue.MAX_PARALLEL);
  for (const w of work) assert.equal((await sql.get('SELECT status FROM chapters WHERE id = ?', [w.chapterId])).status, 'done');
  assert.deepEqual(calls.map((c) => c.apiKey).sort(), [KEYS.amy, KEYS.ben, KEYS.cat].sort());
});

test('เปลี่ยนกุญแจเข้ารหัส: ของเก่ายังอ่านได้ระหว่างเปลี่ยน · เข้ารหัสใหม่ทั้งหมดแล้วเอากุญแจเก่าออกได้', async () => {
  process.env.NMT_KEY_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.NMT_KEY_SECRET_PREVIOUS = OLD_SECRET;
  try {
    assert.equal((await call('POST', '/keys/gemini/test', people.amy)).data.ok, true);
    const result = await userKeys.reencryptAll();
    assert.deepEqual([result.updated, result.failed], [3, []]);
    delete process.env.NMT_KEY_SECRET_PREVIOUS;
    assert.equal((await call('POST', '/keys/gemini/test', people.ben)).data.ok, true);
    // ลบคีย์ = กลับไปไม่มีคีย์
    assert.equal((await call('DELETE', '/keys/gemini', people.cat)).data.has, false);
    // กุญแจหาย (ตั้งผิด) = บอกให้ใส่คีย์ใหม่ ไม่ล่ม
    process.env.NMT_KEY_SECRET = crypto.randomBytes(32).toString('base64');
    const lost = await call('POST', '/keys/gemini/test', people.amy);
    assert.deepEqual([lost.status, lost.data.code], [409, 'KEY_UNREADABLE']);
  } finally {
    process.env.NMT_KEY_SECRET = OLD_SECRET;
    delete process.env.NMT_KEY_SECRET_PREVIOUS;
  }
});

test('บนเว็บไม่มีกุญแจเข้ารหัส หรือกุญแจผิดรูป = ไม่ให้ใช้ (503)', async () => {
  for (const value of [undefined, 'too-short']) {
    if (value === undefined) delete process.env.NMT_KEY_SECRET;
    else process.env.NMT_KEY_SECRET = value;
    try {
      const res = await call('GET', '/series', people.amy);
      assert.deepEqual([res.status, res.data.code], [503, 'AUTH_NOT_CONFIGURED']);
      assert.match(res.data.error, /NMT_KEY_SECRET/);
    } finally {
      process.env.NMT_KEY_SECRET = OLD_SECRET;
    }
  }
});

test('ตลอดทั้งไฟล์: ไม่มีคีย์เต็มของใครในคำตอบ API หรือ log เลย', () => {
  for (const key of [...Object.values(KEYS), BAD]) {
    assert.ok(!raw.some((text) => text.includes(key)), 'ไม่มีคีย์เต็มในคำตอบ');
    assert.ok(!logs.some((line) => line.includes(key)), 'ไม่มีคีย์เต็มใน log');
  }
  assert.ok(raw.length > 30 && logs.length > 0, 'ตรวจจากคำตอบ/log จริง');
});
