// ปริมาณข้อมูลที่ดึงออกจากฐานข้อมูล (แผนฟรีจำกัดต่อเดือน): ถามซ้ำ = ไม่ดึงเนื้อเรื่องใหม่ · แก้อะไรไปต้องเห็นทันที
process.env.NMT_DB = 'pglite';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');

// นับไบต์ของทุกแถวที่ฐานข้อมูลส่งกลับ
let bytes = 0;
const sizeOf = (v) => (v == null ? 0 : v instanceof Uint8Array ? v.length : Buffer.byteLength(typeof v === 'object' ? JSON.stringify(v) : String(v)));
const query = PGlite.prototype.query;
PGlite.prototype.query = async function counted(...args) {
  const result = await query.apply(this, args);
  for (const row of result.rows) for (const v of Object.values(row)) bytes += sizeOf(v);
  return result;
};

const app = require('../index');
const db = require('../src/db/client');
const sql = require('./sql');
const chapterRepo = require('../src/db/chapterRepo');
const seriesRepo = require('../src/db/glossaryRepo');

let server;
let base;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => {
  server.close();
  await db.close();
});
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
const cost = async (path) => {
  bytes = 0;
  const { status, data } = await call('GET', path);
  assert.equal(status, 200, path);
  return { bytes, data };
};

const COUNT = 12;
const FILLER = 'The lamp keeper walked along the quiet harbour and counted every light. '.repeat(100); // ~7 KB ต่อตอน
let n = 0;
async function story({ translated = true } = {}) {
  const series = (await call('POST', '/series', { name: `Traffic ${++n}` })).data;
  const items = Array.from({ length: COUNT }, (_, i) => ({ text: `Chapter ${i + 1}: Night ${i + 1}\n\nVarrow lit lamp ${i + 1}.\n\n${FILLER}` }));
  const { added } = (await call('POST', `/series/${series.id}/chapters`, { items })).data;
  assert.equal(added.length, COUNT);
  if (translated) await sql.run("UPDATE chapters SET status = 'done', ai_translation = 'บทที่ 1: คืน' || chr(10) || chr(10) || 'วาร์โรว์จุดตะเกียง' || chr(10) || chr(10) || 'คนเฝ้าตะเกียงเดินไป' WHERE series_id = ?", [series.id]);
  const entry = (await call('POST', `/series/${series.id}/glossary`, { source: 'Varrow', target: 'วาร์โรว์', kind: 'character' })).data;
  return { id: series.id, url: `/series/${series.id}`, ids: added.map((c) => c.id), entry };
}
const ONE = FILLER.length;

test('ถามสถานะคิว: ไม่ดึงต้นฉบับของตอนที่รออยู่ (หน้าเว็บถามทุก 3 วินาที)', async () => {
  const s = await story({ translated: false });
  await sql.run("UPDATE chapters SET status = 'queued', queued_at = 1 WHERE series_id = ?", [s.id]);
  const first = await cost(`${s.url}/queue`);
  assert.equal(first.data.queued, COUNT);
  assert.equal(first.data.estimate.queuedRequests, COUNT / 3);
  assert.ok(first.bytes < ONE, `ดึง ${first.bytes} ไบต์`);
});

test('คิวหยิบตอนไปแปล: ดึงต้นฉบับเฉพาะตอนที่จะแปลรอบนี้', async () => {
  const s = await story({ translated: false });
  await sql.run("UPDATE chapters SET status = 'queued', queued_at = 1 WHERE series_id = ?", [s.id]);
  bytes = 0;
  const queued = await chapterRepo.listQueued(s.id);
  assert.equal(queued.length, COUNT);
  assert.ok(bytes < ONE, `ดึง ${bytes} ไบต์`);
});

test('ดูศัพท์ / สำนวน / ตัวละคร / ดาวน์โหลด: ครั้งถัดไปไม่ดึงเนื้อเรื่องซ้ำ', async () => {
  const s = await story();
  await cost(`${s.url}/style-rules`);
  for (const path of [`/glossary/${s.entry.id}/usage`, `${s.url}/style-rules`, `${s.url}/characters`, `${s.url}/characters/merge-suggestions`, `${s.url}/book`]) {
    const again = await cost(path);
    assert.ok(again.bytes < ONE, `${path} ดึง ${again.bytes} ไบต์`);
  }
});

test('แก้ตอนเดียว: ดึงใหม่เฉพาะตอนนั้น และเห็นของใหม่ทันที', async () => {
  const s = await story();
  await cost(`${s.url}/book`);
  assert.equal((await call('PUT', `/chapters/${s.ids[2]}/paragraphs/1`, { text: 'วาร์โรว์จุดตะเกียงดวงใหม่' })).status, 200);
  const book = await cost(`${s.url}/book`);
  assert.ok(book.bytes < ONE * 2, `ดึง ${book.bytes} ไบต์`);
  assert.match(book.data.chapters[2].paragraphs.join('|'), /ดวงใหม่/);
  assert.doesNotMatch(book.data.chapters[1].paragraphs.join('|'), /ดวงใหม่/);
});

