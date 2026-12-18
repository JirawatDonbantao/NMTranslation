// เฟส 3 ก้อน B: ปุ่ม "เกลาบทนี้" · ผ่าน HTTP จริง · DB ในหน่วยความจำ · ตัวเรียกโมเดลปลอม (ไม่ออกเน็ต)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.GEMINI_MODELS = 'gemini-3.6-flash,gemini-3.8-flash';
delete process.env.NMT_DISABLE_GEMINI;

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const sql = require('./sql');
const modelClient = require('../src/services/modelClient');
const gemini = require('../src/services/geminiTranslate');
const { parseRefineResponse, pairParagraphs } = require('../src/services/refine');

let server;
let base;
const original = modelClient.callModel;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  modelClient.callModel = original;
  server.close();
});
test.beforeEach(async () => {
  await sql.exec('DELETE FROM api_usage; DELETE FROM model_state; DELETE FROM translation_cache;');
  gemini.resetBusy();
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

const stream = async (path) => {
  const response = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const text = await response.text();
  if (!response.ok) return { status: response.status, data: JSON.parse(text), events: [] };
  const events = text.trim().split('\n').map((l) => JSON.parse(l));
  return { status: response.status, events, last: events.at(-1) };
};

function fakeModel(behaviour) {
  const calls = [];
  modelClient.callModel = async (args) => {
    calls.push({ model: args.model.id, text: args.text, system: args.systemInstruction, thinking: args.thinking });
    const out = await behaviour(args, calls.length);
    if (out.text) args.onChunk?.(out.text);
    return { finishReason: 'STOP', usage: {}, chunksEmitted: out.text ? 1 : 0, ...out };
  };
  return calls;
}

const SOURCE = ['Chapter 3: Rain', '', 'The Spell woke.', '', '"Run," he said.', '', 'It was cold.'].join('\n');
const THAI = ['บทที่ 3: ฝน', 'มหาเวทตื่นขึ้น', '“วิ่ง” เขาพูด', 'มันเป็นสิ่งที่หนาว'];

let seq = 0;
// ตอนที่แปลแล้ว (ฉบับ AI = THAI) · เรื่องมีศัพท์ Spell → มนต์
async function translatedChapter() {
  seq += 1;
  const series = (await call('POST', '/series', { name: `Refine ${seq}`, styleNote: 'ผู้เล่าบุรุษที่สาม' })).data;
  await call('POST', `/series/${series.id}/glossary`, { source: 'Spell', target: 'มนต์', kind: 'term', avoid: 'มหาเวท' });
  const added = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] });
  const chapter = added.data.added[0];
  fakeModel(() => ({ text: `${THAI.join('\n\n')}\n<<<NMT_TERMS>>>\n[]\n<<<NMT_SUMMARY>>>\nสรุป` }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'done', run.last.error);
  return { series, chapter };
}

const SUGGEST = JSON.stringify([
  { index: 1, text: 'มนต์ตื่นขึ้น', reason: 'ศัพท์ไม่ตรง Glossary' },
  { index: 3, text: 'อากาศหนาวเหน็บ', reason: 'สำนวนแปล' },
]);

test('เกลา: ส่งคู่ต้นฉบับ/คำแปลรายย่อหน้า + Glossary + โน้ตสไตล์ ได้ข้อเสนอรายย่อหน้าเก็บไว้ในตอน (1 คำขอ)', async () => {
  const { chapter } = await translatedChapter();
  const calls = fakeModel(() => ({ text: SUGGEST }));
  const run = await stream(`/chapters/${chapter.id}/refine`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.equal(calls.length, 1);
  assert.match(calls[0].system, /REFINE/);
  assert.equal(calls[0].thinking, 'MEDIUM'); // ตรวจทานต้องคิดมากกว่าตอนแปล
  assert.match(calls[0].system, /Spell → มนต์/);
  assert.match(calls[0].system, /never write: มหาเวท/);
  assert.match(calls[0].system, /ผู้เล่าบุรุษที่สาม/);
  assert.match(calls[0].text, /\[1\]\nSRC: The Spell woke\.\nTH: มหาเวทตื่นขึ้น/);
  assert.ok(run.events.some((e) => e.type === 'attempt'));

  const items = run.last.refine.items;
  assert.deepEqual(
    items.map((i) => [i.index, i.original, i.text]),
    [
      [1, 'มหาเวทตื่นขึ้น', 'มนต์ตื่นขึ้น'],
      [3, 'มันเป็นสิ่งที่หนาว', 'อากาศหนาวเหน็บ'],
    ]
  );
  assert.equal(run.last.refine.model.id, 'gemini-3.6-flash');
  // เก็บใน DB · คำแปลยังไม่ถูกแตะจนกว่าผู้ใช้กดรับ
  const saved = (await call('GET', `/chapters/${chapter.id}`)).data;
  assert.equal(saved.refine.items.length, 2);
  assert.equal(saved.editedTranslation, null);
});

test('รับบางข้อ → แทนเฉพาะย่อหน้านั้นในฉบับแก้ (ฉบับ AI อยู่ครบ) · ข้อที่เหลือยังค้างให้ตัดสิน · ไม่รับ = ทิ้ง', async () => {
  const { chapter } = await translatedChapter();
  fakeModel(() => ({ text: SUGGEST }));
  await stream(`/chapters/${chapter.id}/refine`);

  const first = await call('POST', `/chapters/${chapter.id}/refine/resolve`, { accept: [1] });
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.applied, [1]);
  assert.equal(first.data.chapter.editedTranslation, ['บทที่ 3: ฝน', 'มนต์ตื่นขึ้น', '“วิ่ง” เขาพูด', 'มันเป็นสิ่งที่หนาว'].join('\n\n'));
  assert.equal(first.data.chapter.aiTranslation, THAI.join('\n\n'));
  assert.deepEqual(first.data.chapter.editedParagraphs, [1]);
  assert.deepEqual(first.data.chapter.refine.items.map((i) => i.index), [3]);

  const second = await call('POST', `/chapters/${chapter.id}/refine/resolve`, { reject: [3] });
  assert.deepEqual(second.data.applied, []);
  assert.equal(second.data.chapter.refine, null);
  assert.match(second.data.chapter.editedTranslation, /มันเป็นสิ่งที่หนาว/);
});

