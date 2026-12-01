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

test('A: บทมีแต่ชื่อเรียกอื่น → ตัวหลักเข้าตารางสรรพนาม แต่ไม่อยู่ในศัพท์บังคับและไม่ถูกเตือนว่าคำหาย', async () => {
  assert.deepEqual(SUNNY.profile.aliases, [{ name: 'Sunless', type: '' }], 'ข้อมูลแบบเดิม (ข้อความล้วน) ยังอ่านได้');
  const found = matchEntries('Sunless smiled.', [SUNNY, SUNLESS]);
  assert.deepEqual(found.map((e) => [e.source, Boolean(e.viaAlias)]), [['Sunless', false], ['Sunny', true]]);
  const block = buildGlossaryBlock(found);
  assert.ok(block.includes('- Sunless → ซันเลส'));
  assert.ok(!block.includes('- Sunny → ซันนี่'));
  assert.ok(block.includes('- ซันนี่ (Sunny, same person as Sunless)'));
  assert.deepEqual(findMissingTerms('ซันเลสยิ้ม', found), []);
  assert.equal(matchEntries('Nobody.', [SUNNY, SUNLESS]).length, 0);
});

test('D: เตือนคนผิดโลก · คำที่ตารางอนุญาตไม่เตือน · คำที่มีสรรพนามซ่อนอยู่ไม่เตือน · ไม่แน่ใจว่าใครพูดไม่เตือน', async () => {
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

// นับเฉพาะตอนที่แปลแล้ว (กันสปอยล์)
async function translateAll(seriesId) {
  const chapterRepo = require('../src/db/chapterRepo');
  for (const c of await chapterRepo.listSources(seriesId)) await chapterRepo.saveTranslation(c.id, 'แปลแล้ว', 'm');
}

test('A+B: ผูกชื่อเรียกอื่น → นับบทรวมทุกชื่อ · ชื่อซ้ำ/วนกลับถูกปฏิเสธ', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Chars' });
  const add = (source, target, kind = 'character') => call('POST', `/series/${series.id}/glossary`, { source, target, kind }).then((r) => r.data);
  const sunny = await add('Sunny', 'ซันนี่');
  const sunless = await add('Sunless', 'ซันเลส');
  const hero = await add('Hero', 'ฮีโร่');
  await add('Rune', 'รูน', 'term');
  const items = ['Chapter 1: A\n\nSunless woke.', 'Chapter 2: B\n\nSunny ran. hero worship.', 'Chapter 3: C\n\nNobody.'].map((text) => ({ text }));
  await call('POST', `/series/${series.id}/chapters`, { items });
  await translateAll(series.id);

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

// ---------- E: ระบบกรอกให้เอง · F: หาศัพท์ตอนแปลเอง ----------
const gemini = require('../src/services/geminiTranslate');
const glossaryRepo = require('../src/db/glossaryRepo');
const chapterRepo2 = require('../src/db/chapterRepo');
const { collectTerms } = require('../src/services/termCollector');
const { wantedProfiles } = require('../src/services/characterProfile');

async function seriesWith(name, entries) {
  const { data: series } = await call('POST', '/series', { name });
  for (const e of entries) await call('POST', `/series/${series.id}/glossary`, { kind: 'character', ...e });
  return await glossaryRepo.getSeries(series.id);
}

test('E: ตัวละครใหม่/เดิมได้ข้อเสนอ ยังไม่เข้า prompt · สรรพนามที่ไม่มีในคำแปลถูกตัด · กดใช้เติมเฉพาะช่องว่าง · กดทิ้งไม่เสนออีก', async () => {
  const series = await seriesWith('Suggest', [{ source: 'Nephis', target: 'เนฟิส' }, { source: 'Cassie', target: 'แคสซี่' }, { source: 'Jet', target: 'เจ็ท' }]);
  const find = async (source) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === source);
  await call('PUT', `/glossary/${(await find('Cassie')).id}`, { profile: { self: 'หนู' } });
  const allEntries = await glossaryRepo.listEntries(series.id);
  assert.deepEqual(wantedProfiles(allEntries), ['Jet', 'Nephis'], 'ขอเฉพาะตัวที่ยังไม่มีสรรพนาม');

  const termsRaw = JSON.stringify([
    { source: 'Effie', target: 'เอฟฟี่', kind: 'character', note: 'หญิง', profile: { gender: 'female', self: 'ฉัน', others: 'นาย/ท่าน', world: 'mars' } },
    { source: 'Nephis', kind: 'character', profile: { gender: 'female', self: 'ฉัน' } },
    { source: 'Cassie', kind: 'character', profile: { self: 'ฉัน', gender: 'female' } },
    { source: 'Jet', kind: 'character', profile: { self: 'กระผม' } },
  ]);
  const result = await collectTerms({ series, termsRaw, allEntries, sourceText: 'Effie met Nephis, Cassie and Jet.', translation: 'เอฟฟี่เจอเนฟิส แคสซี่ และเจ็ท “ฉันเห็นนายแล้ว”' });
  assert.equal(result.newTerms.length, 1);
  assert.equal(result.suggested, 2, 'Jet ตัดทิ้งเพราะ กระผม ไม่มีในคำแปล');
  assert.deepEqual((await find('Effie')).profile.suggested, { gender: 'female', self: 'ฉัน', others: 'นาย' });
  assert.equal((await find('Effie')).status, 'trial');
  assert.ok(!buildGlossaryBlock(await glossaryRepo.listEntries(series.id)).includes('calls self: ฉัน'), 'ข้อเสนอยังไม่เข้า prompt');
  assert.deepEqual((await find('Cassie')).profile.suggested, { gender: 'female' }, 'ไม่เสนอทับช่องที่กรอกแล้ว');

  const accepted = await call('POST', `/glossary/${(await find('Cassie')).id}/profile-suggestion/accept`);
  assert.deepEqual([accepted.data.profile.self, accepted.data.profile.gender, accepted.data.profile.suggested], ['หนู', 'female', undefined]);
  const effie = await call('POST', `/glossary/${(await find('Effie')).id}/profile-suggestion/accept`);
  assert.equal(effie.data.status, 'trial', 'กดใช้ข้อมูลตัวละคร ไม่ได้ยืนยันคำแปลชื่อ');
  assert.ok(buildGlossaryBlock(await glossaryRepo.listEntries(series.id)).includes('calls self: ฉัน'));

  const dropped = await call('DELETE', `/glossary/${(await find('Nephis')).id}/profile-suggestion`);
  assert.equal(dropped.data.profile.noSuggest, true);
  await collectTerms({ series, termsRaw, allEntries: await glossaryRepo.listEntries(series.id), sourceText: 'Nephis', translation: 'ฉัน' });
  assert.equal((await find('Nephis')).profile.suggested, undefined);
  assert.equal((await call('POST', `/glossary/${(await find('Nephis')).id}/profile-suggestion/accept`)).status, 404);
  assert.deepEqual(wantedProfiles(await glossaryRepo.listEntries(series.id)), ['Jet']);
});

test('E: prompt ขอข้อมูลเฉพาะเมื่อมีตัวละครที่ยังว่าง', async () => {
  const entry = { source: 'Jet', target: 'เจ็ท', kind: 'character', note: '', profile: null };
  const build = (entries) => gemini.buildSystemInstruction('novel', { glossaryEntries: entries, collectTerms: true, profileWanted: wantedProfiles(entries) });
  assert.match(build([entry]), /have no voice data yet: Jet\./);
  assert.doesNotMatch(build([SUNNY]), /have no voice data yet/);
});

test('F: หาศัพท์ในบทที่แปลเอง 1 คำขอ → ได้ศัพท์รอตรวจ ไม่แตะคำแปล · AI ตอบไม่เป็นรายการ = แจ้ง ไม่บันทึก', async (t) => {
  const original = gemini.translateText;
  t.after(() => { gemini.translateText = original; });
  const series = await seriesWith('Find', []);
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nEffie ran to Bright Castle.' }] });
  const id = added.added[0].id;
  await call('POST', `/chapters/${id}/manual`);
  const before = (await call('GET', `/chapters/${id}`)).data.text;
  let calls = 0;
  let reply = '<<<NMT_TERMS>>>\n[{"source":"Effie","target":"เอฟฟี่","kind":"character","profile":{"gender":"female"}},{"source":"Bright Castle","target":"ปราสาทเจิดจ้า","kind":"place"},{"source":"Ghost","target":"ผี","kind":"term"}]';
  gemini.translateText = async (text, _p, options) => {
    calls += 1;
    assert.match(text, /\[1\] SRC: Effie ran/);
    assert.match(options.systemInstruction, /TERM FINDING TASK/);
    return reply;
  };
  const find = async () => {
    const r = await fetch(`${base}/chapters/${id}/terms/find`, { method: 'POST' });
    const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
    return lines.at(-1);
  };
  const done = await find();
  assert.equal(done.type, 'done', done.error);
  assert.equal(calls, 1);
  assert.deepEqual(done.newTerms.map((e) => [e.source, e.status]), [['Effie', 'trial'], ['Bright Castle', 'trial']]);
  assert.equal(done.newTerms[0].profile.suggested.gender, 'female');
  assert.equal((await call('GET', `/chapters/${id}`)).data.text, before, 'คำแปลไม่ถูกแตะ');
  reply = 'ขอโทษค่ะ';
  assert.equal((await find()).type, 'error');
  assert.equal((await glossaryRepo.listEntries(series.id)).length, 2);
});

// ---------- ชนิดชื่อ ----------
test('ชนิดชื่อ: เข้า prompt พร้อมกฎห้ามสลับชื่อ · ชื่อเรียกอื่นไม่มีบรรทัดสรรพนามซ้ำ · ชนิดที่ไม่รู้จักถูกทิ้ง', async () => {
  const profile = normalizeProfile({ self: 'ฉัน', nameType: 'nick', aliases: [{ name: 'Sunless', type: 'real' }, { name: 'Lost from Light', type: 'true' }, { name: 'X', type: 'epithet' }] });
  assert.deepEqual(profile.aliases.map((a) => a.type), ['real', 'true', '']);
  const main = { source: 'Sunny', target: 'ซันนี่', kind: 'character', note: '', profile };
  const alias = { source: 'Sunless', target: 'ซันเลส', kind: 'character', note: '', profile: normalizeProfile({ self: 'ผม' }) };
  const block = buildGlossaryBlock(matchEntries('Sunless and Sunny', [main, alias]));
  assert.ok(block.includes('(Sunny [nickname], same person as Sunless [real name], Lost from Light [True Name], X)'));
  assert.ok(block.includes('never replace one name with another'));
  assert.ok(!block.includes('calls self: ผม'), 'ไม่มีสรรพนามสองชุดของคนเดียวกัน');
  assert.ok(!buildGlossaryBlock([HERO]).includes('SEVERAL NAMES'));
});

test('ยศ + ชื่อที่รู้จักแล้วไม่ถูกจดเป็นตัวละครใหม่ · ยศที่ไม่รู้จักยังจด', async () => {
  const series = await seriesWith('Rank', [{ source: 'Jet', target: 'เจ็ท' }, { source: 'Master', target: 'ปรมาจารย์', kind: 'term' }]);
  const termsRaw = JSON.stringify([
    { source: 'Master Jet', target: 'ปรมาจารย์เจ็ท', kind: 'character' },
    { source: 'Captain Jet', target: 'กัปตันเจ็ท', kind: 'character' },
  ]);
  const { newTerms } = await collectTerms({ series, termsRaw, allEntries: await glossaryRepo.listEntries(series.id), sourceText: 'Master Jet. Captain Jet.', translation: 'ปรมาจารย์เจ็ท กัปตันเจ็ท' });
  assert.deepEqual(newTerms.map((e) => e.source), ['Captain Jet']);
});

test('AI เสนอว่าเป็นคนเดียวกัน: ต้องกดรับจึงผูก · ชื่อไม่อยู่ในบท/ผูกแล้ว ไม่เสนอ', async () => {
  const series = await seriesWith('SameAs', [{ source: 'Nephis', target: 'เนฟิส' }, { source: 'Cassie', target: 'แคสซี่' }]);
  const find = async (source) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === source);
  const run = async (items, sourceText, translation) => await collectTerms({ series, termsRaw: JSON.stringify(items), allEntries: await glossaryRepo.listEntries(series.id), sourceText, translation });
  await run([{ source: 'Changing Star', target: 'ดาราเปลี่ยนผัน', kind: 'character', profile: { sameAs: 'Nephis', nameType: 'true', self: 'ข้า' } }], 'Nephis is Changing Star.', 'เนฟิสคือดาราเปลี่ยนผัน');
  assert.deepEqual((await find('Changing Star')).profile.suggested, { sameAs: 'Nephis', nameType: 'true' });
  assert.equal((await find('Nephis')).profile, null, 'ยังไม่ผูกจนกว่าจะกดรับ');
  await run([{ source: 'Cassie', kind: 'character', profile: { sameAs: 'Nephis' } }], 'Cassie alone.', 'แคสซี่');
  assert.equal((await find('Cassie')).profile, null, 'Nephis ไม่อยู่ในบท');

  assert.equal((await call('POST', `/glossary/${(await find('Changing Star')).id}/profile-suggestion/accept`)).status, 200);
  assert.deepEqual((await find('Nephis')).profile.aliases, [{ name: 'Changing Star', type: 'true' }]);
  assert.equal((await find('Changing Star')).profile, null);
  await run([{ source: 'Changing Star', kind: 'character', profile: { sameAs: 'Cassie' } }], 'Changing Star Cassie', 'x');
  assert.equal((await find('Changing Star')).profile, null, 'ผูกกับเนฟิสแล้ว ไม่เสนอซ้ำ');

  // เปลี่ยนชื่อหลักไปกลับ: ข้อมูลไม่หาย ชนิดชื่อสลับตาม
  await call('PUT', `/glossary/${(await find('Nephis')).id}`, { profile: { ...(await find('Nephis')).profile, self: 'ฉัน', nameType: 'real' } });
  const swapped = await call('POST', `/glossary/${(await find('Nephis')).id}/make-main`, { name: 'changing star' });
  assert.deepEqual([swapped.data.source, swapped.data.profile.self, swapped.data.profile.nameType], ['Changing Star', 'ฉัน', 'true']);
  assert.deepEqual(swapped.data.profile.aliases, [{ name: 'Nephis', type: 'real' }]);
  assert.equal((await find('Nephis')).profile, null);
  const back = await call('POST', `/glossary/${(await find('Changing Star')).id}/make-main`, { name: 'Nephis' });
  assert.deepEqual([back.data.source, back.data.profile.nameType, back.data.profile.aliases], ['Nephis', 'real', [{ name: 'Changing Star', type: 'true' }]]);
  assert.equal((await call('POST', `/glossary/${(await find('Nephis')).id}/make-main`, { name: 'Cassie' })).status, 400);
});

// ---------- พูดถึง/ปรากฏตัวครั้งแรก · รวมชื่อ ----------
test('พูดถึงครั้งแรก ≠ ปรากฏตัวครั้งแรก · ชื่อในชื่อตอน/ในคำพูดคนอื่นไม่นับว่าอยู่ในฉาก · ยืนยันเองได้', async () => {
  const series = await seriesWith('First', [{ source: 'Rain', target: 'เรน' }, { source: 'Jet', target: 'เจ็ท' }]);
  const items = [
    'Chapter 1: Jet\n\nHis little sister was called Rain.\n\n"Rain said so," he lied.',
    'Chapter 2: B\n\nJet slowly nodded.',
    'Chapter 3: C\n\n"Hi," said Rain.',
  ].map((text) => ({ text }));
  await call('POST', `/series/${series.id}/chapters`, { items });
  await translateAll(series.id);
  const get = async (s) => (await call('GET', `/series/${series.id}/characters`)).data.find((c) => c.source === s);
  let rain = await get('Rain');
  assert.deepEqual([rain.mention.number, rain.appearance.number, rain.chapterCount], [1, 3, 2]);
  assert.match(rain.mention.excerpt, /little sister was called Rain/);
  const jet = await get('Jet');
  assert.deepEqual([jet.mention.number, jet.appearance.number], [2, 2]);
  assert.equal((await call('PUT', `/glossary/${rain.id}/first-chapter`, { number: 3 })).data.profile.firstChapter, 3);
  assert.equal((await call('PUT', `/glossary/${rain.id}/first-chapter`, { number: 'x' })).status, 400);
});

test('หาคู่ชื่อคนเดียวกัน: ยศ+ชื่อ / โน้ต / เขียนติดกัน · "ที่ซันนี่เรียก" ไม่นับ · ตอบไม่ใช่แล้วไม่เสนอซ้ำ · รวมแล้วหายจากรายการ', async () => {
  const series = await seriesWith('Merge', [
    { source: 'Jet', target: 'เจ็ท' },
    { source: 'Master Jet', target: 'ปรมาจารย์เจ็ท' },
    { source: 'Master', target: 'ปรมาจารย์', kind: 'term' },
    { source: 'Nephis', target: 'เนฟิส' },
    { source: 'Changing Star', target: 'ดาราเปลี่ยนผัน', note: 'True Name of Nephis' },
    { source: 'Sunny', target: 'ซันนี่' },
    { source: 'Hero', target: 'ฮีโร่', note: 'ชื่อที่ซันนี่ตั้งให้ทหารหนุ่ม' },
    { source: 'Auro of the Nine', target: 'ออโร' },
  ]);
  await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nJet. Jet Master Jet. Hero… Auro of the Nine. Sunny and Nephis left. Sunny, Nephis.' }, { text: 'Chapter 2: B\n\nJet met Nephis. Hero ran.' }] });
  await translateAll(series.id);
  const entries = await glossaryRepo.listEntries(series.id);
  const id = async (s) => entries.find((e) => e.source === s).id;
  const name = (i) => entries.find((e) => e.id === i).source;
  const get = async () => (await call('GET', `/series/${series.id}/characters/merge-suggestions`)).data;
  let list = await get();
  assert.deepEqual(list.map((x) => `${name(x.mainId)}<${name(x.aliasId)}:${x.type}`).sort(), ['Hero<Auro of the Nine:', 'Jet<Master Jet:rank', 'Nephis<Changing Star:true']);
  assert.ok(list.every((x) => x.reasons.length > 0));

  await call('POST', `/glossary/${await id('Hero')}/not-same`, { otherId: await id('Auro of the Nine') });
  const merged = await call('POST', `/glossary/${await id('Nephis')}/merge`, { otherId: await id('Changing Star'), type: 'true' });
  assert.deepEqual(merged.data.profile.aliases, [{ name: 'Changing Star', type: 'true' }]);
  list = await get();
  assert.deepEqual(list.map((x) => name(x.aliasId)), ['Master Jet']);
  assert.equal((await call('POST', `/glossary/${await id('Jet')}/merge`, { otherId: await id('Changing Star') })).status, 409, 'เป็นของเนฟิสแล้ว');
  assert.equal((await call('POST', `/glossary/${await id('Nephis')}/merge`, { otherId: await id('Master') })).status, 400, 'ไม่ใช่ตัวละคร');

  // รวมคนที่มีชื่อผูกอยู่: ชื่อย้ายตามมาหมด · เติมเฉพาะช่องว่าง
  await call('PUT', `/glossary/${await id('Nephis')}`, { profile: { ...(await glossaryRepo.getEntry(await id('Nephis'))).profile, self: 'ฉัน', gender: 'female' } });
  await call('PUT', `/glossary/${await id('Sunny')}`, { profile: { self: 'ผม' } });
  const big = await call('POST', `/glossary/${await id('Sunny')}/merge`, { otherId: await id('Nephis') });
  assert.deepEqual(big.data.profile.aliases.map((a) => a.name), ['Nephis', 'Changing Star']);
  assert.deepEqual([big.data.profile.self, big.data.profile.gender], ['ผม', 'female']);
  assert.equal((await glossaryRepo.getEntry(await id('Nephis'))).profile.self, 'ฉัน', 'ข้อมูลเดิมยังอยู่ ถ้าแยกออกก็กลับมา');
  assert.equal((await glossaryRepo.getEntry(await id('Nephis'))).target, 'เนฟิส');
});

test('ข้อเสนอสรรพนาม: ตัดคำขัดกับโลก · เกิน 2 คำทิ้งทั้งช่อง · AI บอกว่าอยู่ในฉาก → เสนอบทปรากฏตัว', async () => {
  const series = await seriesWith('Tight', [{ source: 'Rock', target: 'ร็อค' }, { source: 'Caster', target: 'คาสเตอร์' }]);
  const find = async (source) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === source);
  await collectTerms({
    series,
    allEntries: await glossaryRepo.listEntries(series.id),
    sourceText: 'Chapter 22: X\n\nRock and Caster.',
    translation: 'ฉัน เรา ข้า ผม เธอ นาย เจ้า',
    termsRaw: JSON.stringify([
      { source: 'Rock', kind: 'character', profile: { world: 'modern', self: 'ฉัน/ข้า', others: 'เธอ/นาย/เจ้า/เรา', present: true } },
      { source: 'Caster', kind: 'character', profile: { gender: 'male' } },
    ]),
  });
  assert.deepEqual((await find('Rock')).profile.suggested, { world: 'modern', self: 'ฉัน', firstChapter: 22 });
  assert.deepEqual((await find('Caster')).profile.suggested, { gender: 'male' });
  const ok = await call('POST', `/glossary/${(await find('Rock')).id}/profile-suggestion/accept`);
  assert.deepEqual([ok.data.profile.firstChapter, ok.data.profile.self], [22, 'ฉัน']);
});

