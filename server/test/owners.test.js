// เจ้าของข้อมูล (เฟส 4.3c): สองบัญชีไม่เห็นห้องสมุดกัน ชื่อเรื่องซ้ำกันได้ แคช/โควตาแยก · คิวแปลทำในนามเจ้าของเรื่อง
// (การกันข้ามบัญชีครบทุกเส้นทาง = 4.6)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../index');
const repo = require('../src/db/glossaryRepo');
const chapterRepo = require('../src/db/chapterRepo');
const usage = require('../src/db/usageRepo');
const memory = require('../src/db/translationMemory');
const sql = require('./sql');
const { runAs, currentOwner, LOCAL } = require('../src/services/owner');

test('ไม่ได้ตั้งเจ้าของ = local · runAs เปลี่ยนเฉพาะงานข้างใน รวมถึงหลัง await', async () => {
  assert.equal(currentOwner(), LOCAL);
  await runAs('alice', async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(currentOwner(), 'alice');
  });
  assert.equal(currentOwner(), LOCAL);
});

test('ห้องสมุดเห็นเฉพาะเรื่องของตัวเอง · ชื่อเรื่องซ้ำได้ข้ามบัญชี แต่ซ้ำในบัญชีเดียวกันไม่ได้', async () => {
  const mine = await repo.createSeries('ชื่อซ้ำ');
  const theirs = await runAs('alice', () => repo.createSeries('ชื่อซ้ำ'));
  assert.notEqual(mine.id, theirs.id);
  assert.ok((await repo.listSeries()).some((s) => s.id === mine.id));
  assert.ok(!(await repo.listSeries()).some((s) => s.id === theirs.id));
  assert.deepEqual((await runAs('alice', () => repo.listSeries())).map((s) => s.id), [theirs.id]);
  await assert.rejects(repo.createSeries('ชื่อซ้ำ'), (e) => ['SQLITE_CONSTRAINT_UNIQUE', '23505'].includes(e.code));
  assert.equal(await repo.ownerOfSeries(theirs.id), 'alice');
  assert.equal(await repo.ownerOfSeries(999999), null);
});

test('แคชคำแปลและโควตาแยกตามเจ้าของ', async () => {
  await memory.saveTranslation('Hello', 'novel', 'h', 'สวัสดี', 'm');
  assert.equal((await memory.getCached('Hello', 'novel', 'h')).text, 'สวัสดี');
  assert.equal(await runAs('alice', () => memory.getCached('Hello', 'novel', 'h')), null, 'ไม่ใช้แคชของคนอื่น');
  await runAs('alice', () => memory.saveTranslation('Hello', 'novel', 'h', 'หวัดดี', 'm'));
  assert.equal((await runAs('alice', () => memory.getCached('Hello', 'novel', 'h'))).text, 'หวัดดี');
  assert.equal((await memory.getCached('Hello', 'novel', 'h')).text, 'สวัสดี');

  await usage.recordCall({ model: 'gemini-x', ok: true });
  await usage.recordCall({ model: 'gemini-x', ok: true });
  await runAs('alice', () => usage.recordCall({ model: 'gemini-x', ok: false }));
  assert.deepEqual([await usage.countToday('gemini-x'), await runAs('alice', () => usage.countToday('gemini-x'))], [2, 1]);
  await runAs('alice', () => usage.markExhausted('gemini-x', 123));
  assert.deepEqual([await usage.exhaustedUntil('gemini-x'), await runAs('alice', () => usage.exhaustedUntil('gemini-x'))], [null, 123]);
});

test('คิวแปลทำในนามเจ้าของเรื่อง: บันทึกคำขอเป็นของ alice ไม่ใช่ local', async () => {
  const gemini = require('../src/services/geminiTranslate');
  const queue = require('../src/services/queueWorker');
  const series = await runAs('alice', () => repo.createSeries('เรื่องของ alice'));
  const { added } = await chapterRepo.addChapters(series.id, [{ title: 'Chapter 1: A', number: 1, text: 'Chapter 1: A\n\nHello.', hash: 'alice-1' }]);
  const original = gemini.translateText;
  const seen = [];
  gemini.translateText = async (text, profile, options) => {
    seen.push(currentOwner());
    await usage.recordCall({ model: 'fake-model', ok: true });
    options.onModel?.({ id: 'fake-model', label: 'Fake' });
    return 'บทที่ 1: เอ\n\nสวัสดี';
  };
  try {
    await queue.enqueue(series.id, [added[0].id]);
    await queue.whenIdle();
  } finally {
    gemini.translateText = original;
  }
  assert.deepEqual(seen, ['alice']);
  assert.equal((await sql.get('SELECT status FROM chapters WHERE id = ?', [added[0].id])).status, 'done');
  const rows = await sql.all("SELECT owner_id FROM api_usage WHERE model = 'fake-model'");
  assert.deepEqual(rows.map((r) => r.owner_id), ['alice']);
});