test('รับทั้งหมด · ย่อหน้าที่ผู้ใช้แก้เองหลังกดเกลา ไม่ถูกทับ (คืนเป็น stale)', async () => {
  const { chapter } = await translatedChapter();
  fakeModel(() => ({ text: SUGGEST }));
  await stream(`/chapters/${chapter.id}/refine`);
  await call('PUT', `/chapters/${chapter.id}/paragraphs/3`, { text: 'หนาวจับใจ' });

  const res = await call('POST', `/chapters/${chapter.id}/refine/resolve`, { acceptAll: true });
  assert.deepEqual(res.data.applied, [1]);
  assert.deepEqual(res.data.stale, [3]);
  assert.equal(res.data.chapter.text, ['บทที่ 3: ฝน', 'มนต์ตื่นขึ้น', '“วิ่ง” เขาพูด', 'หนาวจับใจ'].join('\n\n'));
  assert.equal(res.data.chapter.refine, null);
});

test('แปลใหม่ทั้งตอน → ข้อเสนอเกลาเก่าถูกล้าง', async () => {
  const { chapter } = await translatedChapter();
  fakeModel(() => ({ text: SUGGEST }));
  await stream(`/chapters/${chapter.id}/refine`);
  fakeModel(() => ({ text: `${THAI.join('\n\n')}\n<<<NMT_TERMS>>>\n[]` }));
  await stream(`/chapters/${chapter.id}/translate/stream?force=1`);
  assert.equal((await call('GET', `/chapters/${chapter.id}`)).data.refine, null);
});

test('เกลาไม่ได้: ยังไม่มีคำแปล / ย่อหน้าไม่เท่าต้นฉบับ / AI ตอบไม่เป็น JSON (ไม่บันทึกอะไร)', async () => {
  const series = (await call('POST', '/series', { name: 'Refine bad' })).data;
  const fresh = (await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] })).data.added[0];
  const none = await stream(`/chapters/${fresh.id}/refine`);
  assert.equal(none.status, 409);

  const { chapter } = await translatedChapter();
  await call('PUT', `/chapters/${chapter.id}/translation`, { text: 'บทที่ 3: ฝน\n\nรวมย่อหน้า', allowMismatch: true });
  const calls = fakeModel(() => ({ text: SUGGEST }));
  const mismatch = await stream(`/chapters/${chapter.id}/refine`);
  assert.equal(mismatch.last.type, 'error');
  assert.match(mismatch.last.error, /จำนวนย่อหน้า/);
  assert.equal(calls.length, 0); // ไม่เสียโควตา

  const other = await translatedChapter();
  fakeModel(() => ({ text: 'ขอโทษ ฉันช่วยไม่ได้' }));
  const bad = await stream(`/chapters/${other.chapter.id}/refine`);
  assert.equal(bad.last.type, 'error');
  assert.match(bad.last.error, /JSON/);
  assert.equal((await call('GET', `/chapters/${other.chapter.id}`)).data.refine, null);

  const nothing = await call('POST', `/chapters/${other.chapter.id}/refine/resolve`, { acceptAll: true });
  assert.equal(nothing.status, 409);
});

