// ถังขยะตอน (เฟส 4.3d): ลบ = ซ่อน 30 วัน กู้คืนได้ แล้วลบจริง · ตอนในถังไม่นับสถิติ ไม่เข้าคิว ไม่ส่งออก
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const chapterRepo = require('../src/db/chapterRepo');
const sql = require('./sql');

let server;
let base;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
};
let n = 0;
async function story(count) {
  const series = (await call('POST', '/series', { name: `Trash ${++n}` })).data;
  const items = Array.from({ length: count }, (_, i) => ({ text: `Chapter ${i + 1}: T${n}\n\nLine ${i} of ${n}.` }));
  const { added } = (await call('POST', `/series/${series.id}/chapters`, { items })).data;
  for (const c of added) await sql.run("UPDATE chapters SET status = 'done', ai_translation = ? WHERE id = ?", [`บทที่ ${c.number}: ท\n\nบรรทัด ${c.number}`, c.id]);
  return { url: `/series/${series.id}`, seriesId: series.id, ids: added.map((c) => c.id) };
}

test('ลบแล้วหายจากรายการ สถิติ ส่งออก และอ่านตรงไม่ได้ · อยู่ในถังพร้อมวันลบจริง', async () => {
  const { url, ids } = await story(3);
  await call('POST', `/chapters/${ids[1]}/flags`, { paragraphIndex: 1, reason: 'other' });
  await call('PUT', `${url}/progress`, { chapterId: ids[1], percent: 0.5 });
  assert.equal((await call('DELETE', `/chapters/${ids[1]}`)).status, 204);
  assert.deepEqual((await call('GET', `${url}/chapters`)).data.map((c) => c.id), [ids[0], ids[2]]);
  const series = (await call('GET', url)).data;
  assert.deepEqual([series.chapterCount, series.doneCount, series.flagCount, series.lastRead], [2, 2, 0, null]);
  assert.equal((await call('GET', `/chapters/${ids[1]}`)).status, 404);
  assert.equal((await call('GET', `/chapters/${ids[0]}`)).data.nextId, ids[2], 'ปุ่มตอนถัดไปข้ามตอนในถัง');
  assert.equal((await call('GET', `${url}/book`)).data.chapters.length, 2);
  assert.deepEqual((await call('GET', `${url}/flags`)).data, []);
  const trash = (await call('GET', `${url}/trash`)).data;
  assert.equal(trash.days, 30);
  assert.deepEqual(trash.chapters.map((c) => [c.id, c.hasTranslation]), [[ids[1], true]]);
  assert.ok(Math.abs(trash.chapters[0].purgeAt - trash.chapters[0].deletedAt - 30 * 86_400_000) < 5);
  assert.equal((await call('DELETE', `/chapters/${ids[1]}`)).status, 404, 'ลบซ้ำ = ไม่พบ');
});

test('กู้คืน: กลับที่เดิมตามเลขบท คำแปลและที่แจ้งอยู่ครบ', async () => {
  const { url, ids } = await story(3);
  await call('POST', `/chapters/${ids[0]}/flags`, { paragraphIndex: 1, reason: 'name' });
  await call('DELETE', `/chapters/${ids[0]}`);
  const restored = await call('POST', `/chapters/${ids[0]}/restore`);
  assert.equal(restored.status, 200);
  assert.deepEqual((await call('GET', `${url}/chapters`)).data.map((c) => c.id), ids);
  const view = (await call('GET', `/chapters/${ids[0]}`)).data;
  assert.deepEqual([view.hasTranslation, view.flags.length], [true, 1]);
  assert.equal((await call('POST', `/chapters/${ids[0]}/restore`)).status, 404, 'ไม่ได้อยู่ในถังแล้ว');
});

