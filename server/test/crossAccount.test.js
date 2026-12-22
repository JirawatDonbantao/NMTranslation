// กันข้ามบัญชี (เฟส 4.6) · ไล่ยิง "ทุกเส้นทาง" ของ server ด้วยบัญชีอื่น ต้องได้ 404 และข้อมูลเจ้าของไม่เปลี่ยน
// - รายการเส้นทางอ่านจากตัว Express เอง: เพิ่มเส้นทางใหม่แล้วไม่ได้จัดกลุ่มในไฟล์นี้ = test นี้ไม่ผ่าน (CI แดง)
// - เลขที่ส่งใน body (seriesId ของแปลด่วน, otherId, chapterIds, chapterId ของตำแหน่งอ่าน) ก็ต้องไม่หลุด
// - ขีดจำกัดความถี่ / พื้นที่ / หัวความปลอดภัย / ปิดดึงลิงก์บนเว็บ
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const SUPABASE = 'https://test-project.supabase.co';
process.env.SUPABASE_URL = SUPABASE;
process.env.NMT_ADMIN_EMAIL = 'admin@example.com';
process.env.NMT_KEY_SECRET = require('node:crypto').randomBytes(32).toString('base64');
process.env.NMT_RATE_LIMIT = '0'; // ปิดในชุดนี้ (ทดสอบเองข้างล่าง)
process.env.NMT_SPACE_LIMIT_MB = '0';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SignJWT, generateKeyPair } = require('jose');
const app = require('../index');
const auth = require('../src/services/auth');
const { resetRateLimit } = require('../src/middleware/limits');
const { usedBytes } = require('../src/services/space');
const { runAs } = require('../src/services/owner');
const seriesRepo = require('../src/db/glossaryRepo');
const chapterRepo = require('../src/db/chapterRepo');
const { linkImportEnabled } = require('../src/services/linkImport');
const sql = require('./sql');

