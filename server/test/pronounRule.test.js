// 3.11: กฎสรรพนามของเรื่อง 3 แบบ + AI สำรวจตัวละคร (offline ไม่เรียก Gemini จริง)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const gemini = require('../src/services/geminiTranslate');
const repo = require('../src/db/glossaryRepo');
const chapterRepo = require('../src/db/chapterRepo');
const { normalizeRule, parseRule, serializeRule, ruleFor, rulePrompt } = require('../src/services/pronounRule');
const { buildGlossaryBlock } = require('../src/services/glossary');
const { findPronounHits } = require('../src/utils/pronounCheck');
const survey = require('../src/services/characterSurvey');

let server;
let base;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, data: text ? JSON.parse(text) : null };
};
const stream = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
  return { status: r.status, last: lines.at(-1) };
};
const withGemini = async (reply, fn) => {
  const original = gemini.translateText;
  const seen = [];
  gemini.translateText = async (text, _p, options) => {
    seen.push({ text, system: options.systemInstruction });
    options.onModel?.({ id: 'm', label: 'M' });
    return typeof reply === 'function' ? reply(text) : reply;
  };
  try {
    await fn(seen);
  } finally {
    gemini.translateText = original;
  }
};

test('กฎ 3 แบบ: auto = prompt เดิมทุกตัวอักษร · world = สำเร็จรูป · custom = ตามที่กรอก + คำสั่งเพิ่ม · ค่าผิดรูป = auto', async () => {
  const entries = [{ source: 'Sunny', target: 'ซันนี่', kind: 'character', note: '' }];
  assert.equal(buildGlossaryBlock(entries, 'x', [], normalizeRule(null)), buildGlossaryBlock(entries, 'x', []));
  assert.equal(rulePrompt(normalizeRule({ mode: 'bad' })), '');
  const world = buildGlossaryBlock(entries, 'x', [], normalizeRule({ mode: 'world', modern: { self: 'กู' } }));
  assert.match(world, /SERIES PRONOUN RULE/);
  assert.match(world, /ancient\/fantasy world: calls self: ข้า · calls others: เจ้า\/ท่าน/);
  assert.ok(!world.includes('กู'), 'แบบสำเร็จรูปไม่ปนกับที่กรอกเอง');
  const custom = normalizeRule({ mode: 'custom', ancient: { self: ' ข้าน้อย ', others: 'ท่าน' }, note: 'โกรธใช้ แก', extra: 1 });
  assert.match(rulePrompt(custom), /calls self: ข้าน้อย · calls others: ท่าน\n- Extra instruction: โกรธใช้ แก/);
  assert.ok(!rulePrompt(custom).includes('modern/future world:'), 'ช่องว่างไม่ส่ง');
  assert.equal(rulePrompt(normalizeRule({ mode: 'custom' })), '');
  assert.deepEqual(parseRule('not json'), normalizeRule(null));
  assert.equal(serializeRule({ mode: 'auto' }), '');
  assert.deepEqual(parseRule(serializeRule({ ...custom, mode: 'auto' })).ancient, custom.ancient, 'สลับเป็น auto แล้วที่กรอกไว้ไม่หาย');
  assert.deepEqual(ruleFor(custom, ''), { self: '', others: '' });
});