test('AI ไม่พบจุดแก้ ([]) → เก็บเป็นข้อเสนอว่าง (หน้าเว็บบอก "ไม่พบจุดที่ต้องแก้")', async () => {
  const { chapter } = await translatedChapter();
  fakeModel(() => ({ text: '[]' }));
  const run = await stream(`/chapters/${chapter.id}/refine`);
  assert.deepEqual(run.last.refine.items, []);
  const cleared = await call('POST', `/chapters/${chapter.id}/refine/resolve`, { rejectAll: true });
  assert.equal(cleared.data.chapter.refine, null);
});

test('parseRefineResponse: ตัด ```json · ทิ้งเลขย่อหน้าผิด/ซ้ำ/ว่าง/เหมือนเดิม · รวมหลายบรรทัดเป็นบรรทัดเดียว · ใส่ “ ” ตามต้นฉบับ', async () => {
  const pairs = pairParagraphs(SOURCE, THAI.join('\n\n'));
  const raw =
    '```json\n' +
    JSON.stringify([
      { index: 9, text: 'ไม่มีย่อหน้านี้', reason: 'x' },
      { index: 2, text: '"วิ่ง!"\nเขาตะโกน', reason: 'บทพูด' },
      { index: 2, text: 'ซ้ำ', reason: 'ซ้ำ' },
      { index: 0, text: 'บทที่ 3: ฝน', reason: 'เหมือนเดิม' },
      { index: 1, text: '  ', reason: 'ว่าง' },
      { index: '3', text: 'หนาว', reason: 42 },
    ]) +
    '\n```';
  const items = parseRefineResponse(raw, pairs);
  assert.deepEqual(
    items.map((i) => [i.index, i.text, i.reason]),
    [
      [2, '“วิ่ง!” เขาตะโกน', 'บทพูด'],
      [3, 'หนาว', ''],
    ]
  );
});

// เฟส 3.8 C: ขอ AI ช่วยย่อหน้านี้ — แปลย่อหน้าเดียว ใช้ย่อหน้าก่อนหน้าเป็นบริบท ไม่บันทึกเอง
test('ขอ AI ช่วยย่อหน้า: ส่งเฉพาะย่อหน้านั้น + บริบท 2 ย่อหน้าก่อน + Glossary · ได้ข้อเสนอ 1 บรรทัด ไม่แตะคำแปลเดิม', async () => {
  const { chapter } = await translatedChapter();
  const calls = fakeModel(() => ({ text: 'อากาศหนาว\nเยือก' }));
  const run = await stream(`/chapters/${chapter.id}/paragraphs/3/suggest`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.equal(run.last.result?.text ?? run.last.text, 'อากาศหนาว เยือก');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, 'It was cold.');
  assert.match(calls[0].system, /SINGLE PARAGRAPH TASK/);
  assert.match(calls[0].system, /SRC: "Run," he said\.\nTH: “วิ่ง” เขาพูด/);
  assert.match(calls[0].system, /Spell → มนต์/, 'ศัพท์ในย่อหน้าบริบทเข้า Glossary ด้วย');
  const after = await call('GET', `/chapters/${chapter.id}`);
  assert.equal(after.data.editedTranslation ?? null, null, 'ไม่บันทึกเอง');
  assert.equal((await stream(`/chapters/${chapter.id}/paragraphs/99/suggest`)).last.type, 'error');
});

// 4.9: ข้อเสนอเกลาขึ้นทีละข้อระหว่าง AI ยังตอบไม่จบ (ไม่ต้องรอทั้งรายการ)
test('เกลาแบบทยอย: ข้อเสนอที่ครบแล้วส่งออกทันทีระหว่างสตรีม · ผลรวมตรงกับตัวอ่านทั้งก้อน · ข้อความมี { } " ไม่สับสน', () => {
  const { createRefineItemStream } = require('../src/services/refine');
  const pairs = pairParagraphs('A.\n\nB "x".\n\nC.', 'ก\n\nข\n\nค');
  const reply = '```json\n[{"index": 1, "text": "ข “เอ็กซ์” {วงเล็บ} \\"ยก\\"", "reason": "แก้ {คำ}"},\n {"index": 9, "text": "ไม่มีย่อหน้านี้"}, {"index": 0, "text": "ก ใหม่", "reason": "ชัดขึ้น"}]\n```';
  const seen = [];
  let pushedAt = [];
  const stream = createRefineItemStream(pairs, (item) => seen.push({ item, after: pushedAt.length }));
  for (let i = 0; i < reply.length; i += 5) {
    pushedAt.push(i);
    stream.push(reply.slice(i, i + 5));
  }
  const whole = parseRefineResponse(reply, pairs);
  assert.deepEqual(seen.map((s) => s.item.index), [1, 0]);
  assert.deepEqual([...seen.map((s) => s.item)].sort((a, b) => a.index - b.index), whole);
  assert.ok(seen[0].after < pushedAt.length, 'ข้อแรกต้องออกก่อนสตรีมจบ');
});
