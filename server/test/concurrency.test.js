// กดพร้อมกัน / สองหน้าจอ หลังเปลี่ยนเป็น async (เฟส 4.3a, risks.md ข้อ 1 และ 3): ต้องไม่มีงานหายเงียบ ไม่แปลซ้อน
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const sql = require('./sql');
const gemini = require('../src/services/geminiTranslate');
const client = require('../src/db/client');

// SQLite ในหน่วยความจำตอบทันที คำขอจึงไม่เคยแทรกกันจริง → หน่วงทุกคำสั่งเล็กน้อยแบบฐานข้อมูลบนเน็ต (Supabase) ให้จังหวะชนเกิดได้
for (const key of ['all', 'get', 'run']) {
  const original = client[key];
  client[key] = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 2));
    return original.apply(client, args);
  };
}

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
  return { status: res.status, data: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let n = 0;
async function translatedChapter(lines = 6) {
  const series = (await call('POST', '/series', { name: `Race ${++n}` })).data;
  const body = Array.from({ length: lines }, (_, i) => `Line ${i}.`).join('\n\n');
  const { added } = (await call('POST', `/series/${series.id}/chapters`, { items: [{ text: `Chapter 1: R${n}\n\n${body}` }] })).data;
  const thai = Array.from({ length: lines }, (_, i) => `บรรทัด ${i}`).join('\n\n');
  await sql.run("UPDATE chapters SET status = 'done', ai_translation = ? WHERE id = ?", [`บทที่ 1: ร\n\n${thai}`, added[0].id]);
  return { seriesId: series.id, id: added[0].id };
}

test('แก้หลายย่อหน้าพร้อมกัน (หลายแท็บ/กดเร็ว) → เก็บครบทุกย่อหน้า', async () => {
  const { id } = await translatedChapter(8);
  const results = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((i) => call('PUT', `/chapters/${id}/paragraphs/${i}`, { text: `แก้ ${i}` })));
  assert.ok(results.every((r) => r.status === 200));
  const text = (await call('GET', `/chapters/${id}`)).data.text;
  for (const i of [1, 2, 3, 4, 5, 6, 7, 8]) assert.match(text, new RegExp(`แก้ ${i}(\\n|$)`));
});

