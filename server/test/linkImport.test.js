// เฟส 3.7 ก้อน C: ดึงตอนจากลิงก์ · ใช้เว็บปลอมในเครื่อง (ไม่ออกเน็ต ไม่เรียก Gemini)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
process.env.NMT_LINK_IMPORT = '1';
process.env.NMT_LINK_ALLOW_LOCAL = '1'; // เว็บปลอมอยู่ที่ 127.0.0.1

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const app = require('../index');
const linkImport = require('../src/services/linkImport');

const STORY = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}: Sunny walked along the stone path and thought about the long night ahead of him.`);

const PAGES = {
  '/novel/ch-11': `<!doctype html><html><head><title>Chapter 11 - Crossroads | Some Site</title><script>var ads=1;</script></head>
<body><nav><a href="/">Home</a> <a href="/novels">Novels</a></nav>
<h1>Chapter 11 - 11: Crossroads</h1>
<div class="chapter-nav">« Prev | Next »</div>
<div id="chapter-content" class="reading">${STORY.map((p) => `<p>${p}</p>`).join('\n')}
<p>&ldquo;We have to go,&rdquo; Hero said. It&#39;s late &amp; cold&hellip;</p>
<div class="ad"><p>Advertisement</p></div></div>
<div>Comments (23)</div><footer>&copy; 2026 Some Site</footer></body></html>`,
  '/plain-p': `<html><body><h1>Chapter 12: Blood</h1>${STORY.map((p) => `<p>${p}</p>`).join('')}</body></html>`,
  '/blocked': `<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>`,
  '/empty': `<html><body><p>Hi</p></body></html>`,
  // แบบที่เจอจริง: <h1> มีแค่ "Chapter 11" แต่เนื้อหาบรรทัดแรกมีชื่อเรื่อง+ชื่อตอนเต็ม + ท้ายเว็บมีลิงก์โฆษณาเว็บ
  '/real-like': `<html><body><h1>Chapter 11</h1><div class="entry-content">
<p>Shadow Slave Chapter 11 - Chapter 11 - 11: Crossroads</p>${STORY.map((p) => `<p>${p}</p>`).join('')}
<p>Read this chapter online for free on https://example-novels.space.</p></div></body></html>`,
};

let site;
let siteBase;
let server;
let base;

test.before(async () => {
  site = http.createServer((req, res) => {
    const page = PAGES[req.url];
    if (req.url === '/blocked') {
      res.writeHead(503, { 'Content-Type': 'text/html' });
      return res.end(page);
    }
    if (!page) {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      return res.end('<html><body>Not found</body></html>');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page);
  });
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  siteBase = `http://127.0.0.1:${site.address().port}`;
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  site.close();
  server.close();
});

const call = async (method, path, body) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
};

test('หน้าเว็บนิยาย → ได้หัวตอน + เนื้อเรื่องครบ ไม่มีเมนู/โฆษณา/ท้ายเว็บ · แปลง &entity; ถูก', async () => {
  const { text } = await linkImport.fetchPage(`${siteBase}/novel/ch-11`);
  assert.match(text, /^Chapter 11 - 11: Crossroads\n\nParagraph 1:/);
  assert.ok(text.includes('Paragraph 12:'));
  assert.ok(text.includes('“We have to go,” Hero said. It\'s late & cold…'));
  for (const junk of ['Home', 'Novels', 'Prev', 'Advertisement', 'Comments', '©', 'ads=1']) assert.ok(!text.includes(junk), `ยังมี ${junk}`);
});

test('หัวตอนเลือกอันที่มีชื่อครบ (ตัดชื่อเรื่องข้างหน้า) · ตัดบรรทัดโฆษณาเว็บท้ายตอน', async () => {
  const { text } = await linkImport.fetchPage(`${siteBase}/real-like`);
  assert.match(text, /^Chapter 11 - Chapter 11 - 11: Crossroads\n\nParagraph 1:/);
  assert.ok(!text.includes('Read this chapter online'));
  assert.ok(!/^Chapter 11$/m.test(text), 'หัว h1 ที่สั้นกว่าไม่ซ้ำเข้ามา');
});