test('ลบถาวรได้เฉพาะตอนในถัง · ล้างถัง · ครบ 30 วันลบจริงเอง', async () => {
  const { url, ids } = await story(4);
  assert.equal((await call('DELETE', `/chapters/${ids[0]}/permanent`)).status, 404, 'ตอนที่ยังใช้อยู่ลบถาวรตรงๆ ไม่ได้');
  for (const id of ids.slice(0, 3)) await call('DELETE', `/chapters/${id}`);
  assert.equal((await call('DELETE', `/chapters/${ids[0]}/permanent`)).status, 204);
  await sql.run('UPDATE chapters SET deleted_at = ? WHERE id = ?', [Date.now() - 31 * 86_400_000, ids[1]]);
  assert.deepEqual((await call('GET', `${url}/trash`)).data.chapters.map((c) => c.id), [ids[2]], 'เกิน 30 วันหายไปเอง');
  assert.equal((await call('DELETE', `${url}/trash`)).data.removed, 1);
  assert.equal((await sql.get('SELECT COUNT(*) AS n FROM chapters WHERE series_id = (SELECT series_id FROM chapters WHERE id = ?)', [ids[3]])).n, 1);
  assert.equal(await chapterRepo.purgeExpired(), 0);
});

test('ตอนในคิวถูกลบ → ออกจากคิว · คิวไม่หยิบตอนในถัง', async () => {
  const { url, ids } = await story(2);
  await sql.run("UPDATE chapters SET ai_translation = NULL, status = 'draft' WHERE id IN (?, ?)", ids);
  const queue = require('../src/services/queueWorker');
  await queue.cancel(Number(url.split('/')[2]));
  await chapterRepo.enqueue(Number(url.split('/')[2]), ids);
  await call('DELETE', `/chapters/${ids[0]}`);
  const row = await sql.get('SELECT status, queued_at FROM chapters WHERE id = ?', [ids[0]]);
  assert.deepEqual([row.status, row.queued_at], ['draft', null]);
  assert.deepEqual((await chapterRepo.listQueued(Number(url.split('/')[2]))).map((c) => c.id), [ids[1]]);
  await queue.cancel(Number(url.split('/')[2]));
  assert.deepEqual((await chapterRepo.listUntranslated(Number(url.split('/')[2]))).map((c) => c.id), [ids[1]]);
});

test('เพิ่มตอนที่ต้นฉบับตรงกับตอนในถัง → บอกว่าอยู่ในถัง (ไม่เพิ่มซ้ำ) · แปลด่วนข้อความเดิม = กู้ตอนนั้นกลับ', async () => {
  const { url, seriesId, ids } = await story(1);
  const text = `Chapter 1: T${n}\n\nLine 0 of ${n}.`;
  await call('DELETE', `/chapters/${ids[0]}`);
  const again = await call('POST', `${url}/chapters`, { items: [{ text }] });
  assert.deepEqual(again.data.duplicates.map((d) => [d.existingId, d.inTrash]), [[ids[0], true]]);
  const id = await chapterRepo.ensureChapter(seriesId, { title: 'Chapter 1', number: 1, text, hash: require('../src/utils/chapters').hashSource(text) });
  assert.equal(id, ids[0]);
  assert.deepEqual((await call('GET', `${url}/chapters`)).data.map((c) => c.id), [ids[0]]);
});

test('ตัวละคร/ศัพท์: นับบทไม่รวมตอนในถัง', async () => {
  const { url, ids } = await story(2);
  await sql.run('UPDATE chapters SET source_text = ? WHERE id = ?', ['Chapter 1: A\n\nNephis smiled.', ids[0]]);
  await sql.run('UPDATE chapters SET source_text = ? WHERE id = ?', ['Chapter 2: B\n\nNephis left.', ids[1]]);
  const entry = (await call('POST', `${url}/glossary`, { source: 'Nephis', target: 'เนฟิส', kind: 'character' })).data;
  assert.equal((await call('GET', `/glossary/${entry.id}/usage`)).data.count, 2);
  await call('DELETE', `/chapters/${ids[1]}`);
  assert.equal((await call('GET', `/glossary/${entry.id}/usage`)).data.count, 1);
  assert.equal((await call('GET', `${url}/characters`)).data.find((c) => c.id === entry.id).chapterCount, 1);
});

