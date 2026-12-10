// เฟส 3.8 B: โหมดแปลเอง (ไม่ใช้ AI)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');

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

const SOURCE = 'Chapter 3: Test\n\nFirst line here.\n\nSecond line here.';

test('แปลเอง: เริ่ม → ความคืบหน้า 0/3 → แปลทีละย่อหน้า → 3/3 · อ่านได้ในรายการ', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Manual Series' });
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] });
  const id = added.added[0].id;

  const started = await call('POST', `/chapters/${id}/manual`);
  assert.equal(started.status, 200);
  assert.equal(started.data.manual, true);
  assert.deepEqual(started.data.manualProgress, { done: 0, total: 3, untranslated: [0, 1, 2] });
  assert.deepEqual(started.data.leftovers, [], 'ย่อหน้าที่ยังไม่แปล (อังกฤษ) ไม่นับเป็นคำหลุด');
  assert.equal((await call('POST', `/chapters/${id}/manual`)).status, 409, 'เริ่มซ้ำไม่ได้');

  await call('PUT', `/chapters/${id}/paragraphs/0`, { text: 'บทที่ 3: ทดสอบ' });
  const one = await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'บรรทัดแรก' });
  assert.deepEqual(one.data.manualProgress, { done: 2, total: 3, untranslated: [2] });
  const all = await call('PUT', `/chapters/${id}/paragraphs/2`, { text: 'บรรทัดที่สอง' });
  assert.equal(all.data.manualProgress.done, 3);
  assert.equal(all.data.titleTh, 'บทที่ 3: ทดสอบ');

  // ล้างย่อหน้า (revert) ในโหมดแปลเอง = กลับเป็นต้นฉบับ นับเป็นยังไม่แปล · แล้วพิมพ์ใหม่ได้
  const cleared = await call('PUT', `/chapters/${id}/paragraphs/2`, { revert: true });
  assert.deepEqual(cleared.data.manualProgress, { done: 2, total: 3, untranslated: [2] });
  await call('PUT', `/chapters/${id}/paragraphs/2`, { text: 'บรรทัดที่สอง' });
  // ย้อนการบันทึก = ส่งข้อความเดิมกลับไป (หน้าเว็บจำไว้)
  const undone = await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'First line here.' });
  assert.deepEqual(undone.data.manualProgress.untranslated, [1]);
  await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'บรรทัดแรก' });

  const list = await call('GET', `/series/${series.id}/chapters`);
  const item = list.data.find((c) => c.id === id);
  assert.equal(item.hasTranslation, true, 'ตอนที่แปลเองอ่านได้');
  assert.equal(item.manual, true);
});

test('ตอนที่ AI แปลล้ม แล้วเริ่มแปลเอง → ป้าย "แปลไม่สำเร็จ" และข้อความ error เดิมหาย', async () => {
  const chapterRepo = require('../src/db/chapterRepo');
  const { data: series } = await call('POST', '/series', { name: 'Manual After Failure' });
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] });
  const id = added.added[0].id;
  await chapterRepo.markFailed(id, 'Gemini คนใช้เยอะ ให้ลองใหม่ในสักครู่');
  assert.equal((await call('GET', `/chapters/${id}`)).data.status, 'failed');

  const started = await call('POST', `/chapters/${id}/manual`);
  assert.equal(started.status, 200);
  assert.equal(started.data.status, 'draft', 'แปลเองแล้วไม่นับเป็นตอนที่ล้ม');
  assert.equal(started.data.error, null, 'ข้อความ error จากรอบ AI ที่ล้มต้องหาย');

  const saved = await call('PUT', `/chapters/${id}/translation`, { text: 'บทที่ 3: ทดสอบ\n\nบรรทัดแรก\n\nบรรทัดที่สอง' });
  assert.equal(saved.data.status, 'draft');
  assert.equal(saved.data.error, null);
  const item = (await call('GET', `/series/${series.id}/chapters`)).data.find((c) => c.id === id);
  assert.equal(item.status, 'draft', 'รายการตอนไม่ขึ้น "แปลไม่สำเร็จ"');
  assert.equal(item.error, null);
});

test('ทิ้งที่แก้ทั้งตอน = เลิกแปลเอง กลับเป็นยังไม่แปล · ตอนที่มีคำแปล AI แล้วเริ่มแปลเองไม่ได้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Manual Series 2' });
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] });
  const id = added.added[0].id;
  await call('POST', `/chapters/${id}/manual`);
  const cleared = await call('DELETE', `/chapters/${id}/translation`);
  assert.equal(cleared.data.manual, false);
  assert.equal(cleared.data.hasTranslation, false);
  assert.equal(cleared.data.manualProgress, null);
});

