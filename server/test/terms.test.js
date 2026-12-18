// เฟส 4.7: ข้อตกลง · ลบบัญชี (รอ 7 วัน คีย์ลบทันที) · แจ้งเรา · ระงับ/ปลดเรื่อง · บัญชีถูกระงับส่งข้อความได้
// ยิงผ่าน HTTP จริงด้วยบัตรผ่านที่เซ็นเอง (เหมือน crossAccount.test.js) · Gemini ปิด
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const SUPABASE = 'https://test-project.supabase.co';
process.env.SUPABASE_URL = SUPABASE;
process.env.NMT_ADMIN_EMAIL = 'admin@example.com';
process.env.NMT_KEY_SECRET = require('node:crypto').randomBytes(32).toString('base64');
process.env.NMT_RATE_LIMIT = '0';
process.env.NMT_SPACE_LIMIT_MB = '0';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SignJWT, generateKeyPair } = require('jose');
const app = require('../index');
const auth = require('../src/services/auth');
const userKeys = require('../src/services/userKeys');
const users = require('../src/db/userRepo');
const moderation = require('../src/db/moderationRepo');
const chapterRepo = require('../src/db/chapterRepo');
const queueWorker = require('../src/services/queueWorker');
const { purgeDue } = require('../src/services/accountCleanup');
const { TERMS_VERSION } = require('../src/services/terms');
const sql = require('./sql');

const ADMIN = { id: 'aaaaaaaa-1111-4111-8111-111111111111', email: 'admin@example.com' };
const BEN = { id: 'bbbbbbbb-2222-4222-8222-222222222222', email: 'ben@example.com' };
const CAT = { id: 'cccccccc-3333-4333-8333-333333333333', email: 'cat@example.com' };
const DAN = { id: 'dddddddd-4444-4444-8444-444444444444', email: 'dan@example.com' };
const DAY = 86_400_000;
const world = {}; // ข้อมูลที่ test ถัดไปใช้ต่อ
const ACCEPT = { version: TERMS_VERSION, adult: true, inThailand: true };

