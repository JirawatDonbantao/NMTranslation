// สำนวนที่เตือนของเรื่อง: เพิ่ม/แก้/ปิด/คืนค่า · ไม่ชนกับคลังศัพท์
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const sql = require('./sql');
const { STYLE_RULES, findStyleHits, findStyleMatches } = require('../src/utils/styleCheck');
const { findIssues } = require('../src/utils/issues');
const { LIMITS, activeRules, effectiveRules, parseRules, putRule, serializeRules, validateRule } = require('../src/services/styleRules');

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
async function story(...translations) {
  const series = (await call('POST', '/series', { name: `Style ${++n}` })).data;
  const { added } = (await call('POST', `/series/${series.id}/chapters`, { items: translations.map((t, i) => ({ text: `Chapter ${i + 1}: A ${n}\n\n${t.split('\n').map((_, k) => `Line ${k}.`).join('\n\n')}` })) })).data;
  for (const [i, c] of added.entries()) await sql.run("UPDATE chapters SET status = 'done', ai_translation = ? WHERE id = ?", [`บทที่ ${i + 1}: ก\n\n${translations[i].split('\n').join('\n\n')}`, c.id]);
  return { url: `/series/${series.id}`, ids: added.map((c) => c.id) };
}
const rule = (word, extra = {}) => ({ word, max: 0, hint: '', except: [], ...extra });
const find = (data, word) => data.rules.find((r) => r.word === word);

test('“ความสามารถ” ไม่นับเป็น “สามารถ” (บท 26 จริง) · ทำการบ้านไม่นับเป็นทำการ', async () => {
  const able = STYLE_RULES.find((r) => r.word === 'สามารถ');
  assert.deepEqual(findStyleMatches('ความสามารถของเขาสามารถช่วยได้ ไร้ความสามารถ', able), [[16, 22]]);
  assert.deepEqual(findStyleHits('ความสามารถ ความสามารถ ความสามารถ ความสามารถ'), []);
  assert.deepEqual(findStyleHits('ไปที่ทำการแล้วทำการบ้าน'), []);
  assert.equal(findStyleHits('เริ่มทำการไต่')[0].count, 1);
});

test('คลังศัพท์ชนะเสมอ: คำแปลที่สั่งให้ใช้ไม่ถูกเตือน · คำห้ามใช้ไม่เตือนซ้ำ', async () => {
  const entries = [{ source: 'Aspect Power', target: 'พลังได้รับการอวยพร', avoid: '' }, { source: 'x', target: 'ย', avoid: 'ทำการ' }];
  const issues = findIssues('พลังได้รับการอวยพร แต่เขาได้รับการฝึก\n\nเขาทำการไต่', { entries });
  assert.deepEqual(issues.map((i) => [i.kind, i.count]), [['avoid', 1], ['style', 1]]);
  assert.equal(issues[1].word, 'ได้รับการ');
});

test('ตรวจข้อมูล: ผิดชนิด ยาว สั้น คำยกเว้นไม่เกี่ยว ตัดคำมาผิด', async () => {
  const bad = [null, [], { word: 5, max: 0 }, rule('ก'), rule('..'), rule('x'.repeat(41)), rule('ก\nข'), rule('้งนม'), rule('กขค', { max: -1 }), rule('กขค', { max: 51 }), rule('กขค', { max: '2' }), rule('กขค', { max: 1.5 }), rule('กขค', { except: 'กขคง' }), rule('กขค', { except: ['กขค'] }), rule('กขค', { except: ['งจ'] }), rule('กขค', { except: Array.from({ length: 21 }, (_, i) => `กขค${i}`) }), rule('กขค', { except: [`กขค${'ง'.repeat(60)}`] })];
  for (const input of bad) assert.ok(validateRule(input).error, JSON.stringify(input));
  assert.deepEqual(validateRule({ word: '  ก  ข ', max: 1, hint: 5, except: ['ก ขค', ' ก ขค '], off: 'yes', extra: 1 }).rule, { word: 'ก ข', max: 1, hint: '', except: ['ก ขค'], off: false });
  assert.equal(validateRule(rule('ทํา')).rule.word, 'ทำ');
});

