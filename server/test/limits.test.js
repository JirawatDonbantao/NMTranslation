// ฟังก์ชันย่อยของเฟส 4.6 ทีละตัว: ตั้งค่าขีดจำกัด, หน้าต่างนับความถี่, หัวความปลอดภัย (HSTS), ตัวกันเส้นทาง
// (การยิงข้ามบัญชีจริงผ่าน HTTP อยู่ใน crossAccount.test.js)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const limits = require('../src/middleware/limits');
const { limitBytes, MB } = require('../src/services/space');
const { securityHeaders } = require('../src/middleware/securityHeaders');
const { ownership, owns } = require('../src/middleware/ownership');
const repo = require('../src/db/glossaryRepo');
const { runAs } = require('../src/services/owner');

// ตั้ง env ชั่วคราวแล้วคืนค่าเดิม
function withEnv(values, fn) {
  const saved = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  let result;
  try {
    result = fn();
  } catch (error) {
    restore();
    throw error;
  }
  // งาน async: คืนค่า env หลังงานเสร็จ (ไม่ใช่ทันที)
  if (result && typeof result.then === 'function') return result.finally(restore);
  restore();
  return result;
}
const fakeRes = () => {
  const res = { statusCode: 200, headers: {}, body: null };
  res.status = (s) => ((res.statusCode = s), res);
  res.json = (b) => ((res.body = b), res);
  res.set = (k, v) => (typeof k === 'object' ? Object.assign(res.headers, k) : (res.headers[k] = v), res);
  res.removeHeader = (k) => delete res.headers[k];
  return res;
};

test('rateLimit(): ในเครื่องปิด · เปิดล็อกอิน = 300 · ตั้งเองได้ · 0/ค่าผิด = ปิด', () => {
  withEnv({ NMT_RATE_LIMIT: undefined, SUPABASE_URL: undefined }, () => assert.equal(limits.rateLimit(), null));
  withEnv({ NMT_RATE_LIMIT: undefined, SUPABASE_URL: 'https://x.supabase.co' }, () => assert.equal(limits.rateLimit(), 300));
  withEnv({ NMT_RATE_LIMIT: '12', SUPABASE_URL: undefined }, () => assert.equal(limits.rateLimit(), 12));
  withEnv({ NMT_RATE_LIMIT: '7.9' }, () => assert.equal(limits.rateLimit(), 7));
  withEnv({ NMT_RATE_LIMIT: '0', SUPABASE_URL: 'https://x.supabase.co' }, () => assert.equal(limits.rateLimit(), null));
  withEnv({ NMT_RATE_LIMIT: 'abc' }, () => assert.equal(limits.rateLimit(), null));
  withEnv({ NMT_RATE_LIMIT: '-5' }, () => assert.equal(limits.rateLimit(), null));
});

test('limitBytes(): ค่าเริ่ม 40 MB · ทศนิยมได้ · 0/ติดลบ/ค่าผิด = ไม่จำกัด', () => {
  withEnv({ NMT_SPACE_LIMIT_MB: undefined }, () => assert.equal(limitBytes(), 40 * MB));
  withEnv({ NMT_SPACE_LIMIT_MB: '' }, () => assert.equal(limitBytes(), 40 * MB));
  withEnv({ NMT_SPACE_LIMIT_MB: '1.5' }, () => assert.equal(limitBytes(), 1.5 * MB));
  for (const v of ['0', '-1', 'abc']) withEnv({ NMT_SPACE_LIMIT_MB: v }, () => assert.equal(limitBytes(), null, v));
});

