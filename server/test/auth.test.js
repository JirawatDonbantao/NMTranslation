// ล็อกอิน + บัตรเชิญ (เฟส 4.4) · บัตรผ่านเซ็นด้วยกุญแจที่ test สร้างเอง (แทน Supabase)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const SUPABASE = 'https://test-project.supabase.co';
process.env.SUPABASE_URL = SUPABASE;
process.env.NMT_ADMIN_EMAIL = 'Admin@Example.com';
process.env.NMT_KEY_SECRET = require('node:crypto').randomBytes(32).toString('base64');
const test = require('node:test');
const assert = require('node:assert/strict');
const { SignJWT, generateKeyPair } = require('jose');
const app = require('../index');
const auth = require('../src/services/auth');
const sql = require('./sql');

let server;
let base;
let keys;
let otherKeys;
test.before(async () => {
  keys = await generateKeyPair('ES256');
  otherKeys = await generateKeyPair('ES256');
  auth.useTestKeys(keys.publicKey);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  auth.useTestKeys(null);
  server.close();
});

const ADMIN = { id: '11111111-1111-4111-8111-111111111111', email: 'admin@example.com' };
const AMY = { id: '22222222-2222-4222-8222-222222222222', email: 'amy@example.com' };
const BEN = { id: '33333333-3333-4333-8333-333333333333', email: 'ben@example.com' };