const ADMIN = { id: 'aaaaaaaa-1111-4111-8111-111111111111', email: 'admin@example.com' };
const BEN = { id: 'bbbbbbbb-2222-4222-8222-222222222222', email: 'ben@example.com' };
const CAT = { id: 'cccccccc-3333-4333-8333-333333333333', email: 'cat@example.com' };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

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
test.after(() => {
  auth.useTestKeys(null);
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
// ข้อตกลง (4.7): test ชุดนี้ไม่ได้ทดสอบเรื่องข้อตกลง → เจอ TERMS_REQUIRED แล้วกดยอมรับให้เองหนึ่งครั้ง (ทดสอบข้อตกลงจริงใน terms.test.js)
const { TERMS_VERSION } = require('../src/services/terms');
async function call(method, url, as, body) {
  const headers = { Authorization: `Bearer ${await token(as)}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 403 && (await res.clone().json().catch(() => null))?.code === 'TERMS_REQUIRED') {
    await fetch(`${base}/me/terms`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: TERMS_VERSION, adult: true, inThailand: true }),
    });
    res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}
const ok = async (promise) => {
  const r = await promise;
  assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};

// ของครบทุกชนิดของบัญชีหนึ่ง: เรื่อง + ปก, ตอนที่มีคำแปล + รายการแจ้ง, ตอนในถัง, ตัวละคร + รูป
async function makeWorld(who, name) {
  const series = await ok(call('POST', '/series', who, { name }));
  const text = (n) => `Chapter ${n}: ${name}\n\nHello ${name} ${n}.\n\n"Who are you?" she asked.\n\nThe end.`;
  const { added } = await ok(call('POST', `/series/${series.id}/chapters`, who, { items: [1, 2, 3].map((n) => ({ text: text(n) })) }));
  const [chapter, untranslated, trashed] = added;
  await ok(call('PUT', `/chapters/${chapter.id}/translation`, who, { text: `บทที่ 1: ${name}\n\nสวัสดี ${name}\n\n“เธอเป็นใคร” เธอถาม\n\nจบ` }));
  const flag = await ok(call('POST', `/chapters/${chapter.id}/flags`, who, { paragraphIndex: 1, reason: 'other', note: 'ลอง' }));
  await ok(call('DELETE', `/chapters/${trashed.id}`, who));
  const entry = await ok(call('POST', `/series/${series.id}/glossary`, who, { source: `Hero${name}`, target: `ฮีโร่${name}`, kind: 'character' }));
  await ok(call('PUT', `/glossary/${entry.id}/image`, who, { dataUrl: PNG }));
  await ok(call('PUT', `/series/${series.id}/cover`, who, { dataUrl: PNG }));
  return { seriesId: series.id, chapterId: chapter.id, untranslatedId: untranslated.id, trashedId: trashed.id, flagId: flag.id, entryId: entry.id };
}

// ภาพรวมข้อมูลทั้งหมดของบัญชี (เทียบก่อน/หลังโดนยิง)
async function snapshot(owner) {
  const mine = 'SELECT id FROM series WHERE owner_id = ?';
  return {
    series: await sql.all('SELECT id, name, style_note, synopsis, genres, style_rules, cover_type, last_read_chapter_id FROM series WHERE owner_id = ? ORDER BY id', [owner]),
    chapters: await sql.all(
      `SELECT id, title, title_th, number, status, error, ai_translation, edited_translation, summary, deleted_at, queued_at, manual, partial_translation, read_at, position
       FROM chapters WHERE series_id IN (${mine}) ORDER BY id`,
      [owner]
    ),
    glossary: await sql.all(`SELECT id, source, target, kind, note, avoid, profile, status FROM glossary_entries WHERE series_id IN (${mine}) ORDER BY id`, [owner]),
    images: await sql.all(`SELECT entry_id, type, updated_at FROM character_images WHERE entry_id IN (SELECT id FROM glossary_entries WHERE series_id IN (${mine})) ORDER BY entry_id`, [owner]),
    flags: await sql.all(`SELECT id, chapter_id, paragraph_index, resolved_at FROM chapter_flags WHERE chapter_id IN (SELECT id FROM chapters WHERE series_id IN (${mine})) ORDER BY id`, [owner]),
  };
}

// ---------- รายการเส้นทางทั้งหมด (อ่านจาก Express) ----------
function listRoutes() {
  const routes = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) routes.push(`${method.toUpperCase()} ${layer.route.path}`);
      } else if (layer.handle?.stack) walk(layer.handle.stack);
    }
  };
  walk(app.router.stack);
  return [...new Set(routes.map((r) => r.replace(' /api/', ' /')))];
}

// เส้นทางที่ไม่มีเลขของในที่อยู่: ทุกเส้นต้องอยู่ในรายการนี้พร้อมเหตุผลว่าทำไมไม่รั่ว (มีเส้นใหม่ = ต้องมาจัดกลุ่มที่นี่)
const NO_ID = {
  'GET /health': 'ไม่บอกข้อมูลใคร',
  'GET /me': 'ข้อมูลบัญชีตัวเองจากบัตรผ่าน',
  'POST /auth/redeem': 'ใช้บัตรเชิญ ผูกกับบัตรผ่านของคนที่กด',
  'GET /admin/summary': 'แอดมินเท่านั้น (ทดสอบข้างล่าง: สมาชิกได้ 404)',
  'GET /admin/invites': 'แอดมินเท่านั้น',
  'POST /admin/invites': 'แอดมินเท่านั้น',
  'GET /admin/users': 'แอดมินเท่านั้น',
  'GET /keys/gemini': 'คีย์ของตัวเอง (userKeys ใช้ currentOwner)',
  'PUT /keys/gemini': 'คีย์ของตัวเอง',
  'POST /keys/gemini/test': 'คีย์ของตัวเอง',
  'DELETE /keys/gemini': 'คีย์ของตัวเอง',
  'GET /series': 'ห้องสมุดกรองตามเจ้าของ (ทดสอบข้างล่าง)',
  'POST /series': 'สร้างเป็นของตัวเอง',
  'POST /translate': 'seriesId ใน body ผ่าน getSeries ที่กรองตามเจ้าของ (ทดสอบข้างล่าง)',
  'POST /translate/stream': 'เหมือน /translate (ทดสอบข้างล่าง)',
  'GET /quota': 'โควตาของตัวเอง (usageRepo ใช้ currentOwner)',
  'GET /features': 'ค่าตั้งของ server ไม่มีข้อมูลใคร',
  'POST /me/terms': 'ยอมรับข้อตกลงของบัญชีตัวเอง (req.user)',
  'PUT /me/name': 'ตั้งชื่อเล่นของบัญชีตัวเอง (req.user)',
  'POST /me/delete': 'ขอลบบัญชีตัวเอง (req.user)',
  'POST /me/delete/cancel': 'ยกเลิกการลบบัญชีตัวเอง',
  'POST /feedback': 'ส่งในนามตัวเอง · seriesId ของคนอื่นถูกทิ้ง (ทดสอบใน terms.test.js)',
  'GET /admin/feedback': 'แอดมินเท่านั้น',
  'GET /admin/series': 'แอดมินเท่านั้น (ชื่อเรื่อง ไม่มีเนื้อหา)',
};
// เส้นทางแอดมินที่มีเลขในที่อยู่ (เลขบัตรเชิญ/ผู้ใช้ ไม่ใช่ของในเรื่อง) · สมาชิกยิงแล้วต้อง 404
const ADMIN_ONLY = [
  'DELETE /admin/invites/:id',
  'POST /admin/users/:id/status',
  'POST /admin/feedback/:id/resolve',
  'POST /admin/series/:id/suspend',
  'POST /admin/series/:id/unsuspend',
];
// ตอนในถังขยะ: ใช้เลขตอนที่อยู่ในถัง
const TRASH = new Set(['POST /chapters/:id/restore', 'DELETE /chapters/:id/permanent']);

function fill(route, w) {
  const [method, path] = route.split(' ');
  const kind = path.split('/')[1];
  const chapterId = TRASH.has(route) ? w.trashedId : w.chapterId;
  const id = { series: w.seriesId, chapters: chapterId, flags: w.flagId }[kind];
  return { method, url: path.replace(':entryId', w.entryId).replace(':id', id).replace(':index', '1') };
}

let world;
test('เตรียม: แอดมิน + สมาชิก (บัตรเชิญ) ต่างคนต่างมีของครบทุกชนิด', async () => {
  await ok(call('GET', '/me', ADMIN));
  const invite = await ok(call('POST', '/admin/invites', ADMIN, { label: 'เบน' }));
  await ok(call('POST', '/auth/redeem', BEN, { code: invite.code }));
  world = { admin: await makeWorld(ADMIN, 'Alpha'), ben: await makeWorld(BEN, 'Beta') };
  assert.notEqual(world.admin.seriesId, world.ben.seriesId);
});

test('ทุกเส้นทางถูกจัดกลุ่มแล้ว (เพิ่มเส้นทางใหม่ต้องมาเพิ่มใน test นี้)', () => {
  const unknown = listRoutes().filter((r) => {
    if (NO_ID[r] || ADMIN_ONLY.includes(r)) return false;
    return !/^[A-Z]+ \/(series|chapters|flags|glossary)\/:(id|entryId)(\/|$)/.test(r);
  });
  assert.deepEqual(unknown, [], 'เส้นทางใหม่ที่ยังไม่ได้ตรวจเรื่องข้ามบัญชี');
  // รายการในไฟล์นี้ต้องยังมีอยู่จริง (ลบเส้นทางแล้วลืมเอาออก = เตือน)
  const all = new Set(listRoutes());
  for (const r of [...Object.keys(NO_ID), ...ADMIN_ONLY]) assert.ok(all.has(r), `ไม่มีเส้นทาง ${r} แล้ว`);
});

const OWNED = () => listRoutes().filter((r) => /^[A-Z]+ \/(series|chapters|flags|glossary)\/:(id|entryId)(\/|$)/.test(r));

for (const [attacker, victim, label] of [
  [BEN, 'admin', 'สมาชิกยิงของแอดมิน'],
  [ADMIN, 'ben', 'แอดมินยิงของสมาชิก (แอดมินก็ไม่เห็นของคนอื่น)'],
]) {
  test(`${label}: ทุกเส้นทาง × ทุก method = 404 และข้อมูลเจ้าของไม่เปลี่ยนเลย`, async () => {
    const owner = victim === 'admin' ? ADMIN.id : BEN.id;
    const before = await snapshot(owner);
    // ลบไว้ท้ายสุด: ถ้ามีเส้นไหนลบของเจ้าของได้ เส้นที่ยิงต่อจากนั้นจะได้ 404 เพราะของหายแล้ว (ไม่ใช่เพราะกันได้) · ลบเรื่องท้ายสุดจริงๆ
    const rank = (r) => (r === 'DELETE /series/:id' ? 2 : r.startsWith('DELETE ') ? 1 : 0);
    const routes = OWNED().sort((a, b) => rank(a) - rank(b));
    assert.ok(routes.length >= 66, `เส้นทางที่มีเลขของน้อยกว่าวันที่เขียน test (66): ${routes.length}`);
    const leaks = [];
    for (const route of routes) {
      const { method, url } = fill(route, world[victim]);
      // body ที่ "ดูถูกต้อง" ที่สุด กันกรณี route ตรวจ body ก่อนตรวจเจ้าของ
      const body = method === 'GET' ? undefined : { text: 'แฮ็ก', name: 'แฮ็ก', target: 'แฮ็ก', dataUrl: PNG, items: [{ text: 'Chapter 9: X\n\nY.' }], chapterIds: [world[victim].untranslatedId], otherId: world[victim].entryId, before: 1, paragraphIndex: 1, reason: 'other', from: 'Hello', to: 'Bye', ids: [world[victim].entryId], number: 5, status: 'suspended', source: 'X', kind: 'term', rules: [] };
      const r = await call(method, url, attacker, body);
      if (r.status !== 404) leaks.push(`${route} → ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
    }
    if (leaks.length) console.log([`รั่ว ${leaks.length} จาก ${routes.length} เส้นทาง:`, ...leaks].join('\n'));
    assert.deepEqual(leaks, []);
    assert.deepEqual(await snapshot(owner), before, 'ข้อมูลของเจ้าของเปลี่ยน');
  });
}

