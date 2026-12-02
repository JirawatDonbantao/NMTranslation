// ทดสอบ API ของตอน (เฟส 2a) ผ่าน HTTP จริง · DB ในหน่วยความจำ · Gemini ปลอม (ไม่เสียโควตา)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const gemini = require('../src/services/geminiTranslate');

let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());

const call = async (method, path, body) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
};

const readNdjson = async (path, body = {}) => {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) return { status: response.status, events: [], data: JSON.parse(text) };
  return { status: response.status, events: text.trim().split('\n').map((l) => JSON.parse(l)) };
};

// Gemini ปลอม: reply = ข้อความ หรือฟังก์ชัน (text, options) → ข้อความ / โยน error
async function withFakeGemini(reply, run) {
  const original = gemini.translateText;
  const calls = [];
  gemini.translateText = async (text, profile, options = {}) => {
    calls.push({ text, systemInstruction: options.systemInstruction });
    const full = typeof reply === 'function' ? await reply(text, options) : reply;
    options.onChunk?.(full);
    return full;
  };
  try {
    await run(calls);
  } finally {
    gemini.translateText = original;
  }
}

const THREE_CHAPTERS = 'Chapter 1: Start\n\nSunny woke up.\n\n"Who?"\n\nChapter 2: Road\n\nThe road was long.\n\nChapter 3: End\n\nIt ended.';

test('สร้างเรื่องพร้อมแนวเรื่อง · แนวเรื่องผิดรูปแบบได้ 400 · แก้แนวเรื่องได้', async () => {
  const created = await call('POST', '/series', { name: 'Genre Story', genres: ['แฟนตาซี', ' ระบบ/เกม ', 'แฟนตาซี'] });
  assert.equal(created.status, 201);
  assert.deepEqual(created.data.genres, ['แฟนตาซี', 'ระบบ/เกม']);
  assert.equal(created.data.chapterCount, 0);
  assert.equal(created.data.lastRead, null);
  assert.equal((await call('POST', '/series', { name: 'Bad', genres: 'แฟนตาซี' })).status, 400);
  const updated = await call('PUT', `/series/${created.data.id}`, { genres: ['สยองขวัญ'] });
  assert.deepEqual(updated.data.genres, ['สยองขวัญ']);
  assert.equal((await call('GET', `/series/${created.data.id}`)).data.name, 'Genre Story');
});

test('เพิ่มตอน: ดูก่อน (dryRun) → บันทึก → ส่งซ้ำ = ข้ามตอนที่ซ้ำ', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Add Story' });
  const path = `/series/${series.id}/chapters`;

  const preview = await call('POST', path, { items: [{ text: THREE_CHAPTERS }], dryRun: true });
  assert.deepEqual(preview.data.chapters.map((c) => [c.title, c.duplicate]), [
    ['Chapter 1: Start', false],
    ['Chapter 2: Road', false],
    ['Chapter 3: End', false],
  ]);
  assert.equal((await call('GET', path)).data.length, 0); // dryRun ไม่บันทึก

  const saved = await call('POST', path, { items: [{ text: THREE_CHAPTERS }] });
  assert.equal(saved.status, 201);
  assert.deepEqual(saved.data.added.map((c) => [c.position, c.status]), [[1, 'draft'], [2, 'draft'], [3, 'draft']]);

  const again = await call('POST', path, {
    items: [{ text: 'Chapter 3: End\n\nIt ended.' }, { name: '4 New.txt', text: 'Chapter 4\n\nNew one.' }],
    dryRun: true,
  });
  assert.deepEqual(again.data.chapters.map((c) => c.duplicate), [true, false]);
  const added = await call('POST', path, { items: [{ text: 'Chapter 3: End\n\nIt ended.' }, { text: 'Chapter 4\n\nNew one.' }] });
  assert.deepEqual(added.data.added.map((c) => c.position), [4]);
  assert.equal(added.data.duplicates.length, 1);

  assert.equal((await call('POST', path, { items: [] })).status, 400);
  assert.equal((await call('POST', path, { items: [{ text: 5 }] })).status, 400);
  assert.equal((await call('POST', '/series/9999/chapters', { items: [{ text: 'x' }] })).status, 404);
});