test('rateLimiter: นับต่อบัญชีในหน้าต่าง 1 นาที · ครบนาทีเริ่มนับใหม่ · คนยังไม่เป็นสมาชิกนับแยกตามตัวตน', () => {
  withEnv({ NMT_RATE_LIMIT: '2' }, () => {
    const realNow = Date.now;
    let now = 1_000_000;
    Date.now = () => now;
    try {
      limits.resetRateLimit();
      const hit = (req) => {
        const res = fakeRes();
        let passed = false;
        limits.rateLimiter(req, res, () => (passed = true));
        return passed ? 'ผ่าน' : res;
      };
      const amy = { user: { id: 'amy' } };
      assert.equal(hit(amy), 'ผ่าน');
      assert.equal(hit(amy), 'ผ่าน');
      const blocked = hit(amy);
      assert.equal(blocked.statusCode, 429);
      assert.equal(blocked.headers['Retry-After'], '60');
      assert.equal(hit({ user: { id: 'ben' } }), 'ผ่าน', 'คนอื่นไม่โดน');
      assert.equal(hit({ identity: { id: 'p1' } }), 'ผ่าน');
      assert.equal(hit({ identity: { id: 'p1' } }), 'ผ่าน');
      assert.equal(hit({ identity: { id: 'p1' } }).statusCode, 429);
      now += 45_000;
      assert.equal(hit(amy).headers['Retry-After'], '15', 'บอกเวลาที่เหลือของนาทีนี้');
      now += 15_000;
      assert.equal(hit(amy), 'ผ่าน', 'ครบนาที เริ่มนับใหม่');
    } finally {
      Date.now = realNow;
      limits.resetRateLimit();
    }
  });
});

test('spaceLimiter: GET/DELETE ไม่ตรวจ · เส้นทางบัญชี/คีย์ไม่ตรวจ · แอดมินและไม่จำกัดผ่าน', async () => {
  const run = async (req) => {
    const res = fakeRes();
    let passed = false;
    await limits.spaceLimiter({ headers: {}, ...req }, res, () => (passed = true));
    return passed ? 'ผ่าน' : res.statusCode;
  };
  await withEnv({ NMT_SPACE_LIMIT_MB: '0.000001' }, async () => {
    const member = { id: 'nobody-has-data', role: 'member' };
    for (const req of [
      { method: 'GET', path: '/series/1', user: member },
      { method: 'DELETE', path: '/series/1', user: member },
      { method: 'PUT', path: '/keys/gemini', user: member },
      { method: 'POST', path: '/auth/redeem', user: member },
      { method: 'PUT', path: '/series/1/progress', user: member },
      { method: 'POST', path: '/flags/3/resolve', user: member },
      { method: 'POST', path: '/series', user: { id: 'boss', role: 'admin' } },
    ]) {
      assert.equal(await run(req), 'ผ่าน', `${req.method} ${req.path}`);
    }
    // ยังไม่มีข้อมูลเลย แต่ข้อมูลที่ส่งมาใหญ่กว่าที่ (1 ไบต์) = ไม่รับ
    assert.equal(await run({ method: 'POST', path: '/series', user: member, headers: { 'content-length': '50' } }), 413);
    assert.equal(await run({ method: 'PUT', path: '/series/1/progressx', user: member, headers: { 'content-length': '50' } }), 413, 'regex ไม่หลวมเกิน');
  });
  await withEnv({ NMT_SPACE_LIMIT_MB: '0' }, async () => {
    assert.equal(await run({ method: 'POST', path: '/series', user: { id: 'x', role: 'member' }, headers: { 'content-length': '999999999' } }), 'ผ่าน');
  });
});

test('securityHeaders: ทุกคำตอบมีหัวกัน · HSTS เฉพาะบนเว็บ', () => {
  const headersFor = (env) =>
    withEnv(env, () => {
      const res = fakeRes();
      res.headers['X-Powered-By'] = 'Express';
      securityHeaders({}, res, () => {});
      return res.headers;
    });
  const local = headersFor({ RENDER: undefined, NODE_ENV: undefined, CORS_ORIGIN: undefined });
  assert.equal(local['X-Content-Type-Options'], 'nosniff');
  assert.match(local['Content-Security-Policy'], /default-src 'none'/);
  assert.equal(local['Cache-Control'], 'private, no-cache');
  assert.equal(local['Strict-Transport-Security'], undefined);
  assert.equal(local['X-Powered-By'], undefined);
  assert.match(headersFor({ RENDER: 'true' })['Strict-Transport-Security'], /max-age=31536000/);
});

test('ตัวเช็กเจ้าของ (owns): ของตัวเอง = จริง · ของคนอื่น/ไม่มี = เท็จ (ทุกชนิด)', async () => {
  const mine = await runAs('owner-a', () => repo.createSeries('ของ A'));
  assert.equal(await runAs('owner-a', () => owns('series', mine.id)), true);
  assert.equal(await runAs('owner-b', () => owns('series', mine.id)), false);
  assert.equal(await runAs('owner-a', () => owns('series', 987654)), false);
  for (const kind of ['chapters', 'flags', 'glossary']) assert.equal(await runAs('owner-a', () => owns(kind, 987654)), false, kind);
  // ตัวกันทางเข้า: ไม่ใช่เส้นทางของในเรื่อง = ไม่แตะ
  let passed = false;
  await ownership({ path: '/keys/gemini' }, fakeRes(), () => (passed = true));
  assert.equal(passed, true);
});

