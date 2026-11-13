// ทดสอบ API ผ่าน HTTP จริง แต่ใช้ฐานข้อมูลในหน่วยความจำ และ key ปลอม (เรียก Gemini ไม่ได้แน่นอน ไม่เสียโควตา)
// ต้องตั้ง env ก่อน require โมดูลอื่น เพราะฐานข้อมูลเปิดตอน require ครั้งแรก
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const { buildSystemInstruction, contextHashFor } = require('../src/services/geminiTranslate');
const { saveTranslation } = require('../src/db/translationMemory');
const { matchEntries } = require('../src/services/glossary');
const repo = require('../src/db/glossaryRepo');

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

test('สร้างเรื่อง ชื่อซ้ำได้ 409 ชื่อว่างได้ 400', async () => {
  const created = await call('POST', '/series', { name: 'Shadow Slave', styleNote: 'ผู้เล่าประชด' });
  assert.equal(created.status, 201);
  assert.equal(created.data.name, 'Shadow Slave');
  assert.equal((await call('POST', '/series', { name: 'Shadow Slave' })).status, 409);
  assert.equal((await call('POST', '/series', { name: '  ' })).status, 400);
});

test('เพิ่ม/นำเข้า/แก้/ลบศัพท์', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Test Series' });

  const added = await call('POST', `/series/${series.id}/glossary`, { source: 'Echo', target: 'เอคโค' });
  assert.equal(added.status, 201);
  assert.equal((await call('POST', `/series/${series.id}/glossary`, { source: 'Echo' })).status, 400);
  assert.equal((await call('POST', `/series/${series.id}/glossary`, { source: 'X', target: 'Y', kind: 'bad' })).status, 400);

  // นำเข้าซ้ำคำเดิม = แทนที่คำแปล (upsert)
  const imported = await call('POST', `/series/${series.id}/glossary/import`, {
    text: 'Echo = เสียงสะท้อน\nAspect = แอสเปกต์ | ศัพท์',
  });
  assert.deepEqual(imported.data, { imported: 2 });
  const bad = await call('POST', `/series/${series.id}/glossary/import`, { text: 'ok = ได้\nผิด' });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.details.map((d) => d.line), [2]);

  const list = await call('GET', `/series/${series.id}/glossary`);
  assert.deepEqual(list.data.map((e) => [e.source, e.target]), [['Aspect', 'แอสเปกต์'], ['Echo', 'เสียงสะท้อน']]);

  const echo = list.data.find((e) => e.source === 'Echo');
  const updated = await call('PUT', `/glossary/${echo.id}`, { note: 'ร่างจำลองของสัตว์ร้าย' });
  assert.equal(updated.data.note, 'ร่างจำลองของสัตว์ร้าย');
  assert.equal((await call('DELETE', `/glossary/${echo.id}`)).status, 204);
  assert.equal((await call('DELETE', `/glossary/${echo.id}`)).status, 404);

  const seriesList = await call('GET', '/series');
  assert.equal(seriesList.data.find((s) => s.id === series.id).entryCount, 1);
});

test('ลบเรื่องแล้วศัพท์หายด้วย', async () => {
  const { data: series } = await call('POST', '/series', { name: 'To Delete' });
  await call('POST', `/series/${series.id}/glossary`, { source: 'A', target: 'เอ' });
  assert.equal((await call('DELETE', `/series/${series.id}`)).status, 204);
  assert.equal((await call('GET', `/series/${series.id}/glossary`)).status, 404);
  assert.equal(repo.listEntries(series.id).length, 0);
});

test('แปล: seriesId ที่ไม่มีได้ 400', async () => {
  const result = await call('POST', '/translate', { text: 'hello', seriesId: 9999 });
  assert.equal(result.status, 400);
});

test('แปล: แคชแยกตาม Glossary และรายงานศัพท์ที่ไม่ได้ใช้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Cache Series' });
  await call('POST', `/series/${series.id}/glossary`, { source: 'Aspect', target: 'แอสเปกต์' });
  const text = 'Check your Aspect first.';

  // ใส่คำแปลลงแคชด้วยคีย์เดียวกับที่ server จะคำนวณ (จำลองว่าเคยแปลแล้ว ไม่ต้องเรียก Gemini)
  const glossaryEntries = matchEntries(text, repo.listEntries(series.id));
  const hash = contextHashFor(buildSystemInstruction('novel', { glossaryEntries, styleNote: '' }));
  saveTranslation(text, 'novel', hash, '"ตรวจแง่มุมของแกก่อน"');

  const hit = await call('POST', '/translate', { text, profile: 'novel', seriesId: series.id });
  assert.equal(hit.status, 200);
  assert.equal(hit.data.fromCache, true);
  assert.equal(hit.data.translation, '“ตรวจแง่มุมของแกก่อน”');
  assert.equal(hit.data.glossaryUsed, 1);
  assert.deepEqual(hit.data.glossaryMissing, [{ source: 'Aspect', target: 'แอสเปกต์' }]);

  // แก้ศัพท์ → คีย์แคชเปลี่ยน → ไม่ได้คำแปลเก่า (ไปถึงขั้นเรียก Gemini ซึ่งถูกปิดไว้ → 500)
  await call('POST', `/series/${series.id}/glossary`, { source: 'Aspect', target: 'ภาคลักษณ์' });
  const miss = await call('POST', '/translate', { text, profile: 'novel', seriesId: series.id });
  assert.equal(miss.status, 500);
});