test('รายการตอนบอกความคืบหน้าแปลเอง (manualCounts) · แปลครบแล้ว done = total', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Manual Series 3' });
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] });
  const id = added.added[0].id;
  await call('POST', `/chapters/${id}/manual`);
  await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'บรรทัดแรก' });
  let item = (await call('GET', `/series/${series.id}/chapters`)).data.find((c) => c.id === id);
  assert.deepEqual(item.manualCounts, { done: 1, total: 3 });
  await call('PUT', `/chapters/${id}/paragraphs/0`, { text: 'บทที่ 3: ทดสอบ' });
  await call('PUT', `/chapters/${id}/paragraphs/2`, { text: 'บรรทัดที่สอง' });
  item = (await call('GET', `/series/${series.id}/chapters`)).data.find((c) => c.id === id);
  assert.deepEqual(item.manualCounts, { done: 3, total: 3 });
});

// ---------- เฟส 3.9 A: แปลเอง + AI รวมกัน ----------
const chapterRepo = require('../src/db/chapterRepo');
const AI = 'บทที่ 3: ทดสอบเอไอ\n\nเอไอบรรทัดแรก\n\nเอไอบรรทัดสอง';
async function manualChapter(name) {
  const { data: series } = await call('POST', '/series', { name });
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE }] });
  const id = added.added[0].id;
  await call('POST', `/chapters/${id}/manual`);
  await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'พิมพ์เองบรรทัดแรก' });
  return { id, seriesId: series.id };
}
const texts = async (id) => (await call('GET', `/chapters/${id}`)).data.paragraphs.pairs.map((x) => x.translation);

test('AI แปลตอนที่แปลเองค้าง → เก็บที่พิมพ์เอง ที่เหลือใช้ AI เลิกโหมดแปลเอง · ย้อนได้ · รวมใหม่ได้ (0 คำขอ)', async () => {
  const { id } = await manualChapter('Merge 1');
  await chapterRepo.saveTranslation(id, AI, 'fake');
  let view = (await call('GET', `/chapters/${id}`)).data;
  assert.equal(view.manual, false);
  assert.equal(view.merged, true);
  assert.equal(view.manualProgress, null);
  assert.deepEqual(await texts(id), ['บทที่ 3: ทดสอบเอไอ', 'พิมพ์เองบรรทัดแรก', 'เอไอบรรทัดสอง']);
  assert.deepEqual(view.editedParagraphs, [1]);

  const undone = await call('POST', `/chapters/${id}/unmerge`);
  assert.equal(undone.data.manual, true);
  assert.deepEqual(undone.data.manualProgress, { done: 1, total: 3, untranslated: [0, 2] });
  assert.equal(undone.data.paragraphs.pairs[1].translation, 'พิมพ์เองบรรทัดแรก');
  const cleared = await call('PUT', `/chapters/${id}/paragraphs/1`, { revert: true });
  assert.deepEqual(cleared.data.manualProgress.untranslated, [0, 1, 2], 'ล้างย่อหน้าในโหมดแปลเองยังได้แม้มีฉบับ AI');
  await call('PUT', `/chapters/${id}/paragraphs/1`, { text: 'พิมพ์เองบรรทัดแรก' });

  const again = await call('POST', `/chapters/${id}/merge`);
  assert.equal(again.data.merged, true);
  assert.deepEqual(await texts(id), ['บทที่ 3: ทดสอบเอไอ', 'พิมพ์เองบรรทัดแรก', 'เอไอบรรทัดสอง']);
  assert.equal((await call('POST', `/chapters/${id}/merge`)).status, 409, 'รวมซ้ำไม่ได้');
});

test('แก้หลังรวมแล้วย้อนการรวม: สิ่งที่แก้ไม่หาย · แปลใหม่หลังรวม: ที่พิมพ์เองอยู่ ย่อหน้า AI เก่าถูกแทน', async () => {
  const { id } = await manualChapter('Merge 2');
  await chapterRepo.saveTranslation(id, AI, 'fake');
  await call('PUT', `/chapters/${id}/paragraphs/2`, { text: 'แก้หลังรวม' });
  await chapterRepo.saveTranslation(id, AI.replaceAll('เอไอ', 'เอไอใหม่'), 'fake');
  assert.deepEqual(await texts(id), ['บทที่ 3: ทดสอบเอไอใหม่', 'พิมพ์เองบรรทัดแรก', 'แก้หลังรวม']);
  const undone = await call('POST', `/chapters/${id}/unmerge`);
  assert.deepEqual(undone.data.manualProgress.untranslated, [0]);
});

