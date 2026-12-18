// 17 ธ.ค. 2026: ระบบ "แปล / ทับศัพท์" ของศัพท์และชื่อตัวละคร
// ปัญหาจริง: Saint = นักบุญ (ระดับ) แต่ Saint = เซนต์ (ชื่อเล่นของนักบุญหิน) · ชื่อเรียกอื่นไม่มีคำไทยของตัวเอง ยืมจากศัพท์ที่สะกดเหมือนกัน
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const { matchEntries, buildGlossaryBlock } = require('../src/services/glossary');
const { normalizeProfile, profilePromptLine } = require('../src/services/characterProfile');
const { findPronounHits } = require('../src/utils/pronounCheck');
const { findIssues } = require('../src/utils/issues');
const { validateNewTerms, TERMS_INSTRUCTION } = require('../src/services/termExtraction');

const SAINT = { source: 'Saint', target: 'นักบุญ', kind: 'term', note: 'ระดับ', profile: null };
const stone = (alias) => ({
  source: 'Stone Saint',
  target: 'นักบุญหิน',
  kind: 'character',
  note: 'เงาของซันนี่',
  profile: normalizeProfile({ world: 'ancient', self: 'ข้า', aliases: [{ name: 'Saint', type: 'nick', ...alias }] }),
});
const TEXT = 'The Saint met Saint Tyris. Stone Saint stood.';

// prompt ของข้อมูลแบบเดิม (ก่อนมีระบบนี้) ต้องเหมือนเดิมทุกตัวอักษร = คำแปลที่จำไว้ยังใช้ได้
const OLD_PROMPT =
  'MANDATORY GLOSSARY for this series. Whenever a source term below appears (including plural or possessive forms), translate it exactly as the given Thai, every time, and never invent an alternative. Apply a term only where the source uses it as the in-world term (usually capitalized); ordinary lowercase uses of the same word keep their normal meaning. Notes describe the character (gender, how they speak); use them to choose pronouns and register.\n- Stone Saint → นักบุญหิน [ตัวละคร] — เงาของซันนี่\n- Saint → นักบุญ [ศัพท์] — ระดับ\n\nCHARACTER VOICE TABLE (mandatory). Use exactly these Thai pronouns for each character in dialogue and inner thoughts; a specific listener rule ("to X") wins over "calls others". Narration still refers to them by name or เขา/เธอ.\n- นักบุญหิน (Stone Saint, same person as Saint [nickname]): native of the ancient/fantasy world (uses old-style pronouns) · calls self: ข้า\n\nSEVERAL NAMES, ONE PERSON. Names marked "same person as" above belong to one character. At every spot, use the Thai of exactly the name the source uses there; never replace one name with another (a nickname with a real name, or any name with a True Name), and never add a name or explain the link, because some names are secret in the story.';

test('ข้อมูล: ชื่อเรียกอื่นเก็บคำไทย + แปล/ทับศัพท์ได้ · ของเดิมหน้าตาเหมือนเดิม · ศัพท์เก็บแบบที่เลือก + อีกแบบ', () => {
  assert.deepEqual(stone({}).profile.aliases, [{ name: 'Saint', type: 'nick' }], 'ไม่กรอก = ไม่มีคีย์ใหม่');
  assert.deepEqual(stone({ target: ' เซนต์ ', form: 'transliterate' }).profile.aliases, [{ name: 'Saint', type: 'nick', target: 'เซนต์', form: 'transliterate' }]);
  assert.deepEqual(stone({ target: 'เซนต์', form: 'robot' }).profile.aliases, [{ name: 'Saint', type: 'nick', target: 'เซนต์' }], 'แบบที่ไม่รู้จักถูกทิ้ง');
  assert.deepEqual(normalizeProfile({ form: 'transliterate', alt: 'ไอ้พันธุ์ผสม' }), { gender: '', world: '', role: '', self: '', others: '', special: [], firstChapter: null, form: 'transliterate', alt: 'ไอ้พันธุ์ผสม' });
  assert.equal(normalizeProfile({ form: 'x', alt: '' }), null);
});

test('prompt: ไม่กรอกอะไร = เหมือนเดิมทุกตัวอักษร · เลือกแบบของศัพท์ไม่เปลี่ยน prompt (AI ใช้คำที่เลือกอย่างเดียว)', () => {
  assert.equal(buildGlossaryBlock(matchEntries(TEXT, [stone({}), SAINT])), OLD_PROMPT);
  const chosen = { ...SAINT, profile: normalizeProfile({ form: 'translate', alt: 'เซนต์' }) };
  assert.equal(buildGlossaryBlock(matchEntries(TEXT, [stone({}), chosen])), OLD_PROMPT);
});