test('กฎของเรื่องผ่าน API: ค่าเริ่มต้น auto · บันทึก/อ่าน/แก้อย่างอื่นไม่หาย · ผิดรูป 400 · เข้า prompt ตอนแปลจริง', async () => {
  const { data: s } = await call('POST', '/series', { name: 'Rule' });
  assert.equal(s.pronounRule.mode, 'auto');
  await call('PUT', `/series/${s.id}`, { pronounRule: { mode: 'custom', ancient: { self: 'ข้า', others: 'เอ็ง' } } });
  await call('PUT', `/series/${s.id}`, { name: 'Rule 2' });
  assert.equal((await call('GET', `/series/${s.id}`)).data.pronounRule.ancient.others, 'เอ็ง');
  assert.equal((await call('PUT', `/series/${s.id}`, { pronounRule: 'x' })).status, 400);
  const { data: created } = await call('POST', '/series', { name: 'Rule 3', pronounRule: { mode: 'world' } });
  assert.equal(created.pronounRule.mode, 'world');
  const { data } = await call('POST', `/series/${s.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nHello.' }] });
  await withGemini('บทที่ 1: ก\n\nสวัสดี', async (seen) => {
    await stream(`/chapters/${data.added[0].id}/translate/stream`, {});
    assert.match(seen[0].system, /calls others: เอ็ง/);
  });
});

test('ตัวตรวจสรรพนาม: คนที่ยังไม่กรอกใช้กฎของเรื่อง · คนที่กรอกเองใช้ของตัวเอง', async () => {
  const text = 'ฮีโร่พูด “ฉันไปก่อน”';
  const person = (profile) => [{ source: 'Hero', target: 'ฮีโร่', kind: 'character', profile: { world: 'ancient', self: '', others: '', special: [], ...profile } }];
  assert.equal(findPronounHits(text, person({})).length, 1);
  const rule = normalizeRule({ mode: 'custom', ancient: { self: 'ฉัน', others: 'เจ้า' } });
  assert.equal(findPronounHits(text, person({}), rule).length, 0);
  assert.equal(findPronounHits(text, person({ self: 'ข้า' }), rule).length, 1, 'ของตัวละครชนะกฎ');
  const [hit] = findPronounHits(text, person({}), normalizeRule({ mode: 'world' }));
  assert.match(hit.expected, /แทนตัว ข้า/);
});

const person = async (seriesId, source, target, profile) => {
  const { data } = await call('POST', `/series/${seriesId}/glossary`, { source, target, kind: 'character' });
  if (profile) await call('PUT', `/glossary/${data.id}`, { profile });
  return data.id;
};

test('สำรวจตัวละคร: ดูเฉพาะบทที่แปลแล้ว · ตรวจหลักฐาน/เพศ/สรรพนาม/สังกัด · เติมเฉพาะช่องว่าง · เป็นข้อเสนอ ยังไม่เข้า prompt', async () => {
  const { data: s } = await call('POST', '/series', { name: 'Survey' });
  const cassie = await person(s.id, 'Cassie', 'แคสซี่');
  const caster = await person(s.id, 'Caster', 'แคสเตอร์', { self: 'ผม' });
  const liar = await person(s.id, 'Rock', 'ร็อค');
  const future = await person(s.id, 'Effie', 'เอฟฟี่');
  const done = await person(s.id, 'Sunny', 'ซันนี่', { gender: 'male', world: 'modern', role: 'ตัวเอก', self: 'ฉัน', others: 'นาย' });
  const items = [
    'Chapter 1: A\n\n"I am here," she said. Cassie smiled.\n\nCaster of the Han Li clan nodded. "You are late," he told her.\n\nRock stood beside the wall with Sunny.',
    'Chapter 2: B\n\nEffie killed Caster, the traitor.',
  ].map((text) => ({ text }));
  const { data } = await call('POST', `/series/${s.id}/chapters`, { items });
  await chapterRepo.saveTranslation(data.added[0].id, 'บทที่ 1: ก\n\n“ฉันอยู่นี่” เธอพูด แคสซี่ยิ้ม\n\nแคสเตอร์แห่งตระกูลฮันหลีพยักหน้า “เธอมาสาย” เขาบอกเธอ\n\nร็อคยืนข้างกำแพงกับซันนี่', 'm');

  const list = (await call('GET', `/series/${s.id}/characters/survey`)).data;
  assert.deepEqual(list.people.map((x) => x.source).sort(), ['Cassie', 'Caster', 'Rock'], 'Effie ยังไม่ถึง · Sunny ครบแล้ว');
  assert.ok(list.people.every((x) => x.wanted));
  assert.equal((await call('POST', `/series/${s.id}/characters/survey`, { ids: [] })).status, 400);

  const reply = (text) => {
    const id = (name) => Number(text.split(`## ${name}`)[1].match(/\[(\d+)\]/)[1]);
    return '```json\n' + JSON.stringify([
      { source: 'Cassie', gender: 'female', world: 'modern', role: 'หญิงสาวใจดี', self: 'ฉัน', others: 'ข้า', group: 'Night House', evidence: [id('Cassie')] },
      { source: 'Caster', gender: 'female', self: 'ฉัน', others: 'เธอ', group: 'Han Li', role: 'คนทรยศ', evidence: [id('Caster')] },
      { source: 'Rock', gender: 'male', role: 'ฆาตกรในอนาคต', evidence: [id('Cassie')] },
      { source: 'Effie', gender: 'female', evidence: [1] },
    ]) + '\n```';
  };
  await withGemini(reply, async (seen) => {
    const r = await stream(`/series/${s.id}/characters/survey`, { ids: [cassie, caster, liar, future, done] });
    assert.ok(!seen[0].text.includes('traitor') && !seen[0].text.includes('Effie'), 'ไม่ส่งบทที่ยังไม่แปล');
    assert.match(seen[0].text, /TH: “ฉันอยู่นี่”/);
    assert.deepEqual(r.last.suggested ?? r.last.result?.suggested, [cassie, caster]);
  });
  const get = async (id) => (await repo.getEntry(id)).profile;
  const c = await get(cassie);
  assert.deepEqual([c.suggested.gender, c.suggested.self, c.suggested.others, c.suggested.group], ['female', 'ฉัน', undefined, undefined], 'ข้า ไม่อยู่ในบทพูด · สังกัดไม่มีหลักฐาน');
  assert.match(c.suggested.why, /^บทที่ 1:/);
  assert.equal(c.self, '', 'ยังไม่เข้าข้อมูลจริง');
  const k = await get(caster);
  assert.deepEqual([k.self, k.suggested.self, k.suggested.group], ['ผม', undefined, 'Han Li'], 'ช่องที่กรอกแล้วไม่ถูกเสนอทับ');
  assert.equal(k.suggested.gender, 'female', 'ในย่อหน้ามี her จึงไม่ตัด (ผู้ใช้เป็นคนตัดสิน)');
  assert.equal(await get(liar), null, 'อ้างหลักฐานของคนอื่น = ไม่เชื่อ');

  const accepted = await call('POST', `/glossary/${cassie}/profile-suggestion/accept`);
  assert.equal(accepted.data.profile.self, 'ฉัน');
  assert.equal('why' in accepted.data.profile, false);
  const again = (await call('GET', `/series/${s.id}/characters/survey`)).data.people;
  assert.equal(again.find((x) => x.source === 'Caster').wanted, false, 'มีข้อเสนอค้าง');
  await call('DELETE', `/glossary/${caster}/profile-suggestion`);
  const refused = (await call('GET', `/series/${s.id}/characters/survey`)).data.people.find((x) => x.source === 'Caster');
  assert.deepEqual([refused.refused, refused.wanted], [true, false], 'เคยกดทิ้ง ไม่ติ๊กให้ แต่เลือกเองได้');
});