test('ตัวควบคุม: เจ้าของเองเรียกเส้นทางอ่านด้วยเลขเดียวกันได้ (test ข้างบนไม่ได้ 404 เพราะเลขผิด)', async () => {
  for (const route of OWNED().filter((r) => r.startsWith('GET '))) {
    const { url } = fill(route, world.ben);
    const r = await call('GET', url, BEN);
    assert.notEqual(r.status, 404, `${route} เจ้าของเองได้ 404`);
    assert.ok(r.status < 500, `${route} → ${r.status}`);
  }
});

test('เลขในที่อยู่ผิดรูป / ไม่มีอยู่ / ใหญ่เกิน = 404 (ไม่ใช่ 500)', async () => {
  for (const url of ['/series/abc', '/series/0', '/series/-1', '/chapters/1e3', '/chapters/1.5', '/chapters/99999999999999999999', '/flags/999999', '/glossary/0x10', '/glossary/999999/usage', '/series/%20']) {
    assert.equal((await call('GET', url, BEN)).status, 404, url);
  }
});

test('สมาชิกเรียกเส้นทางแอดมิน = 404 (ไม่บอกว่ามีหน้านี้)', async () => {
  for (const route of [...Object.keys(NO_ID).filter((r) => r.includes('/admin/')), ...ADMIN_ONLY]) {
    const [method, path] = route.split(' ');
    assert.equal((await call(method, path.replace(':id', ADMIN.id), BEN, method === 'GET' ? undefined : { status: 'suspended' })).status, 404, route);
  }
  assert.equal((await sql.get('SELECT status FROM users WHERE id = ?', [ADMIN.id])).status, 'active');
});