// ตรวจก่อน 4.8 (9 ธ.ค. 2026 · CI Postgres จริงจับได้): คิวหยิบตอนไปแล้ว (กำลังแปล) แล้วผู้ใช้กดหยุดคิว/บัญชีถูกระงับในจังหวะนั้น
// → งานที่ค้างล้มแบบ "รอแล้วลองใหม่" (ไม่มีคีย์/โควตาหมด/ล่ม) แล้วเรียก requeue = ตอนกลับเข้าคิวทั้งที่หยุดไปแล้ว
test('หยุดคิวระหว่างที่ตอนกำลังแปล → งานที่ค้างคืนสถานะเดิม ไม่กลับเข้าคิว', async () => {
  const { url, ids } = await story(1);
  const seriesId = Number(url.split('/')[2]);
  await sql.run("UPDATE chapters SET ai_translation = NULL, status = 'draft' WHERE id = ?", [ids[0]]);
  await chapterRepo.enqueue(seriesId, ids);
  assert.ok(await chapterRepo.claimQueued(ids[0])); // คิวหยิบไปแล้ว
  await chapterRepo.dequeueAll(seriesId); // ผู้ใช้กดหยุด
  await chapterRepo.requeue(ids[0]); // งานที่ค้างล้มแบบรอแล้วลองใหม่
  const row = await sql.get('SELECT status, queued_at FROM chapters WHERE id = ?', [ids[0]]);
  assert.deepEqual([row.status, row.queued_at], ['draft', null]);
  assert.deepEqual(await chapterRepo.queueCounts(seriesId), { queued: 0, translating: 0 });
});

// ตรวจก่อน 4.8 ต11 (10 ธ.ค. 2026 · CI Postgres จริงล้มเป็นบางรอบ): งานที่ค้างเรียก requeue *ระหว่าง* คำสั่งของ dequeueAll
// (Postgres หลายการเชื่อมต่อ ทำงานแทรกกันได้) → ตอนกลับเป็น 'queued' หลังคำสั่งแรกผ่านไปแล้ว คำสั่งที่สองหาไม่เจอ ตอนค้างในคิว
// จำลองจังหวะนั้น: แทรก requeue หลังคำสั่งแรกของ dequeueAll
test('หยุดคิว: งานที่ค้างคืนตอนเข้าคิวกลางจังหวะหยุด → ตอนไม่ค้างในคิว', async () => {
  const db = require('../src/db/client');
  const { url, ids } = await story(1);
  const seriesId = Number(url.split('/')[2]);
  await sql.run("UPDATE chapters SET ai_translation = NULL, status = 'draft' WHERE id = ?", [ids[0]]);
  await chapterRepo.enqueue(seriesId, ids);
  assert.ok(await chapterRepo.claimQueued(ids[0])); // คิวหยิบไปแล้ว
  const run = db.run;
  let armed = true;
  db.run = async (...args) => {
    const result = await run.apply(db, args);
    if (armed) {
      armed = false;
      await chapterRepo.requeue(ids[0]); // งานที่ค้างล้มแบบรอแล้วลองใหม่ ตรงจังหวะนี้
    }
    return result;
  };
  try {
    await chapterRepo.dequeueAll(seriesId); // ผู้ใช้กดหยุด / บัญชีถูกระงับ
  } finally {
    db.run = run;
  }
  await chapterRepo.requeue(ids[0]); // ถ้ายังกำลังแปลอยู่ งานที่ค้างจะคืนทีหลัง
  const row = await sql.get('SELECT status, queued_at FROM chapters WHERE id = ?', [ids[0]]);
  assert.deepEqual([row.status, row.queued_at], ['draft', null]);
  assert.deepEqual(await chapterRepo.queueCounts(seriesId), { queued: 0, translating: 0 });
});