let server;
let base;
let keys;
test.before(async () => {
  keys = await generateKeyPair('ES256');
  auth.useTestKeys(keys.publicKey);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => {
  auth.useTestKeys(null);
  await queueWorker.whenIdle();
  queueWorker.reset();
  server.close();
});

const tokens = new Map();
async function token(who) {
  if (!tokens.has(who.id)) {
    tokens.set(
      who.id,
      await new SignJWT({ email: who.email, role: 'authenticated' })
        .setProtectedHeader({ alg: 'ES256' })
        .setSubject(who.id)
        .setIssuer(`${SUPABASE}/auth/v1`)
        .setAudience('authenticated')
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(keys.privateKey)
    );
  }
  return tokens.get(who.id);
}
async function call(method, url, as, body) {
  const headers = { Authorization: `Bearer ${await token(as)}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}
const ok = async (promise) => {
  const r = await promise;
  assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const expect = async (promise, status, code) => {
  const r = await promise;
  assert.equal(r.status, status, JSON.stringify(r.data));
  if (code) assert.equal(r.data?.code, code);
  return r.data;
};

// สมาชิกใหม่ด้วยบัตรเชิญ (ยังไม่ยอมรับข้อตกลง)
// สถานะคิวหลังหยุด: ตอนที่ AI กำลังแปลอยู่ คืนสถานะเมื่องานที่ถูกหยุดจบจริง (Postgres จริงช้ากว่า SQLite) → รอสูงสุด 2 วิ
async function settledQueue(seriesId) {
  let q = await chapterRepo.queueCounts(seriesId);
  for (let i = 0; i < 100 && q.queued + q.translating > 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    q = await chapterRepo.queueCounts(seriesId);
  }
  return q;
}

async function join(who) {
  const invite = await ok(call('POST', '/admin/invites', ADMIN, { label: who.email }));
  await ok(call('POST', '/auth/redeem', who, { code: invite.code }));
  return invite;
}
async function seriesWithChapters(who, name, count = 2) {
  const series = await ok(call('POST', '/series', who, { name }));
  const items = Array.from({ length: count }, (_, i) => ({ text: `Chapter ${i + 1}: ${name} ${i + 1}\n\nHello ${name} ${i + 1}.` }));
  const { added } = await ok(call('POST', `/series/${series.id}/chapters`, who, { items }));
  return { seriesId: series.id, chapterIds: added.map((c) => c.id) };
}

test('เตรียม: แอดมินยอมรับข้อตกลงแล้วใช้งานได้', async () => {
  const me = await ok(call('GET', '/me', ADMIN));
  assert.equal(me.terms, TERMS_VERSION);
  assert.equal(me.user.termsVersion, null);
  await expect(call('GET', '/series', ADMIN), 403, 'TERMS_REQUIRED');
  await ok(call('POST', '/me/terms', ADMIN, ACCEPT));
  assert.equal((await ok(call('GET', '/me', ADMIN))).user.termsVersion, TERMS_VERSION);
  await ok(call('GET', '/series', ADMIN));
});

test('ข้อตกลง: ยังไม่ยอมรับ = ใช้ได้แค่ /me, ยอมรับ, แจ้งเรา · รุ่นเก่า/ไม่ติ๊ก = ไม่รับ · ข้อตกลงเปลี่ยน = ต้องยอมรับใหม่', async () => {
  await join(BEN);
  for (const [method, url] of [
    ['GET', '/series'],
    ['POST', '/series'],
    ['GET', '/keys/gemini'],
    ['GET', '/quota'],
  ]) {
    await expect(call(method, url, BEN, method === 'POST' ? { name: 'x' } : undefined), 403, 'TERMS_REQUIRED');
  }
  await ok(call('GET', '/me', BEN));
  await expect(call('POST', '/feedback', BEN, { kind: 'contact', message: 'ข้อตกลงอ่านแล้วงง' }), 201);
  await expect(call('POST', '/me/terms', BEN, { ...ACCEPT, version: '2020-01-01' }), 409, 'TERMS_OUTDATED');
  await expect(call('POST', '/me/terms', BEN, { ...ACCEPT, adult: false }), 400, 'TERMS_CONFIRM');
  await expect(call('POST', '/me/terms', BEN, { version: TERMS_VERSION, adult: true }), 400, 'TERMS_CONFIRM');
  await expect(call('POST', '/me/terms', BEN, { ...ACCEPT, adult: 'yes' }), 400, 'TERMS_CONFIRM');
  await ok(call('POST', '/me/terms', BEN, ACCEPT));
  await ok(call('GET', '/series', BEN));
  const row = await sql.get('SELECT terms_version AS v, terms_accepted_at AS at FROM users WHERE id = ?', [BEN.id]);
  assert.equal(row.v, TERMS_VERSION);
  assert.ok(Number(row.at) > Date.now() - 60_000);
  // จำลองว่าข้อตกลงเปลี่ยนรุ่น (ของที่ยอมรับไว้เป็นรุ่นเก่า)
  await sql.run("UPDATE users SET terms_version = '2026-01-01' WHERE id = ?", [BEN.id]);
  await expect(call('GET', '/series', BEN), 403, 'TERMS_REQUIRED');
  await ok(call('POST', '/me/terms', BEN, ACCEPT));
  await ok(call('GET', '/series', BEN));
});

test('ยังไม่เป็นสมาชิก: ยอมรับข้อตกลง/แจ้งเรา/ลบบัญชีไม่ได้ (ต้องใช้บัตรเชิญก่อน)', async () => {
  const stranger = { id: 'eeeeeeee-5555-4555-8555-555555555555', email: 'stranger@example.com' };
  await expect(call('POST', '/me/terms', stranger, ACCEPT), 403, 'NEEDS_INVITE');
  await expect(call('POST', '/feedback', stranger, { kind: 'contact', message: 'hi' }), 403, 'NEEDS_INVITE');
  await expect(call('POST', '/me/delete', stranger, { confirm: 'ลบบัญชี' }), 403, 'NEEDS_INVITE');
});

test('แจ้งเรา: ตรวจข้อมูล · เรื่องของคนอื่นถูกทิ้ง · ส่งได้ไม่เกิน 20 ครั้ง/วัน · แอดมินเห็นและกดจัดการได้ · สมาชิกเข้าแท็บแอดมินไม่ได้', async () => {
  const mine = await seriesWithChapters(BEN, 'Ben Story', 1);
  const adminSeries = await ok(call('POST', '/series', ADMIN, { name: 'Admin Story' }));
  await expect(call('POST', '/feedback', BEN, { kind: 'spam', message: 'x' }), 400, 'BAD_KIND');
  await expect(call('POST', '/feedback', BEN, { kind: 'bug', message: '   ' }), 400, 'EMPTY_MESSAGE');
  await expect(call('POST', '/feedback', BEN, { kind: 'bug', message: 'ก'.repeat(moderation.MAX_MESSAGE + 1) }), 400, 'MESSAGE_TOO_LONG');
  await expect(call('POST', '/feedback', BEN, { kind: 'bug' }), 400, 'EMPTY_MESSAGE');
  const own = await expect(call('POST', '/feedback', BEN, { kind: 'appeal', message: 'ขอทบทวน', seriesId: mine.seriesId, page: '#/s/1' }), 201);
  const other = await expect(call('POST', '/feedback', BEN, { kind: 'abuse', message: 'แจ้งเรื่องแอดมิน', seriesId: adminSeries.id }), 201);
  const rows = await sql.all('SELECT id, series_id AS seriesId, page, user_id AS userId FROM feedback WHERE id IN (?, ?) ORDER BY id', [own.id, other.id]);
  assert.equal(rows[0].seriesId, mine.seriesId);
  assert.equal(rows[0].page, '#/s/1');
  assert.equal(rows[1].seriesId, null, 'เลขเรื่องของคนอื่นไม่ถูกเก็บ (ไม่บอกว่ามีอยู่)');
  assert.equal(rows[0].userId, BEN.id);

  // สมาชิกเข้าส่วนแอดมินไม่ได้
  for (const [method, url] of [
    ['GET', '/admin/feedback'],
    ['POST', `/admin/feedback/${own.id}/resolve`],
    ['GET', '/admin/series'],
    ['POST', `/admin/series/${mine.seriesId}/suspend`],
    ['POST', `/admin/series/${mine.seriesId}/unsuspend`],
  ]) {
    await expect(call(method, url, BEN, method === 'POST' ? {} : undefined), 404);
  }

  const summary = await ok(call('GET', '/admin/summary', ADMIN));
  const open = await ok(call('GET', '/admin/feedback', ADMIN));
  assert.equal(summary.openFeedback, open.length);
  const appeal = open.find((f) => f.id === own.id);
  assert.equal(appeal.email, BEN.email);
  assert.equal(appeal.seriesName, 'Ben Story');
  assert.equal(appeal.kind, 'appeal');
  assert.equal(open.find((f) => f.id === other.id).seriesName, null);
  await ok(call('POST', `/admin/feedback/${own.id}/resolve`, ADMIN, {}));
  assert.equal((await ok(call('GET', '/admin/summary', ADMIN))).openFeedback, summary.openFeedback - 1);
  assert.ok((await ok(call('GET', '/admin/feedback?state=done', ADMIN))).some((f) => f.id === own.id));
  await ok(call('POST', `/admin/feedback/${own.id}/resolve`, ADMIN, { resolved: false }));
  assert.ok((await ok(call('GET', '/admin/feedback', ADMIN))).some((f) => f.id === own.id), 'ย้อนกลับเป็นยังไม่จัดการได้');
  await expect(call('POST', '/admin/feedback/999999/resolve', ADMIN, {}), 404);
  await expect(call('POST', '/admin/feedback/abc/resolve', ADMIN, {}), 404);

  // จำกัดต่อวัน
  const sent = Number((await sql.get('SELECT COUNT(*) AS n FROM feedback WHERE user_id = ?', [BEN.id])).n);
  for (let i = sent; i < moderation.DAILY_LIMIT; i++) await expect(call('POST', '/feedback', BEN, { kind: 'bug', message: `ข้อความ ${i}` }), 201);
  await expect(call('POST', '/feedback', BEN, { kind: 'bug', message: 'เกิน' }), 429, 'FEEDBACK_LIMIT');
  // ครบวันแล้วส่งได้อีก
  await sql.run('UPDATE feedback SET created_at = created_at - ? WHERE user_id = ?', [DAY + 1000, BEN.id]);
  await expect(call('POST', '/feedback', BEN, { kind: 'bug', message: 'วันใหม่' }), 201);
});

test('ระงับเรื่อง: ต้องมีเหตุผล · เจ้าของอ่าน/ดาวน์โหลด/จำตำแหน่ง/หยุดคิวได้ แต่แปล/แก้/เพิ่มไม่ได้ (เห็นเหตุผล) · คิวที่รออยู่ถูกยกเลิก · ปลดแล้วใช้ได้ตามเดิม', async () => {
  const s = await seriesWithChapters(BEN, 'Suspend Me', 3);
  const entry = await ok(call('POST', `/series/${s.seriesId}/glossary`, BEN, { source: 'Sunny', target: 'ซันนี่' }));
  // เข้าคิวไว้ก่อน (ไม่มีคีย์ → คิวรอ ไม่มีคำขอออกไป)
  await ok(call('POST', `/series/${s.seriesId}/queue`, BEN, {}));
  // คิวอาจหยิบตอนแรกไปแล้ว (กำลังแปล → ไม่มีคีย์ → กลับเข้าคิว) · นับรวมสองสถานะ (CI Postgres จริง 9 ธ.ค. เห็น 2 + 1)
  const before = await chapterRepo.queueCounts(s.seriesId);
  assert.equal(before.queued + before.translating, 3);

  await expect(call('POST', `/admin/series/${s.seriesId}/suspend`, ADMIN, {}), 400, 'REASON_REQUIRED');
  await expect(call('POST', `/admin/series/${s.seriesId}/suspend`, ADMIN, { reason: ' ' }), 400, 'REASON_REQUIRED');
  await expect(call('POST', `/admin/series/${s.seriesId}/suspend`, ADMIN, { reason: 'ก'.repeat(301) }), 400, 'REASON_TOO_LONG');
  await expect(call('POST', '/admin/series/999999/suspend', ADMIN, { reason: 'x' }), 404);
  await ok(call('POST', `/admin/series/${s.seriesId}/suspend`, ADMIN, { reason: 'มีผู้แจ้งว่าละเมิดลิขสิทธิ์' }));
  const q = await settledQueue(s.seriesId);
  assert.equal(q.queued + q.translating, 0, 'คิวถูกยกเลิกตอนระงับ');

  const listed = (await ok(call('GET', '/admin/series', ADMIN))).find((x) => x.id === s.seriesId);
  assert.deepEqual([listed.ownerEmail, listed.chapterCount, listed.suspendReason], [BEN.email, 3, 'มีผู้แจ้งว่าละเมิดลิขสิทธิ์']);
  assert.deepEqual(Object.keys(listed).sort(), ['chapterCount', 'id', 'name', 'ownerEmail', 'ownerId', 'suspendReason', 'suspendedAt'], 'ไม่มีเนื้อหา');

  // อ่านได้
  const series = await ok(call('GET', `/series/${s.seriesId}`, BEN));
  assert.ok(series.suspendedAt);
  assert.equal(series.suspendReason, 'มีผู้แจ้งว่าละเมิดลิขสิทธิ์');
  await ok(call('GET', `/series/${s.seriesId}/chapters`, BEN));
  await ok(call('GET', `/chapters/${s.chapterIds[0]}`, BEN));
  await sql.run("UPDATE chapters SET ai_translation = 'สวัสดี', status = 'done' WHERE id = ?", [s.chapterIds[0]]);
  await ok(call('GET', `/series/${s.seriesId}/book`, BEN));
  await ok(call('GET', `/series/${s.seriesId}/glossary`, BEN));
  await ok(call('PUT', `/series/${s.seriesId}/progress`, BEN, { chapterId: s.chapterIds[0], percent: 10 }));
  await ok(call('DELETE', `/series/${s.seriesId}/queue`, BEN));
  // แก้/แปล/เพิ่มไม่ได้ ทุกชนิดของในเรื่อง (ตัวพิมพ์ใหญ่ก็ไม่หลุด)
  for (const [method, url, body] of [
    ['PUT', `/series/${s.seriesId}`, { name: 'แก้ชื่อ' }],
    ['POST', `/series/${s.seriesId}/chapters`, { items: [{ text: 'Chapter 9: X\n\nY.' }] }],
    ['POST', `/series/${s.seriesId}/queue`, {}],
    ['POST', `/SERIES/${s.seriesId}/queue`, {}],
    ['POST', `/chapters/${s.chapterIds[0]}/translate/stream`, {}],
    ['PUT', `/chapters/${s.chapterIds[0]}/translation`, { translation: 'x' }],
    ['DELETE', `/chapters/${s.chapterIds[0]}`],
    ['PUT', `/glossary/${entry.id}`, { target: 'ซันนี' }],
    ['POST', `/series/${s.seriesId}/glossary`, { source: 'Nephis', target: 'เนฟิส' }],
  ]) {
    const r = await expect(call(method, url, BEN, body), 423, 'SERIES_SUSPENDED');
    assert.match(r.error, /มีผู้แจ้งว่าละเมิดลิขสิทธิ์/, `${method} ${url} บอกเหตุผล`);
  }
  // แปลด่วนโดยเลือกเรื่องนี้ก็ไม่ได้
  const quick = await call('POST', '/translate', BEN, { text: 'Hello.', seriesId: s.seriesId });
  assert.equal(quick.status, 400);
  assert.match(quick.data.error, /ระงับ/);
  // ตัวทำคิวข้ามเรื่องที่ถูกระงับ (ถ้ามีตอนค้างในคิวด้วยเหตุใดก็ตาม)
  await sql.run("UPDATE chapters SET status = 'queued', queued_at = ? WHERE id = ?", [Date.now(), s.chapterIds[1]]);
  assert.equal(await chapterRepo.nextQueuedSeries(BEN.id), null);
  assert.ok(!(await chapterRepo.queuedOwners()).includes(BEN.id));
  await sql.run("UPDATE chapters SET status = 'draft', queued_at = NULL WHERE id = ?", [s.chapterIds[1]]);
  // ขอทบทวนได้
  await expect(call('POST', '/feedback', BEN, { kind: 'appeal', message: 'เป็นงานของฉันเอง', seriesId: s.seriesId }), 201);

  await ok(call('POST', `/admin/series/${s.seriesId}/unsuspend`, ADMIN, {}));
  await expect(call('POST', '/admin/series/999999/unsuspend', ADMIN, {}), 404);
  const back = await ok(call('GET', `/series/${s.seriesId}`, BEN));
  assert.deepEqual([back.suspendedAt, back.suspendReason], [null, '']);
  await ok(call('PUT', `/series/${s.seriesId}`, BEN, { name: 'กลับมาแล้ว' }));
  // ลบทั้งเรื่องได้แม้ถูกระงับ
  await ok(call('POST', `/admin/series/${s.seriesId}/suspend`, ADMIN, { reason: 'ทดสอบลบ' }));
  await expect(call('DELETE', `/series/${s.seriesId}`, BEN), 204);
});

test('บัญชีถูกระงับ: ใช้อะไรไม่ได้ แต่ส่งข้อความหาผู้ดูแลได้ · คิวของเขาหยุด', async () => {
  await join(CAT);
  await ok(call('POST', '/me/terms', CAT, ACCEPT));
  const s = await seriesWithChapters(CAT, 'Cat Story', 2);
  await ok(call('POST', `/series/${s.seriesId}/queue`, CAT, {}));
  await ok(call('POST', `/admin/users/${CAT.id}/status`, ADMIN, { status: 'suspended' }));
  const q = await settledQueue(s.seriesId);
  assert.equal(q.queued + q.translating, 0, 'ระงับบัญชีแล้วคิวหยุด');
  await expect(call('GET', '/me', CAT), 403, 'SUSPENDED');
  await expect(call('GET', '/series', CAT), 403, 'SUSPENDED');
  await expect(call('POST', '/feedback', CAT, { kind: 'appeal', message: 'ขอเปิดบัญชีคืน' }), 201);
  assert.ok((await ok(call('GET', '/admin/feedback', ADMIN))).some((f) => f.email === CAT.email && f.message === 'ขอเปิดบัญชีคืน'));
  await ok(call('POST', `/admin/users/${CAT.id}/status`, ADMIN, { status: 'active' }));
  await ok(call('GET', '/series', CAT));
});

test('ลบบัญชี: ต้องพิมพ์ยืนยัน · แอดมินลบตัวเองไม่ได้ · คีย์ลบทันที คิวหยุด · ระหว่างรอ อ่าน/ดาวน์โหลด/ลบเรื่อง/แจ้งเราได้ แก้ไม่ได้ · ยกเลิกได้', async () => {
  const invite = await join(DAN);
  await ok(call('POST', '/me/terms', DAN, ACCEPT));
  const s = await seriesWithChapters(DAN, 'Dan Story', 2);
  const extra = await seriesWithChapters(DAN, 'Dan Extra', 1);
  await ok(call('POST', `/series/${s.seriesId}/queue`, DAN, {}));
  await userKeys.save(DAN.id, 'AIzaSyD-dan-test-key-0000000000000000000');
  assert.equal((await userKeys.keyInfo(DAN.id)).has, true);

  await expect(call('POST', '/me/delete', DAN, {}), 400, 'CONFIRM_REQUIRED');
  await expect(call('POST', '/me/delete', DAN, { confirm: 'delete' }), 400, 'CONFIRM_REQUIRED');
  await expect(call('POST', '/me/delete', ADMIN, { confirm: 'ลบบัญชี' }), 409, 'ADMIN_LOCKED');

  const before = Date.now();
  const { user } = await ok(call('POST', '/me/delete', DAN, { confirm: 'ลบบัญชี' }));
  assert.ok(user.deleteAfter >= before + 7 * DAY && user.deleteAfter <= Date.now() + 7 * DAY);
  assert.equal((await userKeys.keyInfo(DAN.id)).has, false, 'คีย์ลบทันที');
  const q = await settledQueue(s.seriesId);
  assert.equal(q.queued + q.translating, 0, 'คิวถูกยกเลิก');
  // ขอซ้ำ = วันเดิม (ไม่เลื่อนออกไป)
  const again = await ok(call('POST', '/me/delete', DAN, { confirm: 'ลบบัญชี' }));
  assert.equal(again.user.deleteAfter, user.deleteAfter);
  assert.equal((await ok(call('GET', '/me', DAN))).user.deleteAfter, user.deleteAfter);
  assert.ok((await ok(call('GET', '/admin/users', ADMIN))).find((u) => u.id === DAN.id).deleteAfter, 'แอดมินเห็นว่ารอลบ');

  // ระหว่างรอ: อ่าน/ดาวน์โหลด ได้
  await ok(call('GET', '/series', DAN));
  await sql.run("UPDATE chapters SET ai_translation = 'สวัสดี', status = 'done' WHERE id = ?", [s.chapterIds[0]]);
  await ok(call('GET', `/series/${s.seriesId}/book`, DAN));
  await ok(call('GET', `/chapters/${s.chapterIds[0]}`, DAN));
  await ok(call('PUT', `/series/${s.seriesId}/progress`, DAN, { chapterId: s.chapterIds[0], percent: 50 }));
  await expect(call('POST', '/feedback', DAN, { kind: 'contact', message: 'ลบแล้วนะ' }), 201);
  // แก้/แปล/ใส่คีย์ไม่ได้
  for (const [method, url, body] of [
    ['POST', '/series', { name: 'ใหม่' }],
    ['PUT', `/series/${s.seriesId}`, { name: 'แก้' }],
    ['POST', `/series/${s.seriesId}/queue`, {}],
    ['POST', '/translate', { text: 'Hello.' }],
    ['PUT', '/keys/gemini', { key: 'AIzaSyD-x' }],
    ['DELETE', `/chapters/${s.chapterIds[1]}`],
  ]) {
    const r = await expect(call(method, url, DAN, body), 409, 'ACCOUNT_DELETING');
    assert.equal(r.deleteAfter, user.deleteAfter);
  }
  // ลบทั้งเรื่องได้
  await expect(call('DELETE', `/series/${extra.seriesId}`, DAN), 204);
  // ยังไม่ถึงเวลา = ตัวลบไม่แตะ
  assert.deepEqual(await purgeDue(Date.now(), () => {}), []);

  // ยกเลิก → ใช้ได้ตามเดิม (ใส่คีย์ใหม่เอง)
  const cancelled = await ok(call('POST', '/me/delete/cancel', DAN, {}));
  assert.equal(cancelled.user.deleteAfter, null);
  await ok(call('PUT', `/series/${s.seriesId}`, DAN, { name: 'ยังอยู่' }));
  assert.deepEqual(await purgeDue(Date.now() + 30 * DAY, () => {}), [], 'ยกเลิกแล้วไม่ถูกลบ');
  world.dan = { ...s, invite };
});

test('ครบ 7 วัน: ลบข้อมูลทุกตารางของบัญชีนั้น (ไม่แตะของคนอื่น) · ที่นั่งคืน บัตรเดิมใช้ซ้ำไม่ได้ · ผู้ดูแลได้ข้อความเตือนให้ลบบัญชีล็อกอิน · login ใหม่ = ต้องมีบัตรเชิญ', async () => {
  const { seriesId, chapterIds } = world.dan;
  await ok(call('POST', `/series/${seriesId}/glossary`, DAN, { source: 'Dan', target: 'แดน' }));
  await userKeys.save(DAN.id, 'AIzaSyD-dan-test-key-1111111111111111111');
  // แถวของบัญชีนี้ในตารางที่ผูกเจ้าของ (เติมเองให้ครบทุกตาราง)
  const now = Date.now();
  await sql.run("INSERT INTO chapter_flags (chapter_id, paragraph_index, reason, created_at) VALUES (?, 0, 'other', ?)", [chapterIds[0], now]);
  await sql.run("INSERT INTO api_usage (owner_id, model, quota_day, ok, created_at) VALUES (?, 'm', '2026-12-08', 1, ?)", [DAN.id, now]);
  await sql.run("INSERT INTO translation_cache (owner_id, source_text, profile, context_hash, translated_text, model) VALUES (?, 'dan src', 'p', 'h', 'แปล', 'm')", [DAN.id]);
  await sql.run("INSERT INTO model_state (owner_id, model, exhausted_until) VALUES (?, 'm', ?)", [DAN.id, now]);
  const counts = async (id) => ({
    series: Number((await sql.get('SELECT COUNT(*) AS n FROM series WHERE owner_id = ?', [id])).n),
    chapters: Number((await sql.get('SELECT COUNT(*) AS n FROM chapters c JOIN series s ON s.id = c.series_id WHERE s.owner_id = ?', [id])).n),
    keys: Number((await sql.get('SELECT COUNT(*) AS n FROM user_keys WHERE user_id = ?', [id])).n),
    feedback: Number((await sql.get('SELECT COUNT(*) AS n FROM feedback WHERE user_id = ?', [id])).n),
    users: Number((await sql.get('SELECT COUNT(*) AS n FROM users WHERE id = ?', [id])).n),
    usage: Number((await sql.get('SELECT COUNT(*) AS n FROM api_usage WHERE owner_id = ?', [id])).n),
    models: Number((await sql.get('SELECT COUNT(*) AS n FROM model_state WHERE owner_id = ?', [id])).n),
    cache: Number((await sql.get('SELECT COUNT(*) AS n FROM translation_cache WHERE owner_id = ?', [id])).n),
  });
  const benBefore = await counts(BEN.id);
  const totals = async () => ({
    entries: Number((await sql.get('SELECT COUNT(*) AS n FROM glossary_entries')).n),
    flags: Number((await sql.get('SELECT COUNT(*) AS n FROM chapter_flags')).n),
    chapters: Number((await sql.get('SELECT COUNT(*) AS n FROM chapters')).n),
  });
  const totalsBefore = await totals();
  const danBefore = await counts(DAN.id);
  for (const [k, v] of Object.entries(danBefore)) assert.ok(v > 0, `มีข้อมูล ${k} ก่อนลบ`);
  const seatsBefore = (await ok(call('GET', '/admin/summary', ADMIN))).members;

  await ok(call('POST', '/me/delete', DAN, { confirm: 'ลบบัญชี' }));
  const logs = [];
  const purged = await purgeDue(Date.now() + 7 * DAY + 1000, (line) => logs.push(line));
  assert.deepEqual(purged, [DAN.id]);
  assert.ok(!logs.join('\n').includes(DAN.email), 'log ไม่มีอีเมล');
  assert.deepEqual(await counts(DAN.id), { series: 0, chapters: 0, keys: 0, feedback: 0, users: 0, usage: 0, models: 0, cache: 0 });
  assert.deepEqual(await counts(BEN.id), benBefore, 'ของคนอื่นไม่ถูกแตะ');
  const totalsAfter = await totals();
  assert.equal(totalsAfter.chapters, totalsBefore.chapters - danBefore.chapters, 'ตอนหายเฉพาะของบัญชีนี้');
  assert.ok(totalsAfter.entries < totalsBefore.entries && totalsAfter.flags < totalsBefore.flags, 'ศัพท์/แจ้งของเรื่องถูกลบตาม');
  // ที่นั่งคืน · บัตรเดิมยังเป็น "ใช้แล้ว" ไม่กลับมาเปิด
  assert.equal((await ok(call('GET', '/admin/summary', ADMIN))).members, seatsBefore - 1);
  const invite = (await ok(call('GET', '/admin/invites', ADMIN))).find((i) => i.id === world.dan.invite.id);
  assert.equal(invite.state, 'used');
  // ข้อความเตือนผู้ดูแล
  const note = (await ok(call('GET', '/admin/feedback', ADMIN))).find((f) => f.kind === 'account_deleted');
  assert.match(note.message, /dan@example\.com/);
  assert.match(note.message, /Supabase/);
  // login อีกครั้ง (บัญชีล็อกอินยังอยู่) = คนใหม่ ต้องมีบัตรเชิญ · บัตรเดิมใช้ไม่ได้
  const me = await ok(call('GET', '/me', DAN));
  assert.equal(me.user, null);
  await expect(call('POST', '/auth/redeem', DAN, { code: world.dan.invite.code }), 400, 'INVITE_USED');
  // ลบแล้วไม่ลบซ้ำ
  assert.deepEqual(await purgeDue(Date.now() + 30 * DAY, () => {}), []);
});

test('ลบบัญชีที่ถูกระงับ / ระงับระหว่างรอลบ: ครบกำหนดก็ลบได้ · แอดมินไม่ถูกลบแม้มีค่าค้าง', async () => {
  const now = Date.now();
  await sql.run('UPDATE users SET delete_after = ? WHERE id = ?', [now - 1000, CAT.id]);
  await ok(call('POST', `/admin/users/${CAT.id}/status`, ADMIN, { status: 'suspended' }));
  await sql.run('UPDATE users SET delete_after = ? WHERE id = ?', [now - 1000, ADMIN.id]);
  const purged = await purgeDue(now, () => {});
  assert.deepEqual(purged, [CAT.id]);
  assert.ok(await users.getUser(ADMIN.id), 'แอดมินอยู่');
  await sql.run('UPDATE users SET delete_after = NULL WHERE id = ?', [ADMIN.id]);
});

test('ในเครื่อง (ไม่มีล็อกอิน): ใช้ได้โดยไม่ต้องยอมรับข้อตกลง · ยอมรับ/ลบบัญชี/ยกเลิก ตอบ 400', async () => {
  const saved = process.env.SUPABASE_URL;
  delete process.env.SUPABASE_URL;
  try {
    await ok(call('GET', '/series', DAN));
    const me = await ok(call('GET', '/me', DAN));
    assert.equal(me.auth, false);
    await expect(call('POST', '/me/terms', DAN, ACCEPT), 400);
    await expect(call('POST', '/me/delete', DAN, { confirm: 'ลบบัญชี' }), 400);
    await expect(call('POST', '/me/delete/cancel', DAN, {}), 400);
    await expect(call('POST', '/feedback', DAN, { kind: 'bug', message: 'ในเครื่อง' }), 201);
  } finally {
    process.env.SUPABASE_URL = saved;
  }
});

test('รุ่นข้อตกลงในหน้าเว็บตรงกับ server (แก้ข้อความแล้วลืมเปลี่ยนรุ่นฝั่งใดฝั่งหนึ่ง = แดง)', () => {
  const page = fs.readFileSync(path.join(__dirname, '../../client/src/pages/Terms.jsx'), 'utf8');
  const match = page.match(/export const TERMS_VERSION = '([^']+)'/);
  assert.ok(match, 'Terms.jsx ต้องมี TERMS_VERSION');
  assert.equal(match[1], TERMS_VERSION);
});

// ตรวจก่อน 4.8 (9 ธ.ค. 2026): คิวต้องไม่หยิบงานของบัญชีที่ถูกระงับ/รอลบ แม้มีตอนค้างในคิว
// (ช่องโหว่: กดเข้าคิวผ่านด่านไปแล้วพอดีกับที่ถูกระงับ, หรือ restart server แล้วคิวเริ่มทุกบัญชีที่มีตอนค้าง)
test('คิวไม่หยิบงานของบัญชีที่ถูกระงับหรือรอลบ แม้มีตอนค้างในคิว', async () => {
  const EVE = { id: 'eeeeeeee-5555-4555-8555-555555555555', email: 'eve@example.com' };
  await join(EVE);
  await ok(call('POST', '/me/terms', EVE, ACCEPT));
  const s = await seriesWithChapters(EVE, 'Eve Leftover', 1);
  await sql.run("UPDATE chapters SET status = 'queued', queued_at = ? WHERE id = ?", [Date.now(), s.chapterIds[0]]);
  assert.ok((await chapterRepo.queuedOwners()).includes(EVE.id), 'บัญชีปกติ: คิวหยิบได้');
  await sql.run("UPDATE users SET status = 'suspended' WHERE id = ?", [EVE.id]);
  assert.ok(!(await chapterRepo.queuedOwners()).includes(EVE.id), 'ระงับแล้ว: ไม่เริ่มคิว');
  assert.equal(await chapterRepo.nextQueuedSeries(EVE.id), null);
  await sql.run("UPDATE users SET status = 'active', delete_after = ? WHERE id = ?", [Date.now() + 7 * DAY, EVE.id]);
  assert.ok(!(await chapterRepo.queuedOwners()).includes(EVE.id), 'รอลบ: ไม่เริ่มคิว');
  assert.equal(await chapterRepo.nextQueuedSeries(EVE.id), null);
  await sql.run('UPDATE users SET delete_after = NULL WHERE id = ?', [EVE.id]);
  await chapterRepo.dequeueAll(s.seriesId);
});

test('ชื่อเล่น (feedback #3): ตั้ง/แก้/ล้างได้ · ตัดช่องว่าง · ยาวไม่เกิน 40 · ชื่อซ้ำกับคนอื่นได้ · แอดมินเห็นชื่อ', async () => {
  await join(BEN);
  await ok(call('POST', '/me/terms', BEN, ACCEPT));
  await ok(call('POST', '/me/terms', ADMIN, ACCEPT));
  await expect(call('PUT', '/me/name', BEN, { name: 'ก'.repeat(41) }), 400, 'NAME_TOO_LONG');
  await expect(call('PUT', '/me/name', BEN, { name: 42 }), 400, 'BAD_NAME');
  await expect(call('PUT', '/me/name', BEN, { name: 'วัฒน์\u0000' }), 400, 'BAD_NAME');
  const set = await ok(call('PUT', '/me/name', BEN, { name: '  นัก   อ่าน  ' }));
  assert.equal(set.user.name, 'นัก อ่าน');
  assert.equal((await ok(call('GET', '/me', BEN))).user.name, 'นัก อ่าน');
  await ok(call('PUT', '/me/name', ADMIN, { name: 'นัก อ่าน' })); // ซ้ำกันได้
  const list = await ok(call('GET', '/admin/users', ADMIN));
  assert.ok(JSON.stringify(list).includes('นัก อ่าน'));
  assert.equal((await ok(call('PUT', '/me/name', BEN, { name: '' }))).user.name, '');
});