test('เลขของคนอื่นที่ส่งมาใน body ไม่หลุด', async () => {
  const before = await snapshot(ADMIN.id);
  // แปลด่วนโดยอ้างเรื่องของแอดมิน = ไม่พบเรื่อง (เดิมจะใช้คลังศัพท์และบันทึกตอนลงเรื่องของแอดมิน)
  for (const path of ['/translate', '/translate/stream']) {
    const r = await call('POST', path, BEN, { text: 'Hello.', profile: 'novel', seriesId: world.admin.seriesId });
    assert.equal(r.status, 400, path);
    assert.match(JSON.stringify(r.data), /ไม่พบเรื่อง/);
  }
  // ตำแหน่งที่อ่านของเรื่องตัวเอง แต่ชี้ตอนของแอดมิน
  assert.equal((await call('PUT', `/series/${world.ben.seriesId}/progress`, BEN, { chapterId: world.admin.chapterId, percent: 1 })).status, 400);
  // รวมตัวละคร / ไม่ใช่คนเดียวกัน กับตัวละครของแอดมิน
  assert.equal((await call('POST', `/glossary/${world.ben.entryId}/merge`, BEN, { otherId: world.admin.entryId })).status, 400);
  assert.equal((await call('POST', `/glossary/${world.ben.entryId}/not-same`, BEN, { otherId: world.admin.entryId })).status, 400);
  // คิว / ประมาณคำขอ ด้วยเลขตอนของแอดมิน = ไม่มีตอนไหนเข้า
  const queued = await ok(call('POST', `/series/${world.ben.seriesId}/queue`, BEN, { chapterIds: [world.admin.untranslatedId] }));
  assert.equal(queued.added, 0);
  const estimate = await ok(call('POST', `/series/${world.ben.seriesId}/queue/estimate`, BEN, { chapterIds: [world.admin.untranslatedId] }));
  assert.deepEqual(estimate.eligible, []);
  // ส่งออกช่วงบทโดยอ้างเลขตอนของแอดมิน = ไม่มีเนื้อหาของแอดมินหลุดมา
  const book = await call('GET', `/series/${world.ben.seriesId}/book?from=${world.admin.chapterId}&to=${world.admin.chapterId}`, BEN);
  assert.doesNotMatch(JSON.stringify(book.data), /Alpha/);
  // สำรวจตัวละครด้วยเลขตัวละครของแอดมิน
  const survey = await call('POST', `/series/${world.ben.seriesId}/characters/survey`, BEN, { ids: [world.admin.entryId] });
  assert.doesNotMatch(JSON.stringify(survey.data), /HeroAlpha/);
  assert.deepEqual(await snapshot(ADMIN.id), before);
});

test('ห้องสมุด / โควตา / ตัวดึงข้อมูลในฐานข้อมูล เห็นเฉพาะของตัวเอง', async () => {
  const ids = (await ok(call('GET', '/series', BEN))).map((s) => s.id);
  assert.deepEqual(ids, [world.ben.seriesId]);
  const w = world.admin;
  await runAs(BEN.id, async () => {
    assert.equal(await seriesRepo.getSeries(w.seriesId), null);
    assert.equal(await seriesRepo.getCover(w.seriesId), null);
    assert.equal(await seriesRepo.getEntry(w.entryId), null);
    assert.equal(await seriesRepo.getImage(w.entryId), null);
    assert.equal(await chapterRepo.getChapter(w.chapterId), null);
    assert.equal(await chapterRepo.getChapterRow(w.chapterId), null);
    assert.equal(await chapterRepo.restoreChapter(w.trashedId), null);
    assert.equal(await chapterRepo.purgeChapter(w.trashedId), false);
  });
  await runAs(ADMIN.id, async () => {
    assert.equal((await seriesRepo.getSeries(w.seriesId)).id, w.seriesId);
    assert.ok(await seriesRepo.getImage(w.entryId));
  });
});