async function token(who, { key = keys.privateKey, exp = '1h', iss = `${SUPABASE}/auth/v1`, extra = {} } = {}) {
  return new SignJWT({ email: who.email, role: 'authenticated', user_metadata: { full_name: 'ชื่อ' }, ...extra })
    .setProtectedHeader({ alg: 'ES256' })
    .setSubject(who.id)
    .setIssuer(iss)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(key);
}
// ข้อตกลง (4.7): test ชุดนี้ไม่ได้ทดสอบเรื่องข้อตกลง → เจอ TERMS_REQUIRED แล้วกดยอมรับให้เองหนึ่งครั้ง (ทดสอบข้อตกลงจริงใน terms.test.js)
async function call(method, url, { as, bearer, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const t = bearer ?? (as ? await token(as) : null);
  if (t) headers.Authorization = `Bearer ${t}`;
  const send = async () => {
    const res = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const first = await send();
  if (first.body?.code !== 'TERMS_REQUIRED') return first;
  await fetch(`${base}/me/terms`, { method: 'POST', headers, body: JSON.stringify({ version: TERMS_VERSION, adult: true, inThailand: true }) });
  return send();
}
const { TERMS_VERSION } = require('../src/services/terms');

test('ไม่มีบัตร / บัตรปลอม / หมดอายุ / ผู้ออกบัตรผิด / บัญชีนิรนาม = 401 · /api/health ไม่ต้องใช้บัตร', async () => {
  assert.equal((await fetch(`${base}/health`)).status, 200);
  const none = await call('GET', '/series');
  assert.deepEqual([none.status, none.body.code], [401, 'AUTH_REQUIRED']);
  assert.equal((await call('GET', '/series', { bearer: await token(ADMIN, { key: otherKeys.privateKey }) })).status, 401);
  assert.equal((await call('GET', '/series', { bearer: 'not.a.jwt' })).status, 401);
  const old = await call('GET', '/series', { bearer: await token(ADMIN, { exp: Math.floor(Date.now() / 1000) - 120 }) });
  assert.deepEqual([old.status, old.body.code], [401, 'AUTH_EXPIRED']);
  assert.equal((await call('GET', '/series', { bearer: await token(ADMIN, { iss: 'https://evil.supabase.co/auth/v1' }) })).status, 401);
  assert.equal((await call('GET', '/series', { bearer: await token(ADMIN, { extra: { is_anonymous: true } }) })).status, 401);
  // เอาลายเซ็นของแอดมินมาแปะกับเนื้อบัตรของคนอื่น = ลายเซ็นไม่ตรง
  const [head, , signature] = (await token(ADMIN)).split('.');
  const [, otherBody] = (await token(BEN)).split('.');
  assert.equal((await call('GET', '/series', { bearer: `${head}.${otherBody}.${signature}` })).status, 401);
});

test('อีเมลแอดมิน login ครั้งแรก = แอดมิน (ไม่ต้องใช้บัตร) · ข้อมูลที่สร้างเป็นของบัญชีนั้น', async () => {
  const me = await call('GET', '/me', { as: ADMIN });
  assert.equal(me.status, 200);
  assert.deepEqual([me.body.auth, me.body.user.role, me.body.user.id], [true, 'admin', ADMIN.id]);
  const series = await call('POST', '/series', { as: ADMIN, body: { name: 'เรื่องของแอดมิน' } });
  assert.equal(series.status, 201);
  assert.equal((await sql.get('SELECT owner_id FROM series WHERE id = ?', [series.body.id])).owner_id, ADMIN.id);
});

test('login แล้วแต่ไม่มีบัตรเชิญ = เห็นแค่ /me · ใช้งานอื่นไม่ได้', async () => {
  const me = await call('GET', '/me', { as: AMY });
  assert.deepEqual([me.status, me.body.user, me.body.email], [200, null, AMY.email]);
  const list = await call('GET', '/series', { as: AMY });
  assert.deepEqual([list.status, list.body.code], [403, 'NEEDS_INVITE']);
  assert.equal((await call('POST', '/series', { as: AMY, body: { name: 'แอบสร้าง' } })).status, 403);
  assert.equal((await call('GET', '/admin/invites', { as: AMY })).status, 403);
});

test('บัตรเชิญ: ใช้ได้ครั้งเดียว · ผิด/ยกเลิก/หมดอายุ บอกเหตุผล · สมาชิกไม่เห็นเรื่องของแอดมิน', async () => {
  const invite = await call('POST', '/admin/invites', { as: ADMIN, body: { label: 'เอมี่' } });
  assert.equal(invite.status, 201);
  assert.ok(invite.body.code.length >= 20);
  assert.equal((await sql.get('SELECT COUNT(*) AS n FROM invites WHERE code_hash = ?', [invite.body.code])).n, 0, 'ไม่เก็บรหัสเต็ม');

  assert.equal((await call('POST', '/auth/redeem', { as: AMY, body: { code: 'ผิดๆๆๆๆๆๆๆๆๆๆ' } })).body.code, 'INVITE_INVALID');
  const ok = await call('POST', '/auth/redeem', { as: AMY, body: { code: invite.body.code } });
  assert.deepEqual([ok.status, ok.body.user.role, ok.body.user.email], [200, 'member', AMY.email]);
  assert.equal((await call('POST', '/auth/redeem', { as: AMY, body: { code: invite.body.code } })).status, 200, 'สมาชิกแล้วกดซ้ำได้');
  assert.equal((await call('POST', '/auth/redeem', { as: BEN, body: { code: invite.body.code } })).body.code, 'INVITE_USED');

  const list = await call('GET', '/series', { as: AMY });
  assert.deepEqual([list.status, list.body.length], [200, 0]);
  const mine = await call('POST', '/series', { as: AMY, body: { name: 'เรื่องของเอมี่' } });
  assert.equal((await sql.get('SELECT owner_id FROM series WHERE id = ?', [mine.body.id])).owner_id, AMY.id);
  assert.deepEqual((await call('GET', '/series', { as: ADMIN })).body.map((s) => s.name), ['เรื่องของแอดมิน']);

  const revoked = await call('POST', '/admin/invites', { as: ADMIN });
  assert.equal((await call('DELETE', `/admin/invites/${revoked.body.id}`, { as: ADMIN })).status, 200);
  assert.equal((await call('POST', '/auth/redeem', { as: BEN, body: { code: revoked.body.code } })).body.code, 'INVITE_REVOKED');
  const expired = await call('POST', '/admin/invites', { as: ADMIN });
  await sql.run('UPDATE invites SET expires_at = ? WHERE id = ?', [Date.now() - 1000, expired.body.id]);
  assert.equal((await call('POST', '/auth/redeem', { as: BEN, body: { code: expired.body.code } })).body.code, 'INVITE_EXPIRED');

  const states = Object.fromEntries((await call('GET', '/admin/invites', { as: ADMIN })).body.map((i) => [i.id, i.state]));
  assert.deepEqual([states[invite.body.id], states[revoked.body.id], states[expired.body.id]], ['used', 'revoked', 'expired']);
});

test('สองคนใช้บัตรใบเดียวพร้อมกัน = ได้คนเดียว', async () => {
  const invite = await call('POST', '/admin/invites', { as: ADMIN });
  const racers = [1, 2, 3, 4].map((n) => ({ id: `4444444${n}-0000-4000-8000-00000000000${n}`, email: `race${n}@example.com` }));
  const results = await Promise.all(racers.map((who) => call('POST', '/auth/redeem', { as: who, body: { code: invite.body.code } })));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.ok(results.filter((r) => r.status !== 200).every((r) => r.body.code === 'INVITE_USED'));
});

test('หน้าผู้ดูแลบอก IP ที่ server เห็น + จำนวนชั้นใน X-Forwarded-For (ไว้เช็ก IP หลัง Render · 4.9 ค1)', async () => {
  const summary = (await call('GET', '/admin/summary', { as: ADMIN })).body;
  assert.equal(typeof summary.network?.ip, 'string');
  assert.ok(summary.network.ip.length > 0);
  assert.equal(summary.network.forwardedHops, 0, 'ในเครื่องไม่มีตัวกลาง');
  assert.equal(summary.network.trustProxy, false);
});

test('ที่นั่งเต็ม 10 (ไม่นับแอดมิน) สร้างบัตรไม่ได้ · ยกเลิกบัตร/ระงับ = คืนที่ · เปิดคืนตอนเต็มไม่ได้', async () => {
  const summary = (await call('GET', '/admin/summary', { as: ADMIN })).body;
  assert.equal(summary.max, 10);
  const open = [];
  for (let i = summary.used; i < 10; i += 1) open.push((await call('POST', '/admin/invites', { as: ADMIN })).body);
  const full = await call('POST', '/admin/invites', { as: ADMIN });
  assert.deepEqual([full.status, full.body.code], [409, 'SEATS_FULL']);
  assert.equal((await call('DELETE', `/admin/invites/${open[0].id}`, { as: ADMIN })).status, 200);
  const again = await call('POST', '/admin/invites', { as: ADMIN });
  assert.equal(again.status, 201);

  // ระงับเอมี่ → คืนที่ → สร้างบัตรได้อีกใบ → เต็ม → เปิดเอมี่คืนไม่ได้
  assert.equal((await call('POST', `/admin/users/${AMY.id}/status`, { as: ADMIN, body: { status: 'suspended' } })).body.status, 'suspended');
  const blocked = await call('GET', '/series', { as: AMY });
  assert.deepEqual([blocked.status, blocked.body.code], [403, 'SUSPENDED']);
  assert.equal((await call('POST', '/admin/invites', { as: ADMIN })).status, 201);
  const reopen = await call('POST', `/admin/users/${AMY.id}/status`, { as: ADMIN, body: { status: 'active' } });
  assert.deepEqual([reopen.status, reopen.body.code], [409, 'SEATS_FULL']);
  for (const invite of (await call('GET', '/admin/invites', { as: ADMIN })).body.filter((i) => i.state === 'open')) {
    await call('DELETE', `/admin/invites/${invite.id}`, { as: ADMIN });
  }
  assert.equal((await call('POST', `/admin/users/${AMY.id}/status`, { as: ADMIN, body: { status: 'active' } })).body.status, 'active');
  assert.equal((await call('GET', '/series', { as: AMY })).status, 200);
});

test('หน้าแอดมิน: สมาชิกเข้าไม่ได้ (ไม่พบ) · ระงับแอดมินไม่ได้ · รายชื่อมีแค่จำนวน ไม่มีเนื้อหา', async () => {
  assert.equal((await call('GET', '/admin/users', { as: AMY })).status, 404);
  assert.equal((await call('POST', '/admin/invites', { as: AMY })).status, 404);
  assert.equal((await call('POST', `/admin/users/${ADMIN.id}/status`, { as: ADMIN, body: { status: 'suspended' } })).body.code, 'ADMIN_LOCKED');
  const people = (await call('GET', '/admin/users', { as: ADMIN })).body;
  assert.ok(!people.some((p) => p.id === 'local'));
  const amy = people.find((p) => p.id === AMY.id);
  assert.deepEqual(Object.keys(amy).sort(), ['chapterCount', 'createdAt', 'deleteAfter', 'email', 'id', 'name', 'requests30d', 'role', 'seriesCount', 'status']);
  assert.equal(amy.seriesCount, 1);
});

test('อีเมลแอดมินได้สิทธิ์ครั้งเดียว: มีแอดมินแล้ว บัญชีอื่นที่ใช้อีเมลเดียวกันไม่ได้เป็นแอดมิน', async () => {
  const copycat = { id: '55555555-5555-4555-8555-555555555555', email: 'admin@example.com' };
  const me = await call('GET', '/me', { as: copycat });
  assert.deepEqual([me.status, me.body.user], [200, null]);
  assert.equal((await call('GET', '/admin/users', { as: copycat })).status, 403);
  assert.equal(await sql.get('SELECT id FROM users WHERE id = ?', [copycat.id]), undefined);
});

test('ดึงกุญแจจาก Supabase ไม่ได้ชั่วคราว = 503 (ไม่ไล่ผู้ใช้ออก) · บัตรที่ไม่ใช่ของผู้ใช้ (role อื่น) = 401', async () => {
  auth.useTestKeys(async () => {
    throw new TypeError('fetch failed');
  });
  try {
    const res = await call('GET', '/series', { as: ADMIN });
    assert.deepEqual([res.status, res.body.code], [503, 'AUTH_UNAVAILABLE']);
  } finally {
    auth.useTestKeys(keys.publicKey);
  }
  const service = await call('GET', '/series', { bearer: await token(ADMIN, { extra: { role: 'service_role' } }) });
  assert.equal(service.status, 401);
});

test('บนเว็บแต่ไม่ได้ตั้ง SUPABASE_URL = ไม่ให้ใช้ (503) แทนที่จะเปิดโล่ง', async () => {
  delete process.env.SUPABASE_URL;
  process.env.RENDER = 'true';
  try {
    const res = await call('GET', '/series');
    assert.deepEqual([res.status, res.body.code], [503, 'AUTH_NOT_CONFIGURED']);
  } finally {
    process.env.SUPABASE_URL = SUPABASE;
    delete process.env.RENDER;
  }
});