test('เปลี่ยนชื่อ: เนื้อเรื่อง + สรุปตอน + ชื่อตอนที่ตั้งเอง + โน้ต + ข้อมูลตัวละคร · dryRun ไม่แก้ · สถานะศัพท์ไม่เปลี่ยน · เปลี่ยนกลับได้', async () => {
  const series = await seriesWith('Rename', [{ source: 'Caster', target: 'คาสเตอร์' }, { source: 'Sunny', target: 'ซันนี่' }]);
  await glossaryRepo.addAutoEntries(series.id, [{ source: 'Han Li', target: 'ฮันหลี', kind: 'term', note: 'ตระกูลของคาสเตอร์' }]);
  const find = async (s) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === s);
  await call('PUT', `/glossary/${(await find('Sunny')).id}`, { profile: { self: 'ฉัน', role: 'คู่แข่งคาสเตอร์', special: [{ to: 'คาสเตอร์', use: 'นาย' }] } });
  const { data: added } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nCaster ran.' }] });
  const id = added.added[0].id;
  await chapterRepo2.saveTranslation(id, 'บทที่ 1: เอ\n\nคาสเตอร์วิ่ง', 'm');
  await call('PUT', `/chapters/${id}`, { summary: 'คาสเตอร์กับคาสเตอร์', nameTh: 'คาสเตอร์มา' });
  const body = { from: 'คาสเตอร์', to: 'แคสเตอร์' };

  const dry = await call('POST', `/series/${series.id}/replace`, { ...body, dryRun: true });
  assert.deepEqual([dry.data.total, dry.data.extras], [1, { summaries: 2, titles: 1, notes: 1, profiles: 2 }]);
  assert.match((await call('GET', `/chapters/${id}`)).data.summary, /^คาสเตอร์/);

  await call('POST', `/series/${series.id}/replace`, body);
  const ch = (await call('GET', `/chapters/${id}`)).data;
  assert.equal(ch.summary, 'แคสเตอร์กับแคสเตอร์');
  assert.equal(ch.titleTh, 'บทที่ 1: แคสเตอร์มา');
  assert.equal(ch.text, 'บทที่ 1: เอ\n\nแคสเตอร์วิ่ง');
  assert.equal(ch.aiTranslation, 'บทที่ 1: เอ\n\nคาสเตอร์วิ่ง', 'ฉบับ AI เดิมเก็บไว้');
  assert.deepEqual([(await find('Han Li')).note, (await find('Han Li')).status], ['ตระกูลของแคสเตอร์', 'trial']);
  assert.deepEqual([(await find('Sunny')).profile.role, (await find('Sunny')).profile.special, (await find('Sunny')).profile.self], ['คู่แข่งแคสเตอร์', [{ to: 'แคสเตอร์', use: 'นาย' }], 'ฉัน']);
  const left = await call('POST', `/series/${series.id}/replace`, { ...body, dryRun: true });
  assert.deepEqual([left.data.total, Object.values(left.data.extras)], [0, [0, 0, 0, 0]]);

  await call('POST', `/series/${series.id}/replace`, { from: 'แคสเตอร์', to: 'คาสเตอร์' });
  const back = (await call('GET', `/chapters/${id}`)).data;
  assert.deepEqual([back.summary, back.hasEdit], ['คาสเตอร์กับคาสเตอร์', false], 'เหมือนเดิมทุกจุด');
});

