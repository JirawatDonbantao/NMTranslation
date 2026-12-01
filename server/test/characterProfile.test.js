// เฟส 3.8 A: ข้อมูลตัวละคร + ตารางสรรพนามใน prompt
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const { normalizeProfile, profilePromptLine } = require('../src/services/characterProfile');
const { buildGlossaryBlock } = require('../src/services/glossary');

const SUNNY = {
  gender: 'male',
  world: 'modern',
  role: 'ตัวเอก',
  self: 'ฉัน',
  others: 'นาย/แก',
  special: [{ to: 'ตำรวจ', use: 'ผม/ครับ' }],
  firstChapter: 1,
};

test('normalizeProfile: ทิ้งค่าที่ไม่รู้จัก · ว่างทั้งหมด = null', async () => {
  const p = normalizeProfile({ ...SUNNY, gender: 'robot', world: 'mars', extra: 'x', special: [{ to: 'A' }, { to: 'B', use: 'C' }] });
  assert.equal(p.gender, '');
  assert.equal(p.world, '');
  assert.equal(p.extra, undefined);
  assert.deepEqual(p.special, [{ to: 'B', use: 'C' }]);
  assert.equal(normalizeProfile({}), null);
  assert.equal(normalizeProfile('x'), null);
});

test('ตารางเสียงตัวละครเข้า prompt เฉพาะตัวละครที่มีข้อมูล · ไม่มีข้อมูล = prompt เดิมทุกตัวอักษร', async () => {
  const plain = [{ source: 'Sunny', target: 'ซันนี่', kind: 'character', note: '' }];
  const before = buildGlossaryBlock(plain);
  assert.ok(!before.includes('CHARACTER VOICE TABLE'));

  const withProfile = [{ ...plain[0], profile: normalizeProfile(SUNNY) }, { source: 'Rune', target: 'รูน', kind: 'term', profile: null }];
  const block = buildGlossaryBlock(withProfile);
  assert.ok(block.includes('CHARACTER VOICE TABLE'));
  assert.ok(block.includes('- ซันนี่ (Sunny): male · from the modern/future world'));
  assert.ok(block.includes('calls self: ฉัน · calls others: นาย/แก · to ตำรวจ: ผม/ครับ'));
  assert.equal(profilePromptLine({ source: 'X', target: 'เอ็กซ์', profile: null }), null);
});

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

test('API: ตั้ง/แก้/ลบข้อมูลตัวละคร · แก้ช่องอื่นไม่ทำให้ข้อมูลตัวละครหาย', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Profile Series' });
  const { data: entry } = await call('POST', `/series/${series.id}/glossary`, { source: 'Sunny', target: 'ซันนี่', kind: 'character' });
  assert.equal(entry.profile, null);

  const set = await call('PUT', `/glossary/${entry.id}`, { profile: SUNNY });
  assert.equal(set.status, 200);
  assert.deepEqual(set.data.profile, normalizeProfile(SUNNY));

  const noteOnly = await call('PUT', `/glossary/${entry.id}`, { note: 'ตัวเอก' });
  assert.equal(noteOnly.data.profile.self, 'ฉัน');

  const list = await call('GET', `/series/${series.id}/glossary`);
  assert.equal(list.data[0].profile.others, 'นาย/แก');

  const cleared = await call('PUT', `/glossary/${entry.id}`, { profile: null });
  assert.equal(cleared.data.profile, null);
  assert.equal((await call('PUT', `/glossary/${entry.id}`, { profile: 'bad' })).status, 400);
});