test('ลบ กู้คืน เพิ่มตอน แปลเพิ่ม: จำนวนบทที่เจอศัพท์ตรงเสมอ', async () => {
  const s = await story();
  const usage = async () => (await call('GET', `/glossary/${s.entry.id}/usage`)).data.count;
  const inCharacters = async () => (await call('GET', `${s.url}/characters`)).data[0].chapterCount;
  const both = async (expected) => assert.deepEqual([await usage(), await inCharacters()], [expected, expected]);
  await both(COUNT);
  await call('DELETE', `/chapters/${s.ids[0]}`);
  await both(COUNT - 1);
  await call('POST', `/chapters/${s.ids[0]}/restore`);
  await both(COUNT);
  const { added } = (await call('POST', `${s.url}/chapters`, { items: [{ text: 'Chapter 13: Dawn\n\nVarrow slept.' }] })).data;
  await both(COUNT); // ยังไม่แปล = ไม่นับ
  await sql.run("UPDATE chapters SET status = 'done', ai_translation = 'บทที่ 13: รุ่งสาง' WHERE id = ?", [added[0].id]);
  await both(COUNT + 1);
});

test('ยกเลิกกลางธุรกรรม: ไม่จำข้อความที่ไม่ได้บันทึก', async () => {
  const s = await story();
  const texts = async () => (await chapterRepo.listTexts(s.id)).map((c) => c.text);
  const before = await texts();
  await assert.rejects(
    db.tx(async () => {
      await db.run("UPDATE chapters SET edited_translation = 'ร่าง 1' WHERE series_id = ?", [s.id]);
      assert.equal((await texts())[0], 'ร่าง 1');
      await db.run("UPDATE chapters SET edited_translation = 'ร่าง 2' WHERE series_id = ?", [s.id]);
      assert.equal((await texts())[0], 'ร่าง 2');
      throw new Error('undo');
    }),
    /undo/
  );
  assert.deepEqual(await texts(), before);
});

test('รายการตอนและคลังศัพท์: ไม่เปลี่ยน = ไม่ดึงซ้ำ · เปลี่ยนแล้วเห็นทันที', async () => {
  const s = await story();
  await call('POST', `${s.url}/glossary`, { source: 'Harbour', target: 'ท่าเรือ', note: 'น'.repeat(2000) });
  for (const path of [`${s.url}/chapters`, `${s.url}/glossary`]) {
    const first = await cost(path);
    const again = await cost(path);
    assert.deepEqual(again.data, first.data);
    assert.ok(again.bytes < first.bytes / 2, `${path} ${first.bytes} → ${again.bytes} ไบต์`);
  }
  await call('PUT', `/chapters/${s.ids[1]}`, { nameTh: 'ชื่อใหม่' });
  await call('POST', `/chapters/${s.ids[1]}/flags`, { paragraphIndex: 1, reason: 'name' });
  const list = (await call('GET', `${s.url}/chapters`)).data;
  assert.equal(list[1].flagCount, 1);
  assert.equal(list[0].flagCount, 0);
  assert.match(list[1].titleTh, /ชื่อใหม่/);
  await call('PUT', `/glossary/${s.entry.id}`, { target: 'วาโรว์' });
  assert.equal((await call('GET', `${s.url}/glossary`)).data.find((e) => e.id === s.entry.id).target, 'วาโรว์');
  // ผู้เรียกแก้ผลลัพธ์ของตัวเอง ต้องไม่ติดไปในของที่จำไว้
  (await seriesRepo.listEntries(s.id))[0].target = 'เสีย';
  assert.ok((await seriesRepo.listEntries(s.id)).every((e) => e.target !== 'เสีย'));
});

test('รูปปกและรูปตัวละคร: ดูซ้ำไม่ดึงรูปใหม่ · เปลี่ยน/ลบแล้วเห็นทันที', async () => {
  const s = await story();
  const image = (fill) => {
    const data = Buffer.alloc(20_000, fill);
    data.write('RIFF', 0, 'latin1');
    data.writeUInt32LE(data.length - 8, 4);
    data.write('WEBP', 8, 'latin1');
    return data;
  };
  const url = (data) => ({ dataUrl: `data:image/webp;base64,${data.toString('base64')}` });
  for (const path of [`${s.url}/cover`, `/glossary/${s.entry.id}/image`]) {
    assert.equal((await call('PUT', path, url(image(1)))).status, 200);
    await cost(path);
    const again = await cost(path);
    assert.ok(again.data.equals(image(1)));
    assert.ok(again.bytes < 5000, `${path} ดึง ${again.bytes} ไบต์`);
    await call('PUT', path, url(image(2)));
    assert.ok((await cost(path)).data.equals(image(2)));
    await call('DELETE', path);
    assert.equal((await call('GET', path)).status, 404);
  }
});

test('เปิดพร้อมกันหลายหน้า: ดึงเนื้อเรื่องรอบเดียว ได้คำตอบเหมือนกัน', async () => {
  const s = await story();
  bytes = 0;
  const all = await Promise.all(Array.from({ length: 5 }, () => call('GET', `/glossary/${s.entry.id}/usage`)));
  assert.ok(all.every((r) => r.data.count === COUNT));
  assert.ok(bytes < ONE * COUNT * 1.5, `ดึง ${bytes} ไบต์`);
});