test('แปลตอน: สถานะ draft → done, เก็บคำแปล, แนวเรื่องอยู่ใน prompt, เรื่องนับตอน', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Translate Story', genres: ['แฟนตาซี'] });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: THREE_CHAPTERS }] });
  const first = saved.added[0];

  await withFakeGemini('บทที่ 1: เริ่ม\n\nซันนี่ตื่นขึ้น\n\n"ใคร"', async (calls) => {
    const { status, events } = await readNdjson(`/chapters/${first.id}/translate/stream`);
    assert.equal(status, 200);
    const done = events.at(-1);
    assert.equal(done.type, 'done');
    assert.equal(done.translation, 'บทที่ 1: เริ่ม\n\nซันนี่ตื่นขึ้น\n\n“ใคร?”'); // เติม ? คืนจากต้นฉบับ
    assert.equal(done.chapter.status, 'done');
    assert.equal(done.chapter.titleTh, 'บทที่ 1: เริ่ม');
    assert.match(calls[0].systemInstruction, /SERIES GENRE: แฟนตาซี/);
    // บอกจำนวนย่อหน้า + ห้ามเติมบรรทัดเอง (2 ธ.ค. 2026) · ต้นฉบับบทนี้มี 3 ย่อหน้า
    assert.match(calls[0].systemInstruction, /The input has exactly 3 non-empty lines[\s\S]*no end markers such as "\(จบ\)"/);
  });

  const chapter = await call('GET', `/chapters/${first.id}`);
  assert.equal(chapter.data.status, 'done');
  assert.equal(chapter.data.text, chapter.data.aiTranslation);
  assert.equal(chapter.data.paragraphs.aligned, true);
  assert.deepEqual(chapter.data.paragraphs.pairs[1], { source: 'Sunny woke up.', translation: 'ซันนี่ตื่นขึ้น', kind: 'ok', sourceIndexes: [1] });
  assert.deepEqual([chapter.data.paragraphs.gaps, chapter.data.paragraphs.problems, chapter.data.paragraphs.summary], [[], [], null]);
  assert.equal(chapter.data.prevId, null);
  assert.equal(chapter.data.nextId, saved.added[1].id);

  const list = (await call('GET', '/series')).data.find((s) => s.id === series.id);
  assert.deepEqual([list.chapterCount, list.doneCount, list.unreadCount], [3, 1, 1]);
});

test('แปลตอนล้ม → failed พร้อมข้อความไทย · แปลซ้ำได้จากแคช · ?force=1 ข้ามแคช', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Fail Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1\n\nHello there.' }] });
  const id = saved.added[0].id;

  await withFakeGemini(() => {
    throw Object.assign(new Error('busy'), { status: 503 });
  }, async () => {
    const { events } = await readNdjson(`/chapters/${id}/translate/stream`);
    assert.equal(events.at(-1).type, 'error');
  });
  const failed = await call('GET', `/chapters/${id}`);
  assert.equal(failed.data.status, 'failed');
  assert.match(failed.data.error, /คนใช้เยอะ/);
  assert.equal(failed.data.text, null);
  assert.equal((await call('GET', '/series')).data.find((s) => s.id === series.id).failedCount, 1);

  await withFakeGemini('ตอน 1\n\nสวัสดี', async (calls) => {
    await readNdjson(`/chapters/${id}/translate/stream`);
    const cached = await readNdjson(`/chapters/${id}/translate/stream`);
    assert.equal(cached.events.at(-1).fromCache, true);
    assert.equal(calls.length, 1);
    await readNdjson(`/chapters/${id}/translate/stream?force=1`);
    assert.equal(calls.length, 2);
  });
  assert.equal((await call('GET', `/chapters/${id}`)).data.status, 'done');
});

test('ย่อหน้าหาย → เตือนในตอน + นับในเรื่อง + ไม่เก็บแคช · แปลใหม่ครบแล้วคำเตือนหาย', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Missing Paragraphs' });
  const source = 'Chapter 1\n\nOne.\n\nTwo.\n\nThree.';
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: source }] });
  const id = saved.added[0].id;

  await withFakeGemini('ตอน 1\n\nหนึ่ง\n\nสาม', async (calls) => {
    const { events } = await readNdjson(`/chapters/${id}/translate/stream`);
    assert.deepEqual(events.at(-1).paragraphs, { sourceCount: 4, translationCount: 3, missing: 1, extra: 0 });
    // ไม่ได้เก็บแคช → กดอีกครั้งยิงใหม่
    await readNdjson(`/chapters/${id}/translate/stream`);
    assert.equal(calls.length, 2);
  });
  const warned = (await call('GET', `/chapters/${id}`)).data;
  assert.equal(warned.status, 'done');
  assert.match(warned.error, /ย่อหน้าหาย 1 ย่อหน้า \(ต้นฉบับ 4 → คำแปล 3\)/);
  assert.equal((await call('GET', '/series')).data.find((s) => s.id === series.id).warnCount, 1);

  await withFakeGemini('ตอน 1\n\nหนึ่ง\n\nสอง\n\nสาม', async () => {
    const { events } = await readNdjson(`/chapters/${id}/translate/stream?force=1`);
    assert.equal(events.at(-1).paragraphs.missing, 0);
  });
  assert.equal((await call('GET', `/chapters/${id}`)).data.error, null);
  assert.equal((await call('GET', '/series')).data.find((s) => s.id === series.id).warnCount, 0);
});

test('โมเดลถูกบล็อกกลางทาง → stream ส่ง event restart แล้วตามด้วยคำแปลใหม่', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Restart Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1\n\nHi.' }] });
  await withFakeGemini((text, options) => {
    options.onChunk('ครึ่งแรกของคำแปลที่ยาวพอจะออกจอก่อนถูกบล็อก');
    options.onRestart();
    return 'ตอน 1\n\nสวัสดี';
  }, async () => {
    const { events } = await readNdjson(`/chapters/${saved.added[0].id}/translate/stream`);
    assert.deepEqual(events.slice(0, 2).map((e) => e.type), ['chunk', 'restart']);
    assert.equal(events.at(-1).type, 'done');
    assert.equal(events.at(-1).translation, 'ตอน 1\n\nสวัสดี');
  });
});