test('หัวความปลอดภัย: ทุกคำตอบ nosniff + CSP + ไม่แคชสาธารณะ · รูปส่วนตัวไม่เป็น public', async () => {
  for (const url of ['/health', `/series/${world.ben.seriesId}/cover`, `/glossary/${world.ben.entryId}/image`, `/series/${world.ben.seriesId}`, '/series/999999']) {
    const r = await call('GET', url, BEN);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', url);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'/, url);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/, url);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', url);
    assert.equal(r.headers.get('x-powered-by'), null, url);
    assert.match(r.headers.get('cache-control'), /private/, url);
    assert.doesNotMatch(r.headers.get('cache-control'), /public/, url);
  }
});

test('ความถี่: เกินกำหนดต่อนาที = 429 + Retry-After · นับแยกบัญชี · ล้างแล้วใช้ต่อได้', async () => {
  process.env.NMT_RATE_LIMIT = '5';
  resetRateLimit();
  try {
    for (let i = 0; i < 5; i++) assert.equal((await call('GET', '/me', BEN)).status, 200);
    const blocked = await call('GET', '/series', BEN);
    assert.deepEqual([blocked.status, blocked.data.code], [429, 'RATE_LIMITED']);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.equal((await call('GET', '/me', ADMIN)).status, 200, 'อีกบัญชีไม่โดนด้วย');
    resetRateLimit();
    assert.equal((await call('GET', '/me', BEN)).status, 200);
  } finally {
    process.env.NMT_RATE_LIMIT = '0';
    resetRateLimit();
  }
});

test('พื้นที่: นับเป็นไบต์จริง (ไทย 3 ไบต์/ตัว) รวมรูปและตอนในถัง · ไม่นับของคนอื่น', async () => {
  await ok(call('GET', '/me', CAT)); // ยังไม่เป็นสมาชิก ไม่มีของ
  assert.equal(await usedBytes(CAT.id), 0);
  const before = await usedBytes(BEN.id);
  const series = await ok(call('POST', '/series', BEN, { name: 'นับพื้นที่' }));
  const afterSeries = await usedBytes(BEN.id);
  assert.equal(afterSeries - before, Buffer.byteLength('นับพื้นที่'));
  const text = 'Chapter 1: Bytes\n\nกขค';
  const { added } = await ok(call('POST', `/series/${series.id}/chapters`, BEN, { items: [{ text }] }));
  const row = await sql.get('SELECT source_text, title FROM chapters WHERE id = ?', [added[0].id]);
  assert.equal((await usedBytes(BEN.id)) - afterSeries, Buffer.byteLength(row.source_text) + Buffer.byteLength(row.title));
  const adminUsed = await usedBytes(ADMIN.id);
  assert.ok(adminUsed > 0);
  await ok(call('DELETE', `/series/${series.id}`, BEN));
  assert.equal(await usedBytes(BEN.id), before);
  assert.equal(await usedBytes(ADMIN.id), adminUsed);
});