test('API: skipSameNumber ข้ามบทที่เลขซ้ำของเดิม (ข้อความต่างกันนิดหน่อย) · ไม่ส่ง = แบบเดิม', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Same Number' });
  const body = (extra) => ({ items: [{ text: `Chapter 5: X\n\n${STORY.join('\n\n')}${extra}` }] });
  assert.equal((await call('POST', `/series/${series.id}/chapters`, body(''))).status, 201);
  const preview = await call('POST', `/series/${series.id}/chapters`, { ...body('\n\nextra line.'), dryRun: true, skipSameNumber: true });
  assert.deepEqual(
    preview.data.chapters.map((c) => [c.duplicate, c.sameNumber]),
    [[true, true]]
  );
  const skipped = await call('POST', `/series/${series.id}/chapters`, { ...body('\n\nextra line.'), skipSameNumber: true });
  assert.equal(skipped.data.added.length, 0);
  const old = await call('POST', `/series/${series.id}/chapters`, body('\n\nanother line.'));
  assert.equal(old.data.added.length, 1, 'ไม่ส่ง skipSameNumber = เพิ่มได้เหมือนเดิม');
});

test('หน้าที่ไม่มีกล่องเนื้อเรื่อง → รวม <p> ทั้งหน้า', async () => {
  const { text } = await linkImport.fetchPage(`${siteBase}/plain-p`);
  assert.match(text, /^Chapter 12: Blood\n\nParagraph 1:/);
});

test('API: หลายลิงก์ → ผลรายลิงก์ (สำเร็จ / กันบอท / ไม่เจอ / ว่าง) แล้วส่งต่อเข้าระบบเพิ่มตอนได้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Link Series' });
  const fetched = await call('POST', `/series/${series.id}/links/fetch`, {
    urls: [`${siteBase}/novel/ch-11`, `${siteBase}/blocked`, `${siteBase}/missing`, `${siteBase}/empty`, `${siteBase}/novel/ch-11`],
  });
  assert.equal(fetched.status, 200);
  const [ok, blocked, missing, empty] = fetched.data.results;
  assert.equal(fetched.data.results.length, 4, 'ลิงก์ซ้ำดึงครั้งเดียว');
  assert.ok(ok.text);
  assert.equal(blocked.code, 'BLOCKED');
  assert.match(blocked.error, /วางข้อความ/);
  assert.equal(missing.code, 'HTTP');
  assert.equal(empty.code, 'EMPTY');

  const preview = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: ok.text, name: ok.url }], dryRun: true });
  assert.deepEqual(
    preview.data.chapters.map((c) => [c.number, c.title]),
    [[11, 'Chapter 11: Crossroads']]
  );
});

test('API: เรื่องที่ไม่ใช่ "ส่วนตัว" ดึงจากลิงก์ไม่ได้ · ลิงก์ว่าง/เกิน = 400', async () => {
  const { data: licensed } = await call('POST', '/series', { name: 'Licensed Series', rights: 'licensed' });
  const denied = await call('POST', `/series/${licensed.id}/links/fetch`, { urls: [`${siteBase}/novel/ch-11`] });
  assert.equal(denied.status, 403);
  const { data: series } = await call('POST', '/series', { name: 'Link Series 2' });
  assert.equal((await call('POST', `/series/${series.id}/links/fetch`, { urls: [] })).status, 400);
  const many = Array.from({ length: 21 }, (_, i) => `${siteBase}/p${i}`);
  assert.equal((await call('POST', `/series/${series.id}/links/fetch`, { urls: many })).status, 400);
});

test('API: ปิด NMT_LINK_IMPORT → 403 และ /features บอกว่าปิด', async () => {
  process.env.NMT_LINK_IMPORT = '0';
  try {
    const { data: series } = await call('POST', '/series', { name: 'Link Off' });
    assert.equal((await call('POST', `/series/${series.id}/links/fetch`, { urls: [`${siteBase}/plain-p`] })).status, 403);
    assert.deepEqual((await call('GET', '/features')).data, { linkImport: false });
  } finally {
    process.env.NMT_LINK_IMPORT = '1';
  }
});

test('ลิงก์ชี้เข้าเครื่อง/วงแลน หรือไม่ใช่ http → ไม่ดึง', async () => {
  process.env.NMT_LINK_ALLOW_LOCAL = '0';
  try {
    for (const url of ['http://127.0.0.1:5000/api/quota', 'http://localhost/', 'http://192.168.1.10/', 'http://[::1]/', 'http://10.0.0.5/x']) {
      await assert.rejects(linkImport.checkUrl(url), { code: 'PRIVATE_URL' }, url);
    }
    await assert.rejects(linkImport.checkUrl('file:///C:/secret.txt'), { code: 'BAD_URL' });
    await assert.rejects(linkImport.checkUrl('not a url'), { code: 'BAD_URL' });
  } finally {
    process.env.NMT_LINK_ALLOW_LOCAL = '1';
  }
});