test('ขนาดคำขอรายเส้นทาง (limitFor): เพิ่มตอน 32 MB · ทั้งตอน/รูป 4 MB · ที่เหลือ 1 MB · ไม่สนตัวพิมพ์', () => {
  const { limitFor, MB: M } = require('../src/middleware/bodyLimits');
  const cases = {
    '/api/series/5/chapters': 32,
    '/API/Series/5/Chapters': 32,
    '/api/translate': 4,
    '/api/translate/stream': 4,
    '/api/chapters/9/translation': 4,
    '/api/series/5/glossary/import': 4,
    '/api/series/5/cover': 4,
    '/api/glossary/3/image': 4,
    '/api/series/5': 1,
    '/api/series/5/chapters/extra': 1,
    '/api/chapters/9/paragraphs/2': 1,
    '/api/series/5/replace': 1,
    '/api/chapters/9/translation/x': 1,
  };
  for (const [path, mb] of Object.entries(cases)) assert.equal(limitFor(path), mb * M, path);
});

test('authFailLimit / trustProxy: ค่าเริ่มและค่าที่ตั้งเอง', () => {
  withEnv({ NMT_AUTH_FAIL_LIMIT: undefined, SUPABASE_URL: undefined }, () => assert.equal(limits.authFailLimit(), null));
  withEnv({ NMT_AUTH_FAIL_LIMIT: undefined, SUPABASE_URL: 'https://x.supabase.co' }, () => assert.equal(limits.authFailLimit(), 60));
  withEnv({ NMT_AUTH_FAIL_LIMIT: '0', SUPABASE_URL: 'https://x.supabase.co' }, () => assert.equal(limits.authFailLimit(), null));
  withEnv({ NMT_TRUST_PROXY: undefined, RENDER: undefined }, () => assert.equal(limits.trustProxy(), false));
  withEnv({ NMT_TRUST_PROXY: undefined, RENDER: 'true' }, () => assert.equal(limits.trustProxy(), 3));
  withEnv({ NMT_TRUST_PROXY: '2', RENDER: 'true' }, () => assert.equal(limits.trustProxy(), 2));
  withEnv({ NMT_TRUST_PROXY: '0', RENDER: 'true' }, () => assert.equal(limits.trustProxy(), 0));
  withEnv({ NMT_TRUST_PROXY: 'yes' }, () => assert.equal(limits.trustProxy(), false), 'ค่าผิด = ไม่เชื่อ');
});

test('securityHeaders: ข้อมูลบัญชี คีย์ และผู้ดูแล = no-store · ที่เหลือยังถามซ้ำด้วย ETag ได้', () => {
  const cacheFor = (path) => {
    let headers = {};
    const res = { set: (a, b) => { headers = typeof a === 'string' ? { ...headers, [a]: b } : { ...headers, ...a }; }, removeHeader: () => {} };
    securityHeaders({ path }, res, () => {});
    return headers['Cache-Control'];
  };
  for (const path of ['/api/me', '/api/me/name', '/api/auth/redeem', '/api/keys/gemini', '/api/admin/summary', '/API/Admin/users']) {
    assert.equal(cacheFor(path), 'no-store', path);
  }
  for (const path of ['/api/series', '/api/chapters/1', '/api/series/1/cover', '/api/menu']) {
    assert.equal(cacheFor(path), 'private, no-cache', path);
  }
});

test('หัวของหน้าเว็บ (Cloudflare Pages): มี HSTS และเอา CORS * ค่าเริ่มต้นออก', () => {
  const text = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../client/public/_headers'), 'utf8');
  const all = text.slice(text.search(/^\/\*\s*$/m));
  assert.match(all, /^\s+Strict-Transport-Security:\s*max-age=31536000; includeSubDomains\s*$/m);
  assert.match(all, /^\s+!\s*Access-Control-Allow-Origin\s*$/m);
});