test('prompt: ชื่อเรียกอื่นมีคำไทยของตัวเอง → บอก AI ทั้งสองความหมาย ให้ดูบริบท', () => {
  const block = buildGlossaryBlock(matchEntries(TEXT, [stone({ target: 'เซนต์', form: 'transliterate' }), SAINT]));
  assert.ok(block.includes('- Saint → นักบุญ [ศัพท์] — ระดับ'), 'ศัพท์เดิมยังอยู่');
  assert.match(block, /SAME SPELLING, DIFFERENT MEANINGS/);
  assert.match(block, /- Saint: นักบุญ \(ศัพท์\) \/ เซนต์ \(nickname of นักบุญหิน\)/);
  assert.match(block, /same person as Saint \[nickname\] = เซนต์/);
  // ชื่อเรียกอื่นที่ไม่ชนกับศัพท์: บอกคำไทยในรายการศัพท์บังคับ
  const solo = buildGlossaryBlock(matchEntries('The Saint stood.', [stone({ target: 'เซนต์', form: 'transliterate' })]));
  assert.match(solo, /- Saint → เซนต์ \[ชื่อเรียกอื่นของ นักบุญหิน\]/);
  assert.doesNotMatch(solo, /SAME SPELLING/);
  const { findMissingTerms } = require('../src/services/glossary');
  assert.deepEqual(findMissingTerms('เซนต์ยืนอยู่', matchEntries(TEXT, [stone({ target: 'เซนต์', form: 'transliterate' }), SAINT])).map((m) => m.source), ['Stone Saint'], 'บทนี้ Saint เป็นชื่อเล่นทุกจุด = ไม่เตือนว่าคำ นักบุญ หาย');
  assert.deepEqual(findMissingTerms('ยืนอยู่', matchEntries(TEXT, [stone({ target: 'เซนต์' }), SAINT])).map((m) => m.source), ['Stone Saint', 'Saint']);
  assert.equal(profilePromptLine(stone({ target: 'เซนต์' })), '- นักบุญหิน (Stone Saint, same person as Saint [nickname] = เซนต์): native of the ancient/fantasy world (uses old-style pronouns) · calls self: ข้า');
});

test('ตัวตรวจสรรพนาม: "นักบุญ" (ระดับ) ไม่ใช่ชื่อของนักบุญหิน · เซนต์ คือนักบุญหิน', () => {
  const modern = (alias) => ({ ...stone(alias), profile: normalizeProfile({ ...stone(alias).profile, world: 'modern', self: 'ฉัน' }) });
  const other = '“ข้าจะไป” นักบุญไทริสกล่าว';
  assert.deepEqual(findPronounHits(other, [modern({}), SAINT]), [], 'ไม่มีคำไทยเอง + ชนกับศัพท์ = ไม่ใช้ชื่อนั้น');
  assert.deepEqual(findPronounHits(other, [modern({ target: 'เซนต์' }), SAINT]), []);
  const hits = findPronounHits('“ข้าจะไป” เซนต์กล่าว', [modern({ target: 'เซนต์' }), SAINT]);
  assert.deepEqual(hits.map((h) => [h.name, h.word]), [['นักบุญหิน', 'ข้า']]);
});

test('ป้ายในบท: Saint ในบทนี้ นักบุญ N จุด · เซนต์ M จุด + สลับทีละจุด · ไม่นับคำที่เป็นส่วนของชื่ออื่น (นักบุญหิน)', () => {
  const entries = [stone({ target: 'เซนต์', form: 'transliterate' }), SAINT];
  const text = ['นักบุญพบนักบุญไทริส', '', 'นักบุญหินยืนอยู่ เซนต์หันมา'].join('\n');
  const issues = findIssues(text, { entries, source: 'The Saint met Saint Tyris.\n\nStone Saint stood. Saint turned.' });
  const sense = issues.find((i) => i.kind === 'sense');
  assert.ok(sense, JSON.stringify(issues));
  assert.equal(sense.title, 'Saint ในบทนี้: นักบุญ 2 จุด · เซนต์ 1 จุด');
  const paragraphs = text.split('\n').filter((l) => l.trim());
  for (const p of sense.places) assert.equal(paragraphs[p.index].slice(p.start, p.end), p.text);
  assert.deepEqual(sense.places.map((p) => [p.index, p.text, p.swap]), [[0, 'นักบุญ', 'เซนต์'], [0, 'นักบุญ', 'เซนต์'], [1, 'เซนต์', 'นักบุญ']]);
  // ไม่มีคำนี้ในต้นฉบับ (มีแต่ Stone Saint) / ไม่ได้กรอกคำไทยของชื่อ = ไม่มีป้าย
  assert.equal(findIssues(text, { entries, source: 'Stone Saint stood.' }).filter((i) => i.kind === 'sense').length, 0);
  assert.equal(findIssues(text, { entries: [stone({}), SAINT], source: 'The Saint met.' }).filter((i) => i.kind === 'sense').length, 0);
});