test('แก้คำแปล: ทีละย่อหน้า → ป้ายแก้แล้ว → ย้อนย่อหน้าเป็น AI · ทั้งตอน (ย่อหน้าต้องเท่าต้นฉบับ) · กลับเป็น AI', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Paragraph Edit Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: Start\n\nOne.\n\nTwo.' }] });
  const id = saved.added[0].id;
  await withFakeGemini('บทที่ 1: เริ่ม\n\nหนึ่ง\n\nสอง', async () => {
    await readNdjson(`/chapters/${id}/translate/stream`);
  });

  let r = await call('PUT', `/chapters/${id}/paragraphs/1`, { text: '  หนึ่ง (แก้)  ' });
  assert.equal(r.status, 200);
  assert.equal(r.data.text, 'บทที่ 1: เริ่ม\n\nหนึ่ง (แก้)\n\nสอง');
  assert.equal(r.data.aiTranslation, 'บทที่ 1: เริ่ม\n\nหนึ่ง\n\nสอง');
  assert.deepEqual(r.data.editedParagraphs, [1]);
  assert.equal((await call('GET', `/series/${series.id}/chapters`)).data[0].hasEdit, true);

  assert.equal((await call('PUT', `/chapters/${id}/paragraphs/9`, { text: 'x' })).status, 400);
  assert.equal((await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'สอง\nบรรทัด' })).status, 400);

  // ย้อนย่อหน้าเดียวจนเหมือน AI ทุกตัว → ไม่นับว่าแก้แล้ว
  r = await call('PUT', `/chapters/${id}/paragraphs/1`, { revert: true });
  assert.equal(r.data.editedTranslation, null);
  assert.deepEqual(r.data.editedParagraphs, []);

  // แก้ทั้งตอน: ชื่อตอนไทยตามฉบับแก้ · ย่อหน้าไม่เท่าต้นฉบับ = 400
  assert.equal((await call('PUT', `/chapters/${id}/translation`, { text: 'บทที่ 1: เริ่ม\n\nหนึ่ง' })).status, 400);
  r = await call('PUT', `/chapters/${id}/translation`, { text: 'บทที่ 1: จุดเริ่ม\r\n\r\nหนึ่ง\r\n\r\nสอง' });
  assert.equal(r.status, 200);
  assert.equal(r.data.titleTh, 'บทที่ 1: จุดเริ่ม');
  assert.equal(r.data.text, 'บทที่ 1: จุดเริ่ม\n\nหนึ่ง\n\nสอง');

  // แปลใหม่ไม่ทับฉบับแก้
  await withFakeGemini('บทที่ 1: เริ่มใหม่\n\nหนึ่ง\n\nสอง', async () => {
    await readNdjson(`/chapters/${id}/translate/stream?force=1`);
  });
  assert.equal((await call('GET', `/chapters/${id}`)).data.text, 'บทที่ 1: จุดเริ่ม\n\nหนึ่ง\n\nสอง');

  r = await call('DELETE', `/chapters/${id}/translation`);
  assert.equal(r.data.text, 'บทที่ 1: เริ่มใหม่\n\nหนึ่ง\n\nสอง');
  assert.equal(r.data.titleTh, 'บทที่ 1: เริ่มใหม่');
});