test('จำนวนย่อหน้าไม่ตรง → ไม่รวม เก็บที่พิมพ์เองครบ + แจ้งเหตุผล · ทิ้งที่แก้ = ใช้ฉบับ AI ข้อความแจ้งหาย', async () => {
  const { id } = await manualChapter('Merge 3');
  await chapterRepo.saveTranslation(id, AI + '\n\nเกินมา', 'fake');
  const view = (await call('GET', `/chapters/${id}`)).data;
  assert.equal(view.manual, true);
  assert.equal(view.paragraphs.pairs[1].translation, 'พิมพ์เองบรรทัดแรก');
  assert.match(view.error, /รวมกับที่แปลเองไม่ได้/);
  assert.equal((await call('POST', `/chapters/${id}/merge`)).status, 409);
  assert.equal((await call('POST', `/chapters/${id}/unmerge`)).status, 409);
  const dropped = await call('DELETE', `/chapters/${id}/translation`);
  assert.equal(dropped.data.manual, false);
  assert.match(dropped.data.error, /^ย่อหน้าเกิน 1/);
});

test('เริ่มแปลเองแต่ยังไม่พิมพ์อะไร แล้วให้ AI แปล → เป็นฉบับ AI ล้วน (บัคบท 13)', async () => {
  const { id } = await manualChapter('Merge 4');
  await call('PUT', `/chapters/${id}/paragraphs/1`, { revert: true });
  await chapterRepo.saveTranslation(id, AI, 'fake');
  const view = (await call('GET', `/chapters/${id}`)).data;
  assert.deepEqual([view.manual, view.merged, view.hasEdit], [false, false, false]);
});

test('แปลที่เหลือทั้งหมด (ไม่ระบุตอน) ไม่แตะตอนที่แปลเอง · ระบุเองจึงเข้าคิวได้', async () => {
  const { id, seriesId } = await manualChapter('Merge 5');
  assert.equal(await chapterRepo.enqueue(seriesId), 0);
  assert.equal((await chapterRepo.listUntranslated(seriesId)).length, 0);
  assert.equal(await chapterRepo.enqueue(seriesId, [id]), 1);
  await chapterRepo.dequeueAll(seriesId);
});

test('รวมแล้วแปลใหม่ได้ย่อหน้าไม่ครบ → เก็บฉบับ AI เดิม ย้อนการรวมยังได้ · แปลใหม่ที่ดีครั้งต่อไป ย่อหน้า AI เก่าไม่ค้าง', async () => {
  const { id } = await manualChapter('Merge 6');
  await chapterRepo.saveTranslation(id, AI, 'fake');
  await chapterRepo.saveTranslation(id, 'บทที่ 3: ขาด\n\nเหลือบรรทัดเดียว', 'fake');
  const view = (await call('GET', `/chapters/${id}`)).data;
  assert.equal(view.merged, true);
  assert.match(view.error, /ใช้ฉบับ AI เดิมต่อ/);
  assert.deepEqual(await texts(id), ['บทที่ 3: ทดสอบเอไอ', 'พิมพ์เองบรรทัดแรก', 'เอไอบรรทัดสอง']);
  const undone = await call('POST', `/chapters/${id}/unmerge`);
  assert.deepEqual(undone.data.manualProgress.untranslated, [0, 2]);
  await call('POST', `/chapters/${id}/merge`);
  await chapterRepo.saveTranslation(id, AI.replaceAll('เอไอ', 'เอไอดี'), 'fake');
  assert.deepEqual(await texts(id), ['บทที่ 3: ทดสอบเอไอดี', 'พิมพ์เองบรรทัดแรก', 'เอไอดีบรรทัดสอง']);
  assert.equal((await call('GET', `/chapters/${id}`)).data.error, null);
});

test('แปลเองแล้ว AI ล้ม/กดหยุดกลางทาง → ที่พิมพ์เองอยู่ครบ ยังเป็นโหมดแปลเอง', async () => {
  for (const stop of [async (id) => await chapterRepo.markFailed(id, 'ล้ม', { text: 'บทที่ 3: ค้าง', count: 1 }), async (id) => await chapterRepo.markCancelled(id, { text: 'บทที่ 3: ค้าง', count: 1 })]) {
    const { id } = await manualChapter(`Merge stop ${stop}`.slice(0, 60) + Math.random());
    await chapterRepo.setStatus(id, 'translating');
    await stop(id);
    const view = (await call('GET', `/chapters/${id}`)).data;
    assert.equal(view.manual, true);
    assert.equal(view.partialCount, 1);
    assert.deepEqual([view.status, view.error], ['draft', null], 'ไม่ติดป้ายแปลไม่สำเร็จค้าง');
    assert.equal(view.paragraphs.pairs[1].translation, 'พิมพ์เองบรรทัดแรก');
    await chapterRepo.saveTranslation(id, AI, 'fake');
    assert.deepEqual(await texts(id), ['บทที่ 3: ทดสอบเอไอ', 'พิมพ์เองบรรทัดแรก', 'เอไอบรรทัดสอง']);
  }
});