test('ข้อมูลในฐานข้อมูลเสีย/ซ้ำ = ใช้ชุดของระบบ ไม่พัง', async () => {
  for (const raw of ['', null, '{', '5', '{"a":1}', '[null,{"word":1}]']) assert.deepEqual(parseRules(raw), []);
  assert.equal(parseRules(JSON.stringify([rule('กขค'), rule('กขค', { max: 3 })])).length, 1);
  assert.equal(serializeRules([]), '');
  assert.equal(activeRules(undefined).length, STYLE_RULES.length);
});

test('แก้/ปิดของระบบ · แก้กลับเหมือนเดิม = ไม่เก็บ · เพิ่ม/เปลี่ยนคำ/จำกัดจำนวน', async () => {
  let saved = putRule([], { ...rule('ทว่า'), max: 5, hint: 'x' }).saved;
  assert.deepEqual([find({ rules: effectiveRules(saved) }, 'ทว่า').max, effectiveRules(saved).length], [5, STYLE_RULES.length]);
  saved = putRule(saved, { ...STYLE_RULES[0], off: true }).saved;
  assert.ok(!activeRules(saved).some((r) => r.word === 'ทว่า'));
  assert.deepEqual(putRule(saved, { ...STYLE_RULES[0], off: false }).saved, []);
  assert.equal(putRule([], rule('ทว่า'), { isNew: true }).status, 409);
  assert.equal(putRule([], rule('ใหม่'), { previous: 'ทว่า' }).status, 400);
  assert.equal(putRule([], rule('ใหม่'), { previous: 'ไม่มี' }).status, 404);
  saved = putRule([rule('หนึ่ง'), rule('สอง')], rule('สาม'), { previous: 'หนึ่ง' }).saved;
  assert.deepEqual(saved.map((r) => r.word), ['สาม', 'สอง']);
  assert.equal(putRule(saved, rule('สอง'), { previous: 'สาม' }).status, 409);
  const many = Array.from({ length: LIMITS.custom }, (_, i) => rule(`คำที่${i}`));
  assert.equal(putRule(many, rule('เกิน'), { isNew: true }).status, 400);
  assert.ok(putRule(many, rule('ทว่า', { max: 9 })).saved, 'แก้ของระบบได้แม้เพิ่มเองเต็ม');
});

test('API: เพิ่มแล้วเตือนในบท · ปิดแล้วหาย · คืนค่า/ลบ · คนละเรื่องไม่ปนกัน', async () => {
  const { url, ids } = await story('เขาราวกับว่าหลับ\nราวกับว่าฝัน');
  const other = await story('ราวกับว่าฝัน');
  const issuesOf = async (id) => (await call('GET', `/chapters/${id}`)).data.issues.map((i) => i.key);
  assert.deepEqual(await issuesOf(ids[0]), []);
  const put = await call('PUT', `${url}/style-rules`, { ...rule('ราวกับว่า', { max: 1, hint: 'ใช้ เหมือน' }), isNew: true });
  assert.deepEqual([put.status, find(put.data, 'ราวกับว่า').usage], [200, { count: 2, chapters: 1, warned: 1, examples: [] }]);
  assert.deepEqual(await issuesOf(ids[0]), ['style:ราวกับว่า']);
  assert.deepEqual(await issuesOf(other.ids[0]), []);
  assert.equal((await call('PUT', `${url}/style-rules`, { ...rule('ราวกับว่า'), isNew: true })).status, 409);
  await call('PUT', `${url}/style-rules`, { ...rule('ราวกับว่า', { max: 1 }), previous: 'ราวกับว่า', off: true });
  assert.deepEqual(await issuesOf(ids[0]), []);
  assert.equal(find((await call('DELETE', `${url}/style-rules?word=${encodeURIComponent('ราวกับว่า')}`)).data, 'ราวกับว่า'), undefined);
  assert.equal((await call('DELETE', `${url}/style-rules?word=zz`)).status, 404);
  await call('PUT', `${url}/style-rules`, { ...STYLE_RULES[0], max: 9 });
  assert.equal(find((await call('DELETE', `${url}/style-rules?word=${encodeURIComponent('ทว่า')}`)).data, 'ทว่า').max, 2);
  assert.equal((await call('GET', '/series/99999/style-rules')).status, 404);
  assert.equal((await call('PUT', `${url}/style-rules`)).status, 400);
});