test('ค้น-แทนที่ทุกตอน: dryRun นับ+ตัวอย่าง · ไม่แตะศัพท์ที่ยาวกว่า · บันทึกเป็นฉบับแก้ ย้อนได้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Replace Story' });
  await call('POST', `/series/${series.id}/glossary`, { source: 'Nightmare Spell', target: 'มนต์ฝันร้าย' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, {
    items: [{ text: 'Chapter 1\n\nSpell one.\n\nThe Nightmare Spell.' }, { text: 'Chapter 2\n\nNo match here.\n\nNone.' }],
  });
  const [first, second] = saved.added.map((c) => c.id);
  await withFakeGemini('ตอน 1\n\nมนต์หนึ่ง มนต์สอง\n\nมนต์ฝันร้าย', async () => {
    await readNdjson(`/chapters/${first}/translate/stream`);
  });
  await withFakeGemini('ตอน 2\n\nไม่มี\n\nไม่มีเลย', async () => {
    await readNdjson(`/chapters/${second}/translate/stream`);
  });

  assert.equal((await call('POST', `/series/${series.id}/replace`, { from: 'มนต์', to: 'มนต์' })).status, 400);
  assert.equal((await call('POST', `/series/${series.id}/replace`, { from: 'มนต์', to: 'a\nb' })).status, 400);

  let r = await call('POST', `/series/${series.id}/replace`, { from: 'มนต์', to: 'คาถา', dryRun: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.total, 2);
  assert.equal(r.data.applied, false);
  assert.deepEqual(r.data.protectedTerms, ['มนต์ฝันร้าย']);
  assert.equal(r.data.chapters.length, 1);
  assert.deepEqual(r.data.chapters[0].examples[0], { before: '', after: 'หนึ่ง มนต์สอง' });
  assert.equal((await call('GET', `/chapters/${first}`)).data.hasEdit, false);

  r = await call('POST', `/series/${series.id}/replace`, { from: 'มนต์', to: 'คาถา' });
  assert.equal(r.data.applied, true);
  const chapter = (await call('GET', `/chapters/${first}`)).data;
  // หัวตอนของคำแปลถูกจัดเป็น "บทที่ N" ตอนบันทึก
  assert.equal(chapter.text, 'บทที่ 1\n\nคาถาหนึ่ง คาถาสอง\n\nมนต์ฝันร้าย');
  assert.equal(chapter.aiTranslation, 'บทที่ 1\n\nมนต์หนึ่ง มนต์สอง\n\nมนต์ฝันร้าย');
  assert.equal((await call('GET', `/chapters/${second}`)).data.hasEdit, false);

  // คำใหม่มีคำเดิมอยู่ข้างใน → ไม่แทนที่ซ้ำในจุดที่เป็นคำใหม่อยู่แล้ว
  r = await call('POST', `/series/${series.id}/replace`, { from: 'คาถา', to: 'คาถาเวท', dryRun: true });
  assert.equal(r.data.total, 2);
  await call('POST', `/series/${series.id}/replace`, { from: 'คาถา', to: 'คาถาเวท' });
  assert.equal((await call('POST', `/series/${series.id}/replace`, { from: 'คาถา', to: 'คาถาเวท', dryRun: true })).data.total, 0);
});

test('ดาวน์โหลด: เฉพาะตอนที่แปลแล้ว ใช้ฉบับแก้ เลือกช่วงได้ ชื่อที่ตั้งเองมาก่อน', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Export Story' });
  const book = (query = '') => call('GET', `/series/${series.id}/book${query}`);
  assert.equal((await book()).status, 409);
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, {
    items: [{ text: 'Chapter 1: A\n\nOne.' }, { text: 'Chapter 2: B\n\nTwo.' }],
  });
  const [first, second] = saved.added.map((c) => c.id);
  await withFakeGemini('บทที่ 1: เอ\n\n- หนึ่ง', async () => {
    await readNdjson(`/chapters/${first}/translate/stream`);
  });
  await call('PUT', `/chapters/${first}/paragraphs/1`, { text: '- หนึ่ง (แก้)' });
  const expected = { series: { name: 'Export Story' }, chapters: [{ id: first, heading: 'บทที่ 1: เอ', paragraphs: ['- หนึ่ง (แก้)'] }] };
  assert.deepEqual((await book()).data, expected);
  assert.deepEqual((await book(`?from=${first}&to=${first}`)).data, expected);
  assert.deepEqual((await book(`?from=${first}&to=${second}`)).data, expected);
  assert.equal((await book(`?from=${second}&to=${second}`)).status, 409);
  assert.equal((await book(`?from=${second}&to=${first}`)).status, 400);
  assert.equal((await book('?from=999999&to=1')).status, 404);
  assert.equal((await book(`?from=${first}`)).status, 404);
  assert.equal((await call('GET', '/series/999999/book')).status, 404);
  const pdf = await fetch(`${base}/series/${series.id}/book.pdf?from=${first}&to=${first}&single=1`);
  assert.deepEqual([pdf.status, pdf.headers.get('content-type'), pdf.headers.get('x-nmt-unknown')], [200, 'application/pdf', '0']);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await fetch(`${base}/series/${series.id}/book.pdf?from=${second}&to=${second}`)).status, 409);

  const { toBookChapter } = require('../src/utils/book');
  const sample = { id: 1, title: 'Chapter 1: A', titleTh: 'บทที่ 1: ใหม่', text: 'บทที่ 1: เดิม\n\nก' };
  assert.deepEqual(toBookChapter({ ...sample, titleCustom: 1 }), { id: 1, heading: 'บทที่ 1: ใหม่', paragraphs: ['ก'] });
  assert.equal(toBookChapter({ ...sample, titleTh: null, titleCustom: 0 }).heading, 'บทที่ 1: เดิม');
  assert.deepEqual(toBookChapter({ ...sample, titleTh: null, text: 'ก\n\nข' }), { id: 1, heading: 'Chapter 1: A', paragraphs: ['ก', 'ข'] });
});