test('พื้นที่เต็ม: สมาชิกเพิ่ม/แก้ไม่ได้ (413) แต่อ่านและลบได้ · แอดมินไม่จำกัด · คำขอเดียวใหญ่เกินที่เหลือก็ไม่รับ', async () => {
  const used = await usedBytes(BEN.id);
  process.env.NMT_SPACE_LIMIT_MB = String((used + 2000) / 1024 / 1024);
  try {
    const big = await call('POST', `/series/${world.ben.seriesId}/chapters`, BEN, { items: [{ text: `Chapter 7: Big\n\n${'ก'.repeat(5000)}` }] });
    assert.deepEqual([big.status, big.data.code], [413, 'SPACE_FULL']);
    assert.match(big.data.error, /เกินที่เหลือ/);
    const small = await call('PUT', `/series/${world.ben.seriesId}`, BEN, { name: 'Beta' });
    assert.equal(small.status, 200, 'ยังไม่เต็ม แก้เล็กๆ ได้');
    process.env.NMT_SPACE_LIMIT_MB = String(used / 2 / 1024 / 1024);
    const full = await call('PUT', `/chapters/${world.ben.chapterId}/translation`, BEN, { text: 'บทที่ 1\n\nก\n\nข\n\nค' });
    assert.deepEqual([full.status, full.data.code], [413, 'SPACE_FULL']);
    assert.match(full.data.error, /พื้นที่เต็ม/);
    assert.equal((await call('GET', `/chapters/${world.ben.chapterId}`, BEN)).status, 200, 'อ่านได้');
    assert.equal((await call('GET', '/keys/gemini', BEN)).status, 200);
    // อ่านต่อได้: จำตำแหน่งที่อ่าน / ปิดรายการแจ้ง / ประมาณคำขอ ไม่เพิ่มข้อมูล จึงไม่ถูกบล็อก
    assert.equal((await call('PUT', `/series/${world.ben.seriesId}/progress`, BEN, { chapterId: world.ben.chapterId, percent: 0.5 })).status, 200);
    assert.equal((await call('POST', `/flags/${world.ben.flagId}/resolve`, BEN)).status, 200);
    assert.equal((await call('POST', `/series/${world.ben.seriesId}/queue/estimate`, BEN, { chapterIds: [world.ben.untranslatedId] })).status, 200);
    assert.equal((await call('POST', `/series/${world.ben.seriesId}/queue`, BEN, {})).status, 413, 'สั่งแปลเพิ่ม = เพิ่มข้อมูล');
    assert.equal((await call('DELETE', `/chapters/${world.ben.untranslatedId}`, BEN)).status, 204, 'ลบได้');
    assert.equal((await call('POST', `/chapters/${world.ben.untranslatedId}/restore`, BEN)).status, 413, 'กู้คืนเป็นการเขียน = รอให้มีที่ก่อน');
    assert.equal((await call('POST', '/series', ADMIN, { name: 'แอดมินไม่จำกัด' })).status, 201);
  } finally {
    process.env.NMT_SPACE_LIMIT_MB = '0';
  }
  await ok(call('POST', `/chapters/${world.ben.untranslatedId}/restore`, BEN));
});

test('ดึงตอนจากลิงก์: บนเว็บใช้ได้เฉพาะแอดมิน (ต้องตั้ง NMT_LINK_IMPORT=1) · สมาชิกใช้ไม่ได้ · ในเครื่องเปิดได้', async () => {
  const saved = { link: process.env.NMT_LINK_IMPORT, cors: process.env.CORS_ORIGIN, render: process.env.RENDER };
  try {
    process.env.NMT_LINK_IMPORT = '1';
    delete process.env.CORS_ORIGIN;
    delete process.env.RENDER;
    assert.equal(linkImportEnabled(), true, 'ในเครื่อง');
    process.env.RENDER = 'true';
    assert.equal(linkImportEnabled(), false, 'บนเว็บ ไม่รู้ว่าใคร = ปิด');
    assert.equal(linkImportEnabled({ role: 'member' }), false);
    assert.equal(linkImportEnabled({ role: 'admin' }), true);

    // สมาชิก: ปุ่มซ่อน และยิงตรงก็ไม่ได้
    assert.equal((await ok(call('GET', '/features', BEN))).linkImport, false);
    const benPrivate = await ok(call('POST', '/series', BEN, { name: 'เบนส่วนตัว', rights: 'private' }));
    const r = await call('POST', `/series/${benPrivate.id}/links/fetch`, BEN, { urls: ['https://example.com/ch1'] });
    assert.equal(r.status, 403, `ได้ ${r.status}`);

    // แอดมิน: ปุ่มขึ้น และดึงได้ (ลิงก์ ftp ไม่ไปเน็ตจริง ได้ผลรายลิงก์ว่าลิงก์ไม่ถูก)
    assert.equal((await ok(call('GET', '/features', ADMIN))).linkImport, true);
    const adminPrivate = await ok(call('POST', '/series', ADMIN, { name: 'แอดมินส่วนตัว', rights: 'private' }));
    const mine = await ok(call('POST', `/series/${adminPrivate.id}/links/fetch`, ADMIN, { urls: ['ftp://example.com/ch1'] }));
    assert.equal(mine.results[0].code, 'BAD_URL');

    // ปิดสวิตช์ = แอดมินก็ใช้ไม่ได้
    process.env.NMT_LINK_IMPORT = '0';
    assert.equal((await ok(call('GET', '/features', ADMIN))).linkImport, false);
    assert.equal((await call('POST', `/series/${adminPrivate.id}/links/fetch`, ADMIN, { urls: ['ftp://x'] })).status, 403);
  } finally {
    for (const [key, env] of [['link', 'NMT_LINK_IMPORT'], ['cors', 'CORS_ORIGIN'], ['render', 'RENDER']]) {
      if (saved[key] === undefined) delete process.env[env];
      else process.env[env] = saved[key];
    }
  }
});