test('ตระกูล/สังกัด: ประเภทศัพท์ใหม่ · เก็บในข้อมูลตัวละคร · เข้า prompt · AI เสนอได้เมื่อมีหลักฐานในบท · รวมชื่อแล้วสังกัดไม่หาย', async () => {
  const series = await seriesWith('Clan', [{ source: 'Caster', target: 'แคสเตอร์' }, { source: 'Nephis', target: 'เนฟิส' }, { source: 'Changing Star', target: 'ดารา' }]);
  const added = await call('POST', `/series/${series.id}/glossary`, { source: 'Han Li', target: 'ฮันหลี', kind: 'group' });
  assert.equal(added.data.kind, 'group');
  const find = async (s) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === s);
  const set = await call('PUT', `/glossary/${(await find('Caster')).id}`, { profile: { groups: ['Han Li', 'han li', ''], self: 'ผม' } });
  assert.deepEqual(set.data.profile.groups, ['Han Li']);
  assert.ok(buildGlossaryBlock([await find('Caster')]).includes('member of Han Li'));

  const run = async (group, sourceText) => await collectTerms({ series, allEntries: await glossaryRepo.listEntries(series.id), sourceText, translation: 'x', termsRaw: JSON.stringify([{ source: 'Nephis', kind: 'character', profile: { group } }]) });
  await run('Immortal Flame', 'Nephis alone.');
  assert.equal((await find('Nephis')).profile, null, 'ไม่มีหลักฐานในบท = ไม่เสนอ');
  await run('Immortal Flame', 'Nephis of the Immortal Flame clan.');
  assert.deepEqual((await find('Nephis')).profile.suggested, { group: 'Immortal Flame' });
  const accepted = await call('POST', `/glossary/${(await find('Nephis')).id}/profile-suggestion/accept`);
  assert.deepEqual(accepted.data.profile.groups, ['Immortal Flame']);
  await call('PUT', `/glossary/${(await find('Changing Star')).id}`, { profile: { groups: ['Academy'] } });
  const merged = await call('POST', `/glossary/${(await find('Nephis')).id}/merge`, { otherId: (await find('Changing Star')).id });
  assert.deepEqual(merged.data.profile.groups, ['Immortal Flame', 'Academy']);
});