test('คำเตือนย่อหน้าหาย: ฉบับแก้ครบ = หายเตือน · ทิ้งฉบับแก้ = กลับมาเตือน', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Missing Fix Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: Gap\n\nOne.\n\nTwo.' }] });
  const id = saved.added[0].id;
  await withFakeGemini('หนึ่ง\n\nสอง', async () => {
    await readNdjson(`/chapters/${id}/translate/stream`);
  });
  assert.match((await call('GET', `/chapters/${id}`)).data.error, /^ย่อหน้าหาย 1/);

  // ฉบับ AI ขาดย่อหน้า → แก้ทั้งตอนต้องยอมให้บันทึกได้แม้ ai ไม่ครบ (ฉบับแก้ครบตามต้นฉบับ)
  let r = await call('PUT', `/chapters/${id}/translation`, { text: 'บทที่ 1: ช่องว่าง\n\nหนึ่ง\n\nสอง' });
  assert.equal(r.status, 200);
  assert.equal(r.data.error, null);
  assert.equal((await call('GET', '/series')).data.find((s) => s.id === series.id).warnCount, 0);

  r = await call('DELETE', `/chapters/${id}/translation`);
  assert.match(r.data.error, /^ย่อหน้าหาย 1/);
});

test('แจ้งว่าแปลแปลก: แจ้ง → ขึ้นในตอน/เรื่อง/ห้องสมุด → แก้ย่อหน้านั้นแล้วปิดเอง · ปิดเองได้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Flag Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1\n\nOne.\n\nTwo.' }] });
  const id = saved.added[0].id;
  await withFakeGemini('ตอน 1\n\nหนึ่ง\n\nสอง', async () => {
    await readNdjson(`/chapters/${id}/translate/stream`);
  });

  assert.equal((await call('POST', `/chapters/${id}/flags`, { paragraphIndex: 1, reason: 'weird' })).status, 400);
  assert.equal((await call('POST', `/chapters/${id}/flags`, { paragraphIndex: 7, reason: 'name' })).status, 400);
  const a = await call('POST', `/chapters/${id}/flags`, { paragraphIndex: 1, reason: 'confusing', note: 'อ่านไม่รู้เรื่อง' });
  assert.equal(a.status, 201);
  assert.equal(a.data.excerpt, 'หนึ่ง');
  const b = await call('POST', `/chapters/${id}/flags`, { paragraphIndex: 2, reason: 'name' });

  assert.equal((await call('GET', `/chapters/${id}`)).data.flags.length, 2);
  assert.equal((await call('GET', `/series/${series.id}/flags`)).data.length, 2);
  assert.equal((await call('GET', `/series/${series.id}/chapters`)).data[0].flagCount, 2);
  assert.equal((await call('GET', '/series')).data.find((s) => s.id === series.id).flagCount, 2);

  await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'หนึ่งที่แก้แล้ว' });
  assert.deepEqual((await call('GET', `/chapters/${id}`)).data.flags.map((f) => f.id), [b.data.id]);
  assert.equal((await call('POST', `/flags/${b.data.id}/resolve`)).status, 200);
  assert.equal((await call('POST', `/flags/${b.data.id}/resolve`)).status, 404);
  assert.equal((await call('GET', '/series')).data.find((s) => s.id === series.id).flagCount, 0);
});

test('จำตำแหน่งที่อ่าน: เก็บใน DB, อ่านถึง 90% = อ่านแล้ว, ตอนต้องอยู่ในเรื่อง', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Read Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: THREE_CHAPTERS }] });
  const [c1, c2] = saved.added;

  assert.equal((await call('PUT', `/series/${series.id}/progress`, { chapterId: c2.id, percent: 0.42 })).status, 200);
  let info = (await call('GET', `/series/${series.id}`)).data;
  const { at, ...lastRead } = info.lastRead;
  assert.deepEqual(lastRead, { chapterId: c2.id, percent: 0.42, title: 'Chapter 2: Road', position: 2 });
  assert.ok(at > 0);
  assert.equal((await call('GET', `/chapters/${c2.id}`)).data.readAt, null);

  await call('PUT', `/series/${series.id}/progress`, { chapterId: c1.id, percent: 5 });
  assert.notEqual((await call('GET', `/chapters/${c1.id}`)).data.readAt, null);
  info = (await call('GET', `/series/${series.id}`)).data;
  assert.equal(info.lastRead.percent, 1);

  const { data: other } = await call('POST', '/series', { name: 'Other Story' });
  assert.equal((await call('PUT', `/series/${other.id}/progress`, { chapterId: c1.id, percent: 0.1 })).status, 400);

  // ลบตอนที่อ่านค้าง → ตำแหน่งที่อ่านถูกล้าง
  assert.equal((await call('DELETE', `/chapters/${c1.id}`)).status, 204);
  assert.equal((await call('GET', `/series/${series.id}`)).data.lastRead, null);
  assert.equal((await call('DELETE', `/chapters/${c1.id}`)).status, 404);
});

test('แก้ชื่อ/ลำดับตอน · ลบเรื่อง = ตอนหายด้วย', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Edit Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: THREE_CHAPTERS }] });
  const id = saved.added[0].id;
  assert.equal((await call('PUT', `/chapters/${id}`, { title: 'ตอนแรก' })).data.title, 'ตอนแรก');
  assert.equal((await call('PUT', `/chapters/${id}`, { title: ' ' })).status, 400);
  assert.equal((await call('PUT', `/chapters/${id}`, { position: 1.5 })).status, 400);
  assert.equal((await call('DELETE', `/series/${series.id}`)).status, 204);
  assert.equal((await call('GET', `/chapters/${id}`)).status, 404);
});