test('ตัวกันทางเข้า: ไม่สนตัวพิมพ์ (/SERIES/1 ก็ถึง route เดียวกัน) · เลขแปลก = 404 โดยไม่ถึง route', async () => {
  const { ownership } = require('../src/middleware/ownership');
  const run = (path) =>
    runAs(BEN.id, async () => {
      let status = null;
      let passed = false;
      const res = { status: (s) => ((status = s), res), json: () => res };
      await ownership({ path }, res, () => (passed = true));
      return passed ? 'ผ่าน' : status;
    });
  const a = world.admin;
  const b = world.ben;
  for (const path of [`/SERIES/${a.seriesId}`, `/Series/${a.seriesId}/cover`, `/CHAPTERS/${a.chapterId}`, `/Flags/${a.flagId}/resolve`, `/GLOSSARY/${a.entryId}/image`, `/chapters/${a.trashedId}/restore`, '/series/01', '/series/1.0', '/chapters/%31']) {
    assert.equal(await run(path), 404, path);
  }
  for (const path of [`/SERIES/${b.seriesId}`, `/Chapters/${b.chapterId}`, `/chapters/${b.trashedId}`, '/series', '/me', '/quota']) {
    assert.equal(await run(path), 'ผ่าน', path);
  }
  // ยิงจริงผ่าน HTTP ด้วยตัวพิมพ์ใหญ่ทุกเส้นทาง: 404 และข้อมูลแอดมินไม่เปลี่ยน
  const before = await snapshot(ADMIN.id);
  for (const route of OWNED().filter((r) => !r.startsWith('DELETE '))) {
    const { method, url } = fill(route, a);
    const upper = url.replace(/^\/[a-z]+/, (x) => x.toUpperCase());
    assert.equal((await call(method, upper, BEN, method === 'GET' ? undefined : { text: 'x', name: 'x', dataUrl: PNG })).status, 404, `${method} ${upper}`);
  }
  assert.deepEqual(await snapshot(ADMIN.id), before);
});