test('กันสปอยล์: ตอนที่ยังไม่แปลไม่นับ · แปลเพิ่มแล้วนับเพิ่มทันที · ตัวอย่างประโยคของศัพท์มาจากบทที่แปลแล้วเท่านั้น', async () => {
  const series = await seriesWith('NoSpoil', [{ source: 'Effie', target: 'เอฟฟี่' }, { source: 'Aspect', target: 'แอสเปกต์', kind: 'term' }, { source: 'Wolf', target: 'หมาป่า', kind: 'term' }]);
  const items = ['Chapter 1: Aspect\n\nNothing here.', 'Chapter 2: B\n\nEffie ran. Her Aspects woke.', 'Chapter 3: C\n\nEffie died with the aspect.'].map((text) => ({ text }));
  const { data } = await call('POST', `/series/${series.id}/chapters`, { items });
  const id = async (s) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === s).id;
  const effie = async () => (await call('GET', `/series/${series.id}/characters`)).data.find((c) => c.source === 'Effie');
  const usage = async (s) => (await call('GET', `/glossary/${await id(s)}/usage`)).data;
  assert.deepEqual([(await effie()).chapterCount, (await effie()).mention, await usage('Aspect')], [0, null, { count: 0, translated: 0, first: null }]);
  await chapterRepo2.saveTranslation(data.added[0].id, 'ก', 'm');
  assert.deepEqual([(await usage('Aspect')).count, (await usage('Aspect')).first.number], [1, 1], 'มีแค่ในชื่อตอนก็นับ');
  await chapterRepo2.saveTranslation(data.added[1].id, 'ข', 'm');
  assert.deepEqual([(await effie()).chapterCount, (await effie()).mention.number], [1, 2]);
  assert.deepEqual([(await usage('Aspect')).count, (await usage('Wolf')).count], [2, 0]);
  assert.equal((await usage('Aspect')).translated, 2);
  assert.ok(!JSON.stringify([await effie(), await usage('Aspect')]).includes('died'));
  assert.equal((await call('GET', '/glossary/99999/usage')).status, 404);
});

