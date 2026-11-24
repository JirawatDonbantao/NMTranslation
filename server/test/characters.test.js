// เฟส 3.10: ชื่อเรียกอื่น · หน้าตัวละคร · ตัวตรวจสรรพนาม
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const { matchEntries, buildGlossaryBlock, findMissingTerms } = require('../src/services/glossary');
const { normalizeProfile } = require('../src/services/characterProfile');
const { findPronounHits } = require('../src/utils/pronounCheck');

const SUNNY = { source: 'Sunny', target: 'ซันนี่', kind: 'character', note: '', profile: normalizeProfile({ world: 'modern', self: 'ฉัน', others: 'นาย/แก', aliases: ['Sunless', 'sunless', ' '] }) };
const SUNLESS = { source: 'Sunless', target: 'ซันเลส', kind: 'character', note: '', profile: null };
const HERO = { source: 'Hero', target: 'ฮีโร่', kind: 'character', note: '', profile: normalizeProfile({ world: 'ancient', self: 'ข้า', others: 'เจ้า' }) };

test('A: บทมีแต่ชื่อเรียกอื่น → ตัวหลักเข้าตารางสรรพนาม แต่ไม่อยู่ในศัพท์บังคับและไม่ถูกเตือนว่าคำหาย', () => {
  assert.deepEqual(SUNNY.profile.aliases, ['Sunless']);
  const found = matchEntries('Sunless smiled.', [SUNNY, SUNLESS]);
  assert.deepEqual(found.map((e) => [e.source, Boolean(e.viaAlias)]), [['Sunless', false], ['Sunny', true]]);
  const block = buildGlossaryBlock(found);
  assert.ok(block.includes('- Sunless → ซันเลส'));
  assert.ok(!block.includes('- Sunny → ซันนี่'));
  assert.ok(block.includes('- ซันนี่ (Sunny, also called Sunless)'));
  assert.deepEqual(findMissingTerms('ซันเลสยิ้ม', found), []);
  assert.equal(matchEntries('Nobody.', [SUNNY, SUNLESS]).length, 0);
});

test('D: เตือนคนผิดโลก · คำที่ตารางอนุญาตไม่เตือน · คำที่มีสรรพนามซ่อนอยู่ไม่เตือน · ไม่แน่ใจว่าใครพูดไม่เตือน', () => {
  const text = [
    '“ฉันไม่กลัวแก” ฮีโร่ตะโกน',
    '“ฉันไม่กลัวนายหรอก” ซันนี่พูด',
    '“ยืนข้างๆ เจ้าของบ้านสิ” ซันนี่บอก',
    '“ข้าจะฆ่าเจ้า” เขาพูดกับซันนี่',
    '“ข้าจะฆ่าเจ้า” ฮีโร่มองซันนี่ ซันนี่ถอย',
    '“ข้าจะไป” ซันเลสกระซิบ',
    'ฮีโร่คิดว่าฉันคงแพ้',
    'ฮีโร่หันกลับมาแล้วตะโกน',
    '“ฉันจะไปเอง”',
    '‘เจ้านั่นตัวใหญ่จริง’ ซันนี่คิด',
    '‘ฉันทำได้ นายดูสิ’ เขาคิด ลืมไปว่าฮีโร่ตายแล้ว',
    '“มึงจะเอายังไง” ชายคนหนึ่งถาม',
  ].join('\n\n');
  const hits = findPronounHits(text, [SUNNY, SUNLESS, HERO]);
  assert.deepEqual(hits.map((h) => [h.index, h.name, h.word]), [[0, 'ฮีโร่', 'ฉัน'], [0, 'ฮีโร่', 'แก'], [5, 'ซันนี่', 'ข้า'], [8, 'ฮีโร่', 'ฉัน'], [11, '', 'มึง']]);
  assert.match(hits[0].expected, /คนโลกโบราณ: แทนตัว ข้า · เรียกคนอื่น เจ้า/);
  assert.deepEqual(findPronounHits(text, []), []);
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
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, data: text ? JSON.parse(text) : null };
};

test('A+B: ผูกชื่อเรียกอื่น → นับบทรวมทุกชื่อ · ชื่อซ้ำ/วนกลับถูกปฏิเสธ', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Chars' });
  const add = (source, target, kind = 'character') => call('POST', `/series/${series.id}/glossary`, { source, target, kind }).then((r) => r.data);
  const sunny = await add('Sunny', 'ซันนี่');
  const sunless = await add('Sunless', 'ซันเลส');
  const hero = await add('Hero', 'ฮีโร่');
  await add('Rune', 'รูน', 'term');
  const items = ['Chapter 1: A\n\nSunless woke.', 'Chapter 2: B\n\nSunny ran. hero worship.', 'Chapter 3: C\n\nNobody.'].map((text) => ({ text }));
  await call('POST', `/series/${series.id}/chapters`, { items });

  let list = (await call('GET', `/series/${series.id}/characters`)).data;
  assert.equal(list.length, 3);
  assert.equal(list.find((c) => c.source === 'Sunny').chapterCount, 1);
  assert.equal(list.find((c) => c.source === 'Hero').chapterCount, 0);

  const put = (id, profile) => call('PUT', `/glossary/${id}`, { profile });
  assert.equal((await put(sunny.id, { self: 'ฉัน', aliases: ['Sunless'] })).status, 200);
  list = (await call('GET', `/series/${series.id}/characters`)).data;
  const s = list.find((c) => c.source === 'Sunny');
  assert.deepEqual([s.chapterCount, s.firstNumber], [2, 1]);
  assert.equal(list.find((c) => c.source === 'Sunless').aliasOf, sunny.id);

  assert.equal((await put(hero.id, { aliases: ['Sunless'] })).status, 400, 'เป็นของคนอื่นแล้ว');
  assert.equal((await put(sunny.id, { aliases: ['sunny'] })).status, 400, 'ซ้ำชื่อตัวเอง');
  assert.equal((await put(sunless.id, { aliases: ['Hero'] })).status, 400, 'ชื่อเรียกอื่นมีชื่อเรียกอื่นไม่ได้');
  assert.equal((await put(hero.id, { aliases: ['Sunny'] })).status, 400, 'ตัวที่มีชื่อเรียกอื่นอยู่ ผูกซ้อนไม่ได้');
  assert.equal((await call('GET', '/series/9999/characters')).status, 404);
});
