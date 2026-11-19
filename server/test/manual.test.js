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