// ---------- รูปตัวละคร ----------
const PNG = 'data:image/png;base64,' + Buffer.from('fake-image-1').toString('base64');
const PNG2 = 'data:image/png;base64,' + Buffer.from('fake-image-2').toString('base64');
test('รูปตัวละคร: ใส่/เปลี่ยน/เอาออก ไม่เปลี่ยนสถานะชื่อ · รวมชื่อ/สลับชื่อหลักรูปไม่หาย · ลบตัวละครรูปหายตาม', async () => {
  const series = await seriesWith('Pics', [{ source: 'Nephis', target: 'เนฟิส' }, { source: 'Changing Star', target: 'ดารา' }, { source: 'Rune', target: 'รูน', kind: 'term' }]);
  await glossaryRepo.addAutoEntries(series.id, [{ source: 'Effie', target: 'เอฟฟี่', kind: 'character', note: '' }]);
  const find = async (s) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === s);
  const img = async (s) => {
    const r = await fetch(`${base}/glossary/${(await find(s)).id}/image`);
    return r.status === 200 ? Buffer.from(await r.arrayBuffer()).toString() : null;
  };
  assert.equal((await find('Nephis')).imageVersion, null);
  const put = async (s, dataUrl) => call('PUT', `/glossary/${(await find(s)).id}/image`, { dataUrl });
  const v1 = (await put('Nephis', PNG)).data.imageVersion;
  const v2 = (await put('Nephis', PNG2)).data.imageVersion;
  assert.ok(v1 && v2 > v1, 'เลขรุ่นเปลี่ยนทุกครั้ง');
  assert.equal(await img('Nephis'), 'fake-image-2');
  assert.equal((await put('Rune', PNG)).status, 404, 'ไม่ใช่ตัวละคร');
  assert.equal((await put('Nephis', 'data:text/html;base64,PGI+')).status, 400);
  await put('Effie', PNG);
  assert.deepEqual([(await find('Effie')).status, (await find('Effie')).origin], ['trial', 'auto'], 'ใส่รูปไม่ใช่การยืนยันชื่อ');

  await call('POST', `/glossary/${(await find('Changing Star')).id}/merge`, { otherId: (await find('Nephis')).id });
  assert.equal(await img('Changing Star'), 'fake-image-2', 'ตัวหลักไม่มีรูป ใช้รูปของชื่อที่รวมเข้ามา');
  await put('Changing Star', PNG);
  await call('POST', `/glossary/${(await find('Changing Star')).id}/make-main`, { name: 'Nephis' });
  assert.deepEqual([await img('Nephis'), await img('Changing Star')], ['fake-image-1', 'fake-image-2'], 'รูปของการ์ดย้ายตามชื่อหลัก ไม่มีรูปไหนหาย');

  assert.equal((await call('DELETE', `/glossary/${(await find('Nephis')).id}/image`)).data.imageVersion, null);
  const effie = (await find('Effie')).id;
  await call('DELETE', `/glossary/${effie}`);
  assert.equal(await glossaryRepo.getImage(effie), null);
});