test('แก้เลขบท/ชื่อต้นฉบับ/ชื่อไทย → ประกอบเป็น "Chapter N:" / "บทที่ N:" · ชื่อไทยที่ตั้งเองไม่ถูกแปลใหม่ทับ', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Title Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, {
    items: [{ name: '7Three Slaves and a Hero.txt', text: 'Chapter 7 - 7: Three Slaves and a Hero\n\nRoll!' }],
  });
  const id = saved.added[0].id;
  assert.deepEqual([saved.added[0].number, saved.added[0].title, saved.added[0].name], [7, 'Chapter 7: Three Slaves and a Hero', 'Three Slaves and a Hero']);

  await withFakeGemini('ตอนที่ 7 - 7: ทาสสามคนกับหนึ่งฮีโร่\n\nเลื่อนไปสิวะ!', async () => {
    await readNdjson(`/chapters/${id}/translate/stream`);
  });
  let chapter = (await call('GET', `/chapters/${id}`)).data;
  assert.equal(chapter.titleTh, 'บทที่ 7: ทาสสามคนกับหนึ่งฮีโร่');
  assert.equal(chapter.aiTranslation.split('\n')[0], 'บทที่ 7: ทาสสามคนกับหนึ่งฮีโร่');
  assert.equal(chapter.nameTh, 'ทาสสามคนกับหนึ่งฮีโร่');

  chapter = (await call('PUT', `/chapters/${id}`, { nameTh: 'ทาสสามกับหนึ่งวีรบุรุษ' })).data;
  assert.deepEqual([chapter.titleTh, chapter.titleCustom], ['บทที่ 7: ทาสสามกับหนึ่งวีรบุรุษ', true]);
  // แปลใหม่ → ชื่อที่ตั้งเองยังอยู่
  await withFakeGemini('บทที่ 7: อีกชื่อ\n\nเลื่อนไป!', async () => {
    await readNdjson(`/chapters/${id}/translate/stream?force=1`);
  });
  assert.equal((await call('GET', `/chapters/${id}`)).data.titleTh, 'บทที่ 7: ทาสสามกับหนึ่งวีรบุรุษ');

  // เปลี่ยนเลขบท → ทั้งสองภาษาเปลี่ยนตาม · เว้นว่าง = ตอนนำ
  chapter = (await call('PUT', `/chapters/${id}`, { number: 8 })).data;
  assert.deepEqual([chapter.number, chapter.title, chapter.titleTh], [8, 'Chapter 8: Three Slaves and a Hero', 'บทที่ 8: ทาสสามกับหนึ่งวีรบุรุษ']);
  chapter = (await call('PUT', `/chapters/${id}`, { number: null, name: 'Interlude' })).data;
  assert.deepEqual([chapter.number, chapter.title, chapter.titleTh], [null, 'Interlude', 'ทาสสามกับหนึ่งวีรบุรุษ']);
  // ชื่อไทยว่าง = กลับไปใช้ชื่อจากคำแปล
  chapter = (await call('PUT', `/chapters/${id}`, { number: 7, nameTh: '' })).data;
  assert.deepEqual([chapter.titleTh, chapter.titleCustom], ['บทที่ 7: อีกชื่อ', false]);
  assert.equal((await call('PUT', `/chapters/${id}`, { number: -1 })).status, 400);
  assert.equal((await call('PUT', `/chapters/${id}`, { number: 2.5 })).status, 400);
});

test('แปลด่วนจากหน้าแปลที่เลือกเรื่องไว้ = เก็บเป็นตอนให้ด้วย (ต้นฉบับซ้ำไม่สร้างตอนใหม่)', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Quick Story' });
  await withFakeGemini('บทที่ 7\n\nสวัสดี', async () => {
    const text = 'Chapter 7: Quick\n\nHello.';
    const first = await readNdjson('/translate/stream', { text, seriesId: series.id });
    assert.ok(first.events.at(-1).chapterId);
    await readNdjson('/translate/stream', { text, seriesId: series.id });
  });
  const chapters = (await call('GET', `/series/${series.id}/chapters`)).data;
  assert.deepEqual(chapters.map((c) => [c.title, c.status]), [['Chapter 7: Quick', 'done']]);

  // ไม่เลือกเรื่อง = ไม่เก็บ
  await withFakeGemini('สวัสดี', async () => {
    const { events } = await readNdjson('/translate/stream', { text: 'Hello alone.' });
    assert.equal(events.at(-1).chapterId, null);
  });
});