test('กดแปลตอนเดียวกันสองครั้งพร้อมกัน → แปลครั้งเดียว อีกครั้งได้ 409', async () => {
  const { id } = await translatedChapter(2);
  await sql.run("UPDATE chapters SET status = 'draft', ai_translation = NULL WHERE id = ?", [id]);
  const original = gemini.translateText;
  let calls = 0;
  gemini.translateText = async (text, profile, options) => {
    calls += 1;
    options.onModel?.({ id: 'fake', label: 'Fake' });
    await wait(150);
    return 'บทที่ 1: ร\n\nบรรทัด 0\n\nบรรทัด 1';
  };
  try {
    const [a, b] = await Promise.all([call('POST', `/chapters/${id}/translate/stream`), call('POST', `/chapters/${id}/translate/stream`)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(calls, 1);
    assert.equal((await call('GET', `/chapters/${id}`)).data.status, 'done');
  } finally {
    gemini.translateText = original;
  }
});

test('เพิ่มสำนวนสองคำพร้อมกัน → ได้ทั้งสองคำ', async () => {
  const { seriesId } = await translatedChapter(2);
  const words = ['ราวกับว่า', 'เหมือนกับว่า', 'ประหนึ่งว่า', 'ดูเหมือนว่า'];
  const results = await Promise.all(words.map((word) => call('PUT', `/series/${seriesId}/style-rules`, { word, max: 0, hint: '', except: [], isNew: true })));
  assert.ok(results.every((r) => r.status === 200));
  assert.deepEqual((await call('GET', `/series/${seriesId}`)).data.styleRules.map((r) => r.word).sort(), [...words].sort());
});

test('แก้ข้อมูลตัวละครสองช่องพร้อมกัน (สองหน้าจอ) → ไม่หายทั้งคู่ เมื่อแต่ละครั้งส่งข้อมูลล่าสุดของตัวเอง', async () => {
  const { seriesId } = await translatedChapter(2);
  const a = (await call('POST', `/series/${seriesId}/glossary`, { source: 'Hero', target: 'ฮีโร่', kind: 'character' })).data;
  const b = (await call('POST', `/series/${seriesId}/glossary`, { source: 'Auro', target: 'ออโร่', kind: 'character' })).data;
  const results = await Promise.all([
    call('POST', `/glossary/${a.id}/not-same`, { otherId: b.id }),
    call('POST', `/glossary/${b.id}/not-same`, { otherId: a.id }),
    call('PUT', `/glossary/${a.id}/first-chapter`, { number: 1 }),
  ]);
  assert.ok(results.every((r) => r.status === 200));
  const entries = (await call('GET', `/series/${seriesId}/glossary`)).data;
  const hero = entries.find((e) => e.source === 'Hero');
  assert.deepEqual([hero.profile.notSame, hero.profile.firstChapter], [['Auro'], 1]);
});

test('เปิดฟอร์มตัวละครค้างไว้ (ข้อมูลเก่า) แล้วกดบันทึก → แก้เฉพาะช่องที่เปลี่ยน ไม่ทับข้อเสนอ AI ที่มาทีหลัง ไม่ชุบข้อเสนอที่ทิ้งไปแล้ว', async () => {
  const { seriesId } = await translatedChapter(2);
  const hero = (await call('POST', `/series/${seriesId}/glossary`, { source: 'Hero', target: 'ฮีโร่', kind: 'character' })).data;
  const opened = { self: 'ข้า', role: 'ทหาร', suggested: { gender: 'male' } };
  await call('PUT', `/glossary/${hero.id}`, { profile: opened });
  const base = (await call('GET', `/series/${seriesId}/glossary`)).data.find((e) => e.id === hero.id).profile;
  // ระหว่างที่ฟอร์มเปิดค้าง: ผู้ใช้ทิ้งข้อเสนอในอีกหน้า แล้ว AI เสนอใหม่ + มีคนแก้บทบาท
  await call('DELETE', `/glossary/${hero.id}/profile-suggestion`);
  await sql.run('UPDATE glossary_entries SET profile = ? WHERE id = ?', [JSON.stringify({ ...JSON.parse((await sql.get('SELECT profile FROM glossary_entries WHERE id = ?', [hero.id])).profile), role: 'แม่ทัพ' }), hero.id]);
  const saved = await call('PUT', `/glossary/${hero.id}`, { profile: { ...base, self: 'ฉัน' }, profileBase: base });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.data.profile.self, saved.data.profile.role, saved.data.profile.suggested, saved.data.profile.noSuggest], ['ฉัน', 'แม่ทัพ', undefined, true]);
  // ไม่ส่ง profileBase = แทนทั้งก้อนแบบเดิม (API เดิมยังใช้ได้)
  const replaced = await call('PUT', `/glossary/${hero.id}`, { profile: { self: 'ผม' } });
  assert.deepEqual([replaced.data.profile.self, replaced.data.profile.role], ['ผม', '']);
  assert.equal((await call('PUT', `/glossary/${hero.id}`, { profile: { self: 'x' }, profileBase: 'bad' })).status, 400);
});

test('กดแปลกับกดเข้าคิวตอนเดียวกันพร้อมกัน → แปลครั้งเดียว ไม่ค้างในคิว', async () => {
  const original = gemini.translateText;
  let calls = 0;
  gemini.translateText = async (text, profile, options) => {
    calls += 1;
    options.onModel?.({ id: 'fake', label: 'Fake' });
    await wait(80);
    return text.includes('Line 1') ? 'บทที่ 1: ร\n\nบรรทัด 0\n\nบรรทัด 1' : 'x';
  };
  const queue = require('../src/services/queueWorker');
  try {
    for (let round = 0; round < 4; round++) {
      const { seriesId, id } = await translatedChapter(2);
      await sql.run("UPDATE chapters SET status = 'draft', ai_translation = NULL WHERE id = ?", [id]);
      calls = 0;
      await Promise.all([call('POST', `/chapters/${id}/translate/stream`), wait(round * 3).then(() => call('POST', `/series/${seriesId}/queue`, { chapterIds: [id] }))]);
      await queue.whenIdle();
      const row = (await sql.get('SELECT status, queued_at FROM chapters WHERE id = ?', [id]));
      assert.deepEqual([calls, row.status, row.queued_at], [1, 'done', null], `รอบ ${round}`);
    }
  } finally {
    gemini.translateText = original;
  }
});

test('เข้าคิวระหว่างที่กดแปลเองอยู่ → ตอนที่กำลังแปลไม่ถูกดึงเข้าคิว', async () => {
  const { seriesId, id } = await translatedChapter(2);
  await sql.run("UPDATE chapters SET status = 'translating', ai_translation = NULL WHERE id = ?", [id]);
  const queued = await call('POST', `/series/${seriesId}/queue`, { chapterIds: [id] });
  assert.equal(queued.data.added, 0);
  assert.equal((await sql.get('SELECT queued_at FROM chapters WHERE id = ?', [id])).queued_at, null);
  await sql.run("UPDATE chapters SET status = 'draft' WHERE id = ?", [id]);
});
