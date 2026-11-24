// เฟส 3.9 C/D: ฟังก์ชันรายการตอน/คลังศัพท์ของหน้าเว็บ (ฟังก์ชันล้วน) + ประมาณคำขอของตอนที่เลือก
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const app = require('../index');

const load = (file) => import(pathToFileURL(path.join(__dirname, '../../client/src/lib', file)).href);
const ch = (id, number, extra = {}) => ({ id, number, title: `Chapter ${number}: T${id}`, titleTh: null, status: 'draft', hasTranslation: false, flagCount: 0, ...extra });

test('แบ่งช่วงละ 50 · ตอนนำแยกกลุ่ม · ตอนไม่มีเลขแทรกกลางอยู่ช่วงเดียวกับบทก่อนหน้า · กรองแล้วไม่ย้ายช่วง', async () => {
  const { groupChapters } = await load('chapterList.js');
  const list = [ch(1, null), ch(2, 0), ch(3, 1), ch(4, 50), ch(5, 51), ch(6, null), ch(7, 100), ch(8, 2000)];
  const groups = groupChapters(list);
  assert.deepEqual(groups.map((g) => [g.label, g.chapters.map((c) => c.id)]), [
    ['ตอนนำ', [1, 2]],
    ['บทที่ 1–50', [3, 4]],
    ['บทที่ 51–100', [5, 6, 7]],
    ['บทที่ 1951–2000', [8]],
  ]);
  assert.deepEqual(groupChapters(list, [list[5]]).map((g) => g.key), ['51']);
});

test('กรองและค้นหา', async () => {
  const { filterChapters, countFilters, canQueue } = await load('chapterList.js');
  const list = [
    ch(1, 1, { hasTranslation: true, status: 'done', titleTh: 'บทที่ 1: เงา' }),
    ch(2, 2, { hasTranslation: true, manual: true, manualCounts: { done: 1, total: 3 } }),
    ch(3, 13, { status: 'failed', error: 'x' }),
    ch(4, 130, { flagCount: 1, hasTranslation: true, status: 'done' }),
    ch(5, 14, { status: 'queued' }),
    ch(6, 113, { status: 'queued' }), // ลงท้าย 13 ไม่ใช่ขึ้นต้น
  ];
  assert.deepEqual(countFilters(list), { all: 6, todo: 3, done: 2, manual: 1, flag: 1, problem: 1 });
  assert.deepEqual(filterChapters(list, { query: '13' }).map((c) => c.id), [3, 4]);
  assert.deepEqual(filterChapters(list, { query: 'เงา', filter: 'done' }).map((c) => c.id), [1]);
  assert.deepEqual(list.filter(canQueue).map((c) => c.id), [3]);
});

test('คลังศัพท์: กรองประเภท+สถานะ+ค้นหา แบ่งหน้า และดึงหน้ากลับเมื่อเกิน', async () => {
  const { filterEntries, paginate, trialCount } = await load('glossaryList.js');
  const entries = Array.from({ length: 250 }, (_, i) => ({
    id: i, source: `Term ${i}`, target: `คำ ${i}`, note: '', avoid: '', kind: i % 2 ? 'character' : 'place', origin: i < 200 ? 'manual' : 'auto', status: 'trial',
  }));
  assert.equal(trialCount(entries), 50);
  assert.equal(filterEntries(entries, { kind: 'character', status: 'trial' }).length, 25);
  assert.equal(filterEntries(entries, { query: 'term 249' }).length, 1);
  const last = paginate(entries, 99);
  assert.deepEqual([last.page, last.pages, last.from, last.to], [3, 3, 201, 250]);
  assert.deepEqual([paginate([], 1).from, paginate([], 1).to], [0, 0]);
});

test('ประมาณคำขอของตอนที่เลือก (ไม่เข้าคิวจริง) · ตอนที่เข้าไม่ได้ถูกนับแยก · id ผิดรูปแบบ = 400', async (t) => {
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const call = async (url, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json() };
  };
  const { data: series } = await call('/series', { name: 'Estimate' });
  const items = [1, 2, 3, 4, 5].map((n) => ({ text: `Chapter ${n}: A\n\nLine ${n}.` }));
  const ids = (await call(`/series/${series.id}/chapters`, { items })).data.added.map((c) => c.id);
  await call(`/chapters/${ids[4]}/manual`, {});
  const { data } = await call(`/series/${series.id}/queue/estimate`, { chapterIds: [...ids, 99999] });
  assert.deepEqual(data, { eligible: ids.slice(0, 4), skipped: 2, requests: 2 });
  const after = await fetch(`http://127.0.0.1:${server.address().port}/api/series/${series.id}/queue`).then((r) => r.json());
  assert.equal(after.queued, 0);
  assert.equal((await call(`/series/${series.id}/queue/estimate`, { chapterIds: ['x'] })).status, 400);
});

test('คำแปลซ้ำ: ไม่นับต่างแค่ตัวพิมพ์/พหูพจน์/ชื่อที่ผูกเป็นคนเดียวกัน · บรรทัดวางที่จะทับของเดิม', async () => {
  const { duplicateTargets, pastedExisting } = await load('glossaryList.js');
  const e = (id, source, target, profile) => ({ id, source, target, profile });
  const list = [e(1, 'noble', 'สูงส่ง'), e(2, 'Supreme', 'สูงส่ง '), e(3, 'Saint', 'นักบุญ'), e(4, 'Saints', 'นักบุญ'), e(5, 'Monster', 'อสูร'), e(6, 'monster', 'อสูร'), e(7, 'Cassia', 'แคสซี่', { aliases: [{ name: 'Cassie' }] }), e(8, 'Cassie', 'แคสซี่')];
  const dups = duplicateTargets(list);
  assert.deepEqual([...dups].map(([id, others]) => [id, others.map((o) => o.id)]), [[1, [2]], [2, [1]]]);
  assert.deepEqual(pastedExisting('# noble = x\nnoble = ก | ศัพท์\nnew = ข\nnoble=ค\nSupreme', list).map((x) => x.id), [1]);
});

test('งานในห้องสมุด: แยกทีละงาน เรียงด่วนก่อน ลิงก์ไปจุดที่ต้องทำ · ไม่มีงาน = ว่าง', async () => {
  const { libraryTasks } = await load('libraryTasks.js');
  const s = (id, extra) => ({ id, name: `S${id}`, chapterCount: 5, doneCount: 5, failedCount: 0, trialCount: 0, ...extra });
  assert.deepEqual(libraryTasks([s(1)]), []);
  const tasks = libraryTasks([s(1, { chapterCount: 0, doneCount: 0 }), s(2, { doneCount: 1, failedCount: 1, queuedCount: 1, trialCount: 2, flagCount: 1 })]);
  assert.deepEqual(tasks.map((t) => [t.series.id, t.rank]), [[2, 1], [2, 3], [2, 4], [2, 5], [2, 6], [1, 7]]);
  assert.equal(tasks[4].title, 'ยังไม่แปล 2 ตอน');
  assert.equal(tasks[2].href, '#/s/2/glossary?status=trial');
});