test('เรื่องย่อ + รูปปก: ตั้ง/ดู/ลบ · ตรวจชนิดและขนาดไฟล์', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Cover Story', synopsis: '  ซันนี่เติบโตมาในความยากไร้  ' });
  assert.equal(series.synopsis, 'ซันนี่เติบโตมาในความยากไร้');
  assert.equal(series.coverVersion, null);
  assert.equal((await call('PUT', `/series/${series.id}`, { synopsis: 'x'.repeat(3001) })).status, 400);
  assert.equal((await call('PUT', `/series/${series.id}`, { synopsis: 'ใหม่' })).data.synopsis, 'ใหม่');
  // แก้อย่างอื่นโดยไม่ส่งเรื่องย่อ → เรื่องย่อเดิมอยู่
  assert.equal((await call('PUT', `/series/${series.id}`, { name: 'Cover Story 2' })).data.synopsis, 'ใหม่');

  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  assert.equal((await call('PUT', `/series/${series.id}/cover`, { dataUrl: 'data:text/html;base64,PGI+' })).status, 400);
  assert.equal((await call('PUT', `/series/${series.id}/cover`, { dataUrl: 'not a data url' })).status, 400);
  const big = Buffer.alloc(700 * 1024, 1).toString('base64');
  assert.equal((await call('PUT', `/series/${series.id}/cover`, { dataUrl: `data:image/png;base64,${big}` })).status, 400);

  const set = await call('PUT', `/series/${series.id}/cover`, { dataUrl: `data:image/png;base64,${png.toString('base64')}` });
  assert.equal(set.status, 200);
  assert.ok(set.data.coverVersion > 0);
  const image = await fetch(`${base}/series/${series.id}/cover?v=${set.data.coverVersion}`);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  // รายการเรื่องไม่ส่งข้อมูลรูป (แค่เลขเวอร์ชัน)
  const listed = (await call('GET', '/series')).data.find((s) => s.id === series.id);
  assert.equal(listed.cover, undefined);
  assert.equal(listed.coverVersion, set.data.coverVersion);

  assert.equal((await call('DELETE', `/series/${series.id}/cover`)).data.coverVersion, null);
  assert.equal((await fetch(`${base}/series/${series.id}/cover`)).status, 404);
});

// ---------- เฟส 3 ก้อน A ----------
const tail = (summary, style) =>
  ['', '<<<NMT_TERMS>>>', '[]', '<<<NMT_SUMMARY>>>', summary, ...(style ? ['<<<NMT_STYLE>>>', style] : [])].join('\n');

test('สรุปตอน: เก็บหลังแปล · ส่งเป็นบริบทให้ตอนถัดไป · แก้/ลบเองได้ · สรุปว่างไม่ทับของเดิม', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Summary Story' });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: THREE_CHAPTERS }] });
  const [first, second] = saved.added;

  await withFakeGemini('บทที่ 1: เริ่ม\n\nซันนี่ตื่นขึ้น\n\n"ใคร"' + tail('ซันนี่ตื่นขึ้นมาในที่แปลก'), async (calls) => {
    const { events } = await readNdjson(`/chapters/${first.id}/translate/stream`);
    const done = events.at(-1);
    assert.equal(done.type, 'done');
    assert.doesNotMatch(done.translation, /NMT_|ซันนี่ตื่นขึ้นมาในที่แปลก/);
    assert.doesNotMatch(calls[0].systemInstruction, /PREVIOUS CHAPTER SUMMARY/);
    assert.match(calls[0].systemInstruction, /<<<NMT_SUMMARY>>>/);
  });
  assert.equal((await call('GET', `/chapters/${first.id}`)).data.summary, 'ซันนี่ตื่นขึ้นมาในที่แปลก');

  await withFakeGemini('บทที่ 2: ถนน\n\nถนนยาวไกล' + tail(''), async (calls) => {
    await readNdjson(`/chapters/${second.id}/translate/stream`);
    assert.match(calls[0].systemInstruction, /PREVIOUS CHAPTER SUMMARY[^\n]*\n?[\s\S]*ซันนี่ตื่นขึ้นมาในที่แปลก/);
  });
  assert.equal((await call('GET', `/chapters/${second.id}`)).data.summary ?? '', '');

  const edited = await call('PUT', `/chapters/${first.id}`, { summary: '  สรุปที่แก้เอง  ' });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.summary, 'สรุปที่แก้เอง');
  assert.equal((await call('PUT', `/chapters/${first.id}`, { summary: 'x'.repeat(1001) })).status, 400);

  // แปลใหม่แล้วโมเดลไม่ส่งสรุป → สรุปเดิมยังอยู่
  await withFakeGemini('บทที่ 1: เริ่ม\n\nซันนี่ตื่น\n\n"ใคร"', async () => {
    await readNdjson(`/chapters/${first.id}/translate/stream?force=1`);
  });
  assert.equal((await call('GET', `/chapters/${first.id}`)).data.summary, 'สรุปที่แก้เอง');
  assert.equal((await call('PUT', `/chapters/${first.id}`, { summary: '' })).data.summary ?? '', '');
});