test('API: ตัวอย่างก่อนบันทึก ไม่เก็บ · ย่อหน้าที่ยังเป็นต้นฉบับไม่นับ · บอกคำที่ชน', async () => {
  const { url, ids } = await story('เขาราวกับว่าหลับ\nเฉยๆ', 'ราวกับว่าฝัน');
  const preview = async (body) => (await call('POST', `${url}/style-rules/preview`, body)).data;
  const p = await preview(rule('ราวกับว่า'));
  assert.deepEqual([p.count, p.chapters, p.warned, p.examples.length, p.conflict, p.taken, p.short], [2, 2, 2, 2, null, null, false]);
  assert.deepEqual([p.examples[0].number, p.examples[0].before, p.examples[0].after], [1, 'เขา', 'หลับ']);
  assert.equal((await preview(rule('ราวกับว่า', { except: ['เขาราวกับว่า'] }))).count, 1);
  assert.ok((await preview(rule('ก'))).error);
  assert.equal((await preview(rule('ทว่า'))).taken.builtin, true);
  assert.equal((await preview(rule('ไป'))).short, true);
  await call('POST', `${url}/glossary`, { source: 'Dream', target: 'ราวกับว่า', avoid: 'เหมือนว่า' });
  assert.match((await preview(rule('ราวกับว่า'))).conflict, /Dream/);
  assert.match((await preview(rule('เหมือนว่า'))).conflict, /ห้ามใช้/);
  for (const word of ['ราวกับว่า', 'เหมือนว่า']) assert.equal((await call('PUT', `${url}/style-rules`, { ...rule(word), isNew: true })).status, 409);
  assert.equal((await call('GET', url)).data.styleRules.length, 0);
  // ต้นฉบับค้างอยู่ในคำแปล (แปลเองยังไม่ครบ)
  const source = (await call('GET', `/chapters/${ids[0]}`)).data.sourceText;
  await sql.run('UPDATE chapters SET ai_translation = ? WHERE id = ?', [source, ids[0]]);
  assert.equal((await preview(rule('Line'))).count, 0);
});

test('บันทึกตั้งค่าเรื่องไม่ลบสำนวน · เพิ่มศัพท์ทีหลังที่ชนกับสำนวน = เลิกเตือนเอง และแก้/ปิดสำนวนยังได้', async () => {
  const { url, ids } = await story('เขาราวกับว่าหลับ');
  await call('PUT', `${url}/style-rules`, { ...rule('ราวกับว่า'), isNew: true });
  await call('PUT', url, { name: `Renamed ${n}`, styleNote: 'x' });
  assert.equal((await call('GET', url)).data.styleRules.length, 1);
  await call('POST', `${url}/glossary`, { source: 'As if', target: 'ราวกับว่า' });
  assert.deepEqual((await call('GET', `/chapters/${ids[0]}`)).data.issues, []);
  const list = (await call('GET', `${url}/style-rules`)).data;
  assert.match(find(list, 'ราวกับว่า').conflict, /As if/);
  assert.equal((await call('PUT', `${url}/style-rules`, { ...rule('ราวกับว่า'), previous: 'ราวกับว่า', off: true })).status, 200);
});

test('ฐานข้อมูลเดิมที่ไม่มีคอลัมน์ได้คอลัมน์ใหม่ ข้อมูลเดิมไม่หาย', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const Database = require('better-sqlite3');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmt-mig-'));
  const file = path.join(dir, 'a.db');
  const open = () => execFileSync(process.execPath, ['-e', "require('./src/db/database')"], { cwd: path.join(__dirname, '..'), env: { ...process.env, NMT_DB_PATH: file } });
  try {
    open();
    const old = new Database(file);
    old.prepare("INSERT INTO series (name) VALUES ('เดิม')").run();
    old.exec('ALTER TABLE series DROP COLUMN style_rules');
    old.close();
    open();
    open(); // เปิดซ้ำไม่พัง
    const now = new Database(file, { readonly: true });
    assert.deepEqual(now.prepare('SELECT name, style_rules FROM series').all(), [{ name: 'เดิม', style_rules: '' }]);
    now.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