// ---------- มีผลตั้งแต่บทที่ ----------
test('มีผลตั้งแต่บทที่: ชื่ออื่น/สังกัดไม่เข้า prompt ของบทก่อนหน้า · ตอนไม่มีเลขใช้บทก่อนหน้า · ไม่ตั้ง = เหมือนเดิมทุกตัวอักษร', async () => {
  const { entriesAt, normalizeProfile } = require('../src/services/characterProfile');
  const { matchEntries } = require('../src/services/glossary');
  const series = await seriesWith('From', [{ source: 'Sunny', target: 'ซันนี่' }, { source: 'Lost', target: 'ผู้สูญหาย' }]);
  const find = async (s) => (await glossaryRepo.listEntries(series.id)).find((e) => e.source === s);
  const saved = await call('PUT', `/glossary/${(await find('Sunny')).id}`, {
    profile: { self: 'ฉัน', aliases: [{ name: 'Lost', type: 'true', from: 3 }, { name: 'Sunless' }], groups: ['Han Li', 'Academy'], groupFrom: { 'han li': 2, nothing: 5, academy: -1 } },
  });
  assert.deepEqual(saved.data.profile.aliases, [{ name: 'Lost', type: 'true', from: 3 }, { name: 'Sunless', type: '' }]);
  assert.deepEqual(saved.data.profile.groupFrom, { 'han li': 2 });
  const block = async (n) => buildGlossaryBlock(matchEntries('Sunny met Lost.', entriesAt(await glossaryRepo.listEntries(series.id), n)));
  assert.ok(!/Lost \[True/.test(await block(1)) && !(await block(1)).includes('Han Li') && (await block(1)).includes('Academy') && (await block(1)).includes('Sunless'));
  assert.ok((await block(2)).includes('Han Li') && !(await block(2)).includes('same person as Lost'));
  assert.ok((await block(3)).includes('same person as Lost [True Name]'));
  assert.equal(await block(null), await block(3), 'แปลด่วน (ไม่รู้บท) ไม่ตัด');
  const plain = normalizeProfile({ self: 'ผม', aliases: ['A'], groups: ['B'] });
  assert.deepEqual(plain.aliases, [{ name: 'A', type: '' }]);
  assert.equal('groupFrom' in plain, false);

  const items = ['Prologue\n\nSunny.', 'Chapter 1: A\n\nLost ran.', 'Chapter 3: C\n\nLost ran to Sunny.'].map((text) => ({ text }));
  const { data } = await call('POST', `/series/${series.id}/chapters`, { items });
  const ids = data.added.map((c) => c.id);
  assert.deepEqual(await Promise.all(ids.map((id) => chapterRepo2.numberAt(id))), [0, 1, 3]);

  // หน้าตัวละคร: แปลถึงบท 1 → ยังเป็นคนละการ์ด และไม่ถามรวม (ถาม = สปอยล์) · แปลถึงบท 3 → รวมการ์ด
  const list = async () => (await call('GET', `/series/${series.id}/characters`)).data;
  await chapterRepo2.saveTranslation(ids[1], 'ก', 'm');
  assert.equal((await list()).find((c) => c.source === 'Lost').aliasOf, null);
  assert.deepEqual((await call('GET', `/series/${series.id}/characters/merge-suggestions`)).data, []);
  await chapterRepo2.saveTranslation(ids[2], 'ข', 'm');
  assert.equal((await list()).find((c) => c.source === 'Lost').aliasOf, (await find('Sunny')).id);
});
test('มีผลตั้งแต่บทที่: คำขอแปลจริงของบทนั้นใช้ข้อมูล ณ บทนั้น', async () => {
  const series = await seriesWith('From2', [{ source: 'Jet', target: 'เจ็ท' }]);
  await call('PUT', `/glossary/${(await glossaryRepo.listEntries(series.id))[0].id}`, { profile: { self: 'ฉัน', groups: ['Night House'], groupFrom: { 'night house': 2 } } });
  const { data } = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nJet ran.' }, { text: 'Chapter 2: B\n\nJet sat.' }] });
  const seen = [];
  const original = gemini.translateText;
  gemini.translateText = async (text, _p, options) => {
    seen.push(options.systemInstruction.includes('Night House'));
    options.onChunk?.('บทที่ 1: ก\n\nเจ็ทวิ่ง');
    return 'บทที่ 1: ก\n\nเจ็ทวิ่ง';
  };
  try {
    for (const c of data.added) {
      const r = await fetch(`${base}/chapters/${c.id}/translate/stream`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      await r.text();
    }
  } finally {
    gemini.translateText = original;
  }
  assert.deepEqual(seen, [false, true]);
});

test('คำเรียกปนในคำพูดเดียว: จับ นาย/คุณ, พวกเจ้า/พวกเธอ, ผม/ฉัน · คำนามและคนละคำพูดไม่เตือน', async () => {
  const { findMixedHits } = require('../src/utils/pronounCheck');
  const w = (t, e) => findMixedHits(t, e).map((h) => h.word);
  assert.deepEqual(w('“ดวงของคุณซวยจริงๆ นายมีอิสระที่จะทำอะไรก็ได้”'), ['คุณ / นาย']);
  assert.deepEqual(w('“พวกเจ้าจะถูกดึงเข้าไป เมื่อพวกเธอไปถึง”'), ['พวกเจ้า / พวกเธอ']);
  assert.deepEqual(w('“ผมคิดว่าคุณจะถามว่าฉันคิดอะไร”'), ['ผม / ฉัน']);
  assert.deepEqual(w('“มาสิ นายน่ะ” เขาพูด “คุณหมอรอคุณอยู่”'), []);
  assert.deepEqual(w('“ทาสเจ้าเล่ห์กับเจ้านายของนาย มันดื่มไปเยอะ”', [{ target: 'ทาสเจ้าเล่ห์' }]), []);
  assert.deepEqual(w('“นายไม่รู้เหรอว่าเธอเป็นใคร พวกเรารู้”'), []);
  assert.deepEqual(w('‘บอกไปว่า “ขอบคุณครับ ผมจะไม่ทำ” ฉันคิด’'), []);
});