// ---------- 8 ธ.ค. 2026 (ต่อ): ขนาดคำขอรายเส้นทาง + จำกัดบัตรไม่ผ่านต่อ IP ----------
const { MB: BODY_MB } = require('../src/middleware/bodyLimits');
async function raw(method, url, { bearer, body, headers = {} } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (bearer) h.Authorization = `Bearer ${bearer}`;
  const res = await fetch(base + url, { method, headers: h, body });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

test('ขนาดคำขอ: ทั่วไป 1 MB · ข้อความทั้งตอน/รูป 4 MB · เพิ่มตอน 32 MB · เกิน = 413 บอกขนาดที่รับได้', async () => {
  const t = await token(BEN);
  const s = world.ben.seriesId;
  const big = (bytes) => JSON.stringify({ name: 'x', text: 'a'.repeat(bytes) });
  const tooBig = await raw('PUT', `/series/${s}`, { bearer: t, body: big(1.2 * BODY_MB) });
  assert.deepEqual([tooBig.status, tooBig.data.code], [413, 'BODY_TOO_LARGE']);
  assert.match(tooBig.data.error, /1 MB/);
  // ข้อความทั้งตอน 2 MB ผ่านตัวอ่าน (ตอบเรื่องจำนวนย่อหน้า ไม่ใช่ 413)
  const chapter = await raw('PUT', `/chapters/${world.ben.chapterId}/translation`, { bearer: t, body: big(2 * BODY_MB) });
  assert.notEqual(chapter.status, 413, JSON.stringify(chapter.data).slice(0, 100));
  assert.equal((await raw('PUT', `/chapters/${world.ben.chapterId}/translation`, { bearer: t, body: big(4.5 * BODY_MB) })).status, 413);
  // เพิ่มตอน 6 MB ได้ (ทั้งเล่ม) · ตัวพิมพ์ใหญ่ในที่อยู่ก็ได้ขนาดเดียวกัน
  const book = JSON.stringify({ items: [{ text: `Chapter 1: Big\n\n${'Long line. '.repeat(Math.ceil((6 * BODY_MB) / 11))}` }], dryRun: true });
  const added = await raw('POST', `/series/${s}/chapters`, { bearer: t, body: book });
  assert.notEqual(added.status, 413, JSON.stringify(added.data).slice(0, 100));
  assert.notEqual((await raw('POST', `/SERIES/${s}/CHAPTERS`, { bearer: t, body: book })).status, 413);
});

test('อ่านข้อมูลหลังผ่านด่าน: ไม่มีบัตร / ของคนอื่น + JSON เสีย = 401/404 (ไม่ใช่ 400 = ไม่ได้อ่านข้อมูล)', async () => {
  const broken = '{"items": [ ไม่ใช่ JSON';
  assert.equal((await raw('POST', `/series/${world.ben.seriesId}/chapters`, { body: broken })).status, 401);
  assert.equal((await raw('POST', `/series/${world.admin.seriesId}/chapters`, { bearer: await token(BEN), body: broken })).status, 404);
  // ของตัวเอง + JSON เสีย = 400 ตามเดิม (ตัวอ่านยังทำงาน)
  assert.equal((await raw('POST', `/series/${world.ben.seriesId}/chapters`, { bearer: await token(BEN), body: broken })).status, 400);
});

test('บัตรไม่ผ่านบ่อยเกินจาก IP เดียว = 429 จนครบนาที · คนบัตรถูกไม่ถูกนับ · ล้างแล้วใช้ได้', async () => {
  process.env.NMT_AUTH_FAIL_LIMIT = '3';
  resetRateLimit();
  try {
    for (let i = 0; i < 10; i++) assert.equal((await call('GET', '/me', BEN)).status, 200, 'บัตรถูกไม่นับ');
    for (let i = 0; i < 3; i++) assert.equal((await raw('GET', '/series', { bearer: 'bad.token.here' })).status, 401);
    assert.equal((await raw('GET', '/series')).status, 429, 'ไม่มีบัตร');
    const blocked = await call('GET', '/me', BEN);
    assert.deepEqual([blocked.status, blocked.data.code], [429, 'AUTH_RATE_LIMITED'], 'IP เดียวกันถูกพักทั้งหมดจนครบนาที');
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.equal((await fetch(`${base}/health`)).status, 200, '/health ไม่โดน');
    resetRateLimit();
    assert.equal((await call('GET', '/me', BEN)).status, 200);
  } finally {
    delete process.env.NMT_AUTH_FAIL_LIMIT;
    resetRateLimit();
  }
});

test('IP หลังตัวกลาง: ไม่เชื่อตัวกลาง = ปลอม X-Forwarded-For หลบไม่ได้ · เชื่อ 1 ชั้น = นับแยกตาม IP จริง', async () => {
  const original = app.get('trust proxy');
  process.env.NMT_AUTH_FAIL_LIMIT = '2';
  resetRateLimit();
  const bad = (ip) => raw('GET', '/series', { bearer: 'bad.token.here', headers: { 'X-Forwarded-For': ip } });
  try {
    app.set('trust proxy', false);
    await bad('1.1.1.1');
    await bad('2.2.2.2');
    assert.equal((await bad('3.3.3.3')).status, 429, 'เปลี่ยน X-Forwarded-For แล้วยังถูกนับเป็น IP เดียวกัน');
    resetRateLimit();
    app.set('trust proxy', 1);
    await bad('1.1.1.1');
    await bad('1.1.1.1');
    assert.equal((await bad('1.1.1.1')).status, 429);
    assert.equal((await bad('2.2.2.2')).status, 401, 'อีก IP ยังไม่โดน');
  } finally {
    app.set('trust proxy', original);
    delete process.env.NMT_AUTH_FAIL_LIMIT;
    resetRateLimit();
  }
});

// บน Render หัวมาถึงเป็น "<ที่คนส่งใส่เอง>, <คนส่ง>, <Cloudflare>, <Render วงใน>" (ตรวจบนเว็บจริง 22 ธ.ค. 2026)
test('ค่าเริ่มบน Render: นับตาม IP คนส่ง ไม่ใช่ตัวกลาง · ใส่ IP ปลอมนำหน้าหลบไม่ได้', async () => {
  const original = app.get('trust proxy');
  const savedRender = process.env.RENDER;
  const savedProxy = process.env.NMT_TRUST_PROXY;
  process.env.RENDER = 'true';
  delete process.env.NMT_TRUST_PROXY;
  const onRender = require('../src/middleware/limits').trustProxy();
  if (savedRender === undefined) delete process.env.RENDER;
  else process.env.RENDER = savedRender;
  if (savedProxy !== undefined) process.env.NMT_TRUST_PROXY = savedProxy;
  process.env.NMT_AUTH_FAIL_LIMIT = '2';
  resetRateLimit();
  const bad = (chain) => raw('GET', '/series', { bearer: 'bad.token.here', headers: { 'X-Forwarded-For': chain } });
  try {
    app.set('trust proxy', onRender);
    // คนเดียวกัน ผ่านตัวกลางคนละตัว และใส่ IP ปลอมไม่ซ้ำกัน
    assert.equal((await bad('1.2.3.1, 203.0.113.7, 172.70.0.1, 10.28.0.1')).status, 401);
    assert.equal((await bad('1.2.3.2, 203.0.113.7, 172.70.0.2, 10.28.0.2')).status, 401);
    assert.equal((await bad('1.2.3.3, 203.0.113.7, 172.70.0.3, 10.28.0.3')).status, 429, 'คนเดิมต้องโดนบล็อก');
    // อีกคนผ่านตัวกลางตัวเดียวกัน ต้องไม่โดนไปด้วย
    assert.equal((await bad('198.51.100.9, 172.70.0.1, 10.28.0.1')).status, 401, 'คนอื่นต้องไม่โดนบล็อกตาม');
  } finally {
    app.set('trust proxy', original);
    delete process.env.NMT_AUTH_FAIL_LIMIT;
    resetRateLimit();
  }
});