test('สำรวจตัวละคร: คำตอบอ่านไม่ได้/เลือกคนไม่ตรง = ข้อความชัด ไม่มีอะไรเปลี่ยน · แก้ระหว่างรอไม่ถูกทับ · เลือกเกินจำนวน', async () => {
  const { data: s } = await call('POST', '/series', { name: 'Survey2' });
  const id = await person(s.id, 'Jet', 'เจ็ท');
  const { data } = await call('POST', `/series/${s.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nJet said, "I know." She left.' }] });
  await chapterRepo.saveTranslation(data.added[0].id, 'บทที่ 1: ก\n\nเจ็ทพูด “ฉันรู้” เธอจากไป', 'm');
  await withGemini('ขอโทษ ทำไม่ได้', async () => {
    const r = await stream(`/series/${s.id}/characters/survey`, { ids: [id] });
    assert.match(JSON.stringify(r.last), /อ่านได้/);
  });
  assert.equal((await repo.getEntry(id)).profile, null);
  await withGemini(
    async () => {
      await repo.setProfile(id, { ...require('../src/services/characterProfile').normalizeProfile({ self: 'ข้า' }) });
      return JSON.stringify([{ source: 'jet', self: 'ฉัน', gender: 'female', evidence: ['1'] }]);
    },
    async () => void (await stream(`/series/${s.id}/characters/survey`, { ids: [id] }))
  );
  const p = (await repo.getEntry(id)).profile;
  assert.deepEqual([p.self, p.suggested.self, p.suggested.gender], ['ข้า', undefined, 'female']);
  assert.throws(() => survey.parseSurvey('[bad'), /อ่านได้/);
  const r = await stream(`/series/${s.id}/characters/survey`, { ids: [99999] });
  assert.match(JSON.stringify(r.last), /ไม่มีตัวละครที่ต้องสำรวจ/);
});

test('ตัวกรองผลสำรวจ (จากคำตอบ Gemini จริง 24 พ.ย.): มัน ไม่ใช่สรรพนาม · คำที่คนอื่นพูดไม่นับ · ยศไม่ใช่สังกัด · ข้าง ≠ ข้า', async () => {
  const who = (source, excerpts) => ({ person: { source, profile: null }, excerpts });
  const check = (answer, item) => survey.checkAnswer({ evidence: [1], ...answer }, item, null) ?? {};
  const king = who('Mountain King', [{ id: 1, number: 5, source: 'The Mountain King roared. "Run!" he said.', thai: 'ราชาคำราม “มันมาแล้ว”' }]);
  assert.equal(check({ self: 'มัน', group: 'Nightmare Creatures', role: 'สัตว์ร้าย' }, king).self, undefined);
  const god = who('Shadow God', [{ id: 1, number: 2, source: '"He was a temple slave of the Shadow God. I saw it," said the man.', thai: '“เขาเป็นทาสของเทพแห่งเงา ข้าเห็นเจ้า” ชายคนนั้นพูด' }]);
  assert.deepEqual(check({ self: 'ข้า', others: 'เจ้า', world: 'ancient' }, god).self, undefined);
  const jet = who('Jet', [{ id: 1, number: 17, source: '"I am Ascended Jet. You can call me Master Jet." The Awakened smiled beside her.', thai: '“ฉันคือระดับทะยานเจ็ท นายเรียกฉันว่าเจ็ท” ข้างเธอ' }]);
  const j = check({ self: 'ฉัน/ข้า', others: 'นาย', group: 'Awakened' }, jet);
  assert.deepEqual([j.self, j.others, j.group], ['ฉัน', 'นาย', undefined]);
  const caster = who('Caster', [{ id: 1, number: 25, source: 'Caster from the Han Li clan bowed.', thai: 'แคสเตอร์โค้ง' }]);
  assert.equal(check({ group: 'Han Li' }, caster).group, 'Han Li');
});

test('ช่องที่ใส่ “-” นับเป็นว่าง ไม่ส่งให้ AI · ใส่แค่โลกเดียวได้', async () => {
  const { normalizeRule, rulePrompt } = require('../src/services/pronounRule');
  const rule = normalizeRule({ mode: 'custom', modern: { self: '-', others: ' – ' }, ancient: { self: 'ข้า', others: 'เจ้า/ท่าน' } });
  assert.deepEqual(rule.modern, { self: '', others: '' });
  const prompt = rulePrompt(rule);
  assert.ok(prompt.includes('calls self: ข้า · calls others: เจ้า/ท่าน'));
  assert.ok(!prompt.includes('modern/future'));
});