test('โน้ตสไตล์ที่ระบบเสนอ: ขอครั้งเดียวเมื่อยังไม่มีโน้ต · ใช้ / ทิ้ง', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Style Story', genres: ['สไตล์'] });
  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: THREE_CHAPTERS }] });
  const [first, second, third] = saved.added;

  await withFakeGemini('บทที่ 1\n\nซันนี่ตื่นขึ้น\n\n"ใคร"' + tail('สรุป', 'ซันนี่ใช้ "ฉัน"'), async (calls) => {
    await readNdjson(`/chapters/${first.id}/translate/stream`);
    assert.match(calls[0].systemInstruction, /<<<NMT_STYLE>>>/);
  });
  let current = (await call('GET', `/series/${series.id}`)).data;
  assert.equal(current.styleSuggestion, 'ซันนี่ใช้ "ฉัน"');
  assert.equal(current.styleSuggested, true);

  // เสนอแล้ว = ไม่ขออีก
  await withFakeGemini('บทที่ 2\n\nถนนยาวไกล' + tail('สรุป 2', 'อย่างอื่น'), async (calls) => {
    await readNdjson(`/chapters/${second.id}/translate/stream`);
    assert.doesNotMatch(calls[0].systemInstruction, /<<<NMT_STYLE>>>/);
  });
  assert.equal((await call('GET', `/series/${series.id}`)).data.styleSuggestion, 'ซันนี่ใช้ "ฉัน"');

  const accepted = await call('POST', `/series/${series.id}/style-suggestion/accept`);
  assert.equal(accepted.data.styleNote, 'ซันนี่ใช้ "ฉัน"');
  assert.equal(accepted.data.styleSuggestion ?? null, null);
  assert.equal((await call('POST', `/series/${series.id}/style-suggestion/accept`)).status, 400);

  // มีโน้ตแล้ว = ไม่ขอ
  await withFakeGemini('บทที่ 3\n\nจบแล้ว' + tail('สรุป 3'), async (calls) => {
    await readNdjson(`/chapters/${third.id}/translate/stream`);
    assert.doesNotMatch(calls[0].systemInstruction, /<<<NMT_STYLE>>>/);
  });

  // ทิ้ง
  const { data: other } = await call('POST', '/series', { name: 'Style Dismiss', genres: ['ทิ้ง'] });
  const { data: otherSaved } = await call('POST', `/series/${other.id}/chapters`, { items: [{ text: 'Chapter 1\n\nHello.' }] });
  await withFakeGemini('ตอน 1\n\nสวัสดี' + tail('สรุป', 'โน้ต'), async () => {
    await readNdjson(`/chapters/${otherSaved.added[0].id}/translate/stream`);
  });
  const dismissed = await call('DELETE', `/series/${other.id}/style-suggestion`);
  assert.equal(dismissed.data.styleSuggestion ?? null, null);
  assert.equal(dismissed.data.styleSuggested, true);
  assert.equal(dismissed.data.styleNote ?? '', '');
});

test('คำต้องห้าม: ตั้งในศัพท์ · อยู่ใน prompt · เตือนในตอนที่ใช้คำต้องห้าม', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Avoid Story', genres: ['ห้าม'] });
  const { data: entry } = await call('POST', `/series/${series.id}/glossary`, { source: 'caravan', target: 'ขบวนทาส' });
  assert.equal(entry.avoid, '');
  const updated = await call('PUT', `/glossary/${entry.id}`, { avoid: ' คาราวาน ,  กองคาราวาน,คาราวาน ' });
  assert.equal(updated.data.avoid, 'คาราวาน, กองคาราวาน');
  assert.equal((await call('PUT', `/glossary/${entry.id}`, { avoid: 5 })).status, 400);

  const { data: saved } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1\n\nThe caravan moved.' }] });
  const id = saved.added[0].id;
  await withFakeGemini('ตอน 1\n\nคาราวานเคลื่อนไป คาราวานช้า', async (calls) => {
    const { events } = await readNdjson(`/chapters/${id}/translate/stream`);
    assert.match(calls[0].systemInstruction, /never write: คาราวาน, กองคาราวาน/);
    assert.equal(events.at(-1).avoidHits?.[0]?.word, 'คาราวาน');
  });
  const chapter = (await call('GET', `/chapters/${id}`)).data;
  assert.deepEqual(chapter.avoidHits.map((h) => [h.source, h.word, h.count]), [['caravan', 'คาราวาน', 2]]);

  // นำเข้าพร้อมคำต้องห้าม
  const imported = await call('POST', `/series/${series.id}/glossary/import`, { text: 'wagon = เกวียน | term | ห้ามใช้: รถม้า, วากอน' });
  assert.equal(imported.status, 200);
  const wagon = (await call('GET', `/series/${series.id}/glossary`)).data.find((e) => e.source === 'wagon');
  assert.equal(wagon.avoid, 'รถม้า, วากอน');
});

test('เพิ่มตอนข้ามลำดับ: บท 62 ก่อน แล้วบท 17 → เรียงตามเลขบท', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Order Story' });
  const path = `/series/${series.id}/chapters`;
  await call('POST', path, { items: [{ text: 'Chapter 1: A\n\nOne.' }] });
  await call('POST', path, { items: [{ text: 'Chapter 62: Hide and Seek\n\nLate.' }] });
  const added = await call('POST', path, { items: [{ text: 'Chapter 17: Three Simple Words\n\nMiddle.' }] });
  assert.equal(added.data.added[0].position, 2);
  const list = (await call('GET', path)).data;
  assert.deepEqual(list.map((c) => c.number), [1, 17, 62]);
});