test('ป้ายในบท: ขึ้นเฉพาะบทที่มีคำไทยทั้งสองแบบ · มีแบบเดียว (เซนต์ 0 จุด) = ไม่มีป้าย (4.9 ค3)', () => {
  const entries = [stone({ target: 'เซนต์', form: 'transliterate' }), SAINT];
  const source = 'The Saint met Saint Tyris.';
  const only = (text) => findIssues(text, { entries, source }).filter((i) => i.kind === 'sense');
  assert.equal(only('นักบุญพบนักบุญไทริส').length, 0, 'มีแต่ นักบุญ');
  assert.equal(only('เซนต์พบเซนต์ไทริส').length, 0, 'มีแต่ เซนต์');
  assert.equal(only('นักบุญพบเซนต์').length, 1, 'มีทั้งสองแบบ = มีป้าย');
});

test('จดศัพท์อัตโนมัติ: AI บอกว่าแปลหรือทับศัพท์ + โน้ตยาวพอเขียนเหตุผล', () => {
  assert.match(TERMS_INSTRUCTION, /"form": "translate" \| "transliterate"/);
  assert.match(TERMS_INSTRUCTION, /why this Thai/);
  const note = 'ก'.repeat(280);
  const [term] = validateNewTerms([{ source: 'Mongrel', target: 'มังเกรล', kind: 'term', form: 'transliterate', note }], { sourceText: 'Chapter 1\n\nThe Mongrel ran.', translation: 'มังเกรลวิ่ง' });
  assert.deepEqual([term.form, term.note.length], ['transliterate', 280]);
  const [other] = validateNewTerms([{ source: 'Mongrel', target: 'มังเกรล', form: 'robot' }], { sourceText: 'Chapter 1\n\nThe Mongrel ran.', translation: 'มังเกรลวิ่ง' });
  assert.equal(other.form, undefined, 'ไม่บอก = ไม่มีช่องนี้ (หน้าตาเหมือนเดิม)');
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

test('API: บันทึกคำไทยของชื่อเรียกอื่น/แบบของศัพท์ · สถิติตัวละครไม่นับคำที่ชนกับศัพท์ (นักบุญคนอื่น)', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Saints' });
  const add = (source, target, kind) => call('POST', `/series/${series.id}/glossary`, { source, target, kind }).then((r) => r.data);
  const stoneEntry = await add('Stone Saint', 'นักบุญหิน', 'character');
  const saint = await add('Saint', 'นักบุญ', 'term');
  await add('Saint Tyris', 'นักบุญไทริส', 'character');
  const mongrel = await add('Mongrel', 'มังเกรล', 'term');

  const aliases = [{ name: 'Saint', type: 'nick', target: 'เซนต์', form: 'transliterate' }];
  const saved = await call('PUT', `/glossary/${stoneEntry.id}`, { profile: { aliases } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.profile.aliases, aliases);
  const term = await call('PUT', `/glossary/${mongrel.id}`, { profile: { form: 'transliterate', alt: 'ไอ้พันธุ์ผสม' } });
  assert.deepEqual([term.data.target, term.data.profile.form, term.data.profile.alt], ['มังเกรล', 'transliterate', 'ไอ้พันธุ์ผสม']);
  assert.equal(saint.kind, 'term');

  await call('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nSaint Tyris spoke. A Saint is strong.' }, { text: 'Chapter 2: B\n\nThe Stone Saint moved.' }] });
  const chapterRepo = require('../src/db/chapterRepo');
  for (const c of await chapterRepo.listSources(series.id)) await chapterRepo.saveTranslation(c.id, 'แปลแล้ว', 'm');
  const list = (await call('GET', `/series/${series.id}/characters`)).data;
  const s = list.find((c) => c.source === 'Stone Saint');
  assert.deepEqual([s.chapterCount, s.firstNumber], [1, 2], 'Saint ในบท 1 เป็นระดับ/นักบุญคนอื่น ไม่ใช่นักบุญหิน');
});
