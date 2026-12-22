// ตัวจับคู่ย่อหน้า (2 ธ.ค. 2026): AI ตกหล่น/รวม/แตก/เติม → ชี้ตำแหน่ง · ต้นฉบับแสดงได้เสมอ · ซ่อมเฉพาะจุด · แปลรวดไม่รับตอนที่ไม่ตรง
// อาการที่ผู้ใช้เจอจริง: "Who are you?" ไม่มีคำแปล บรรทัดล่างเลื่อนขึ้นมาแทน · ขึ้นคำเตือนแล้วต้นฉบับหายทั้งหน้า
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const sql = require('./sql');
const { alignChapter, alignForView } = require('../src/utils/paragraphAlign');

const SOURCE = [
  'Chapter 7: The Stranger',
  'Sunny walked through the ruined streets of the dark city, keeping to the shadows and listening for any sound.',
  'Suddenly, a tall figure stepped out from behind a broken wall and blocked his path.',
  '"Who are you?"',
  'The stranger did not answer. Instead, he raised a rusty sword and pointed it at Sunny\'s chest.',
  '"I asked you a question. Who are you, and why are you following me?"',
  'Sunny sighed. It was going to be one of those days, he thought, as he slowly reached for his own weapon.',
  '[You have encountered a Dormant Beast.]',
  'The fight began without another word.',
];
const THAI = [
  'บทที่ 7: คนแปลกหน้า',
  'ซันนี่เดินผ่านถนนที่พังทลายของเมืองมืด หลบอยู่ในเงาและคอยฟังเสียงรอบตัว',
  'ทันใดนั้น ร่างสูงก็ก้าวออกมาจากหลังกำแพงที่พังแล้วขวางทางเขาไว้',
  '“นายเป็นใคร?”',
  'คนแปลกหน้าไม่ตอบ เขากลับยกดาบขึ้นสนิมขึ้นมาแล้วชี้ไปที่อกของซันนี่',
  '“ฉันถามนายอยู่นะ นายเป็นใคร แล้วตามฉันมาทำไม?”',
  'ซันนี่ถอนหายใจ วันนี้คงเป็นวันแบบนั้นอีกแล้วสินะ เขาคิดขณะค่อยๆ เอื้อมมือไปหยิบอาวุธของตัวเอง',
  '[คุณได้พบกับสัตว์ร้ายหลับใหล]',
  'การต่อสู้เริ่มขึ้นโดยไม่มีใครพูดอะไรอีก',
];
const join = (list) => list.join('\n\n');
const without = (list, ...idx) => list.filter((_, i) => !idx.includes(i));

test('คำแปลครบและตรง = ไม่มีปัญหา จับคู่ 1:1', () => {
  const result = alignChapter(join(SOURCE), join(THAI));
  assert.deepEqual([result.aligned, result.problems], [true, []]);
});

test('"Who are you?" หาย (แบบที่ผู้ใช้เจอ) → ชี้ว่า AI ตกหล่นต้นฉบับย่อหน้าที่ 3 · บรรทัดหลังจากนั้นยังคู่กับต้นฉบับที่ถูก', () => {
  const view = alignForView(join(SOURCE), join(without(THAI, 3)));
  assert.equal(view.aligned, false);
  assert.deepEqual(view.problems.map((p) => [p.kind, p.sourceIndexes]), [['missing', [3]]]);
  assert.deepEqual(view.gaps, [{ before: 3, sourceIndexes: [3], source: '"Who are you?"' }]);
  assert.equal(view.pairs[3].source, SOURCE[4], 'บรรทัดถัดไปคู่กับต้นฉบับของมันเอง ไม่เลื่อน');
  assert.match(view.summary, /AI ตกหล่น ต้นฉบับย่อหน้าที่ 3/); // เลขเริ่มที่ 0 แบบโต๊ะนักแปล (ชื่อบท = 0)
});

test('บทสั้นที่บรรทัดหน้าตาเหมือนกันหมด: ไม่ชี้ผิดแบบมั่นใจ · บอกเป็นช่วงพร้อมย่อหน้าที่อาจหายให้ผู้ใช้เลือก', () => {
  // เคสจาก test เบราว์เซอร์ (2 ธ.ค.): เคยชี้ว่าชื่อบทหาย ทั้งที่ "Two." หาย
  const source = 'Chapter 1: Title 14\n\nOne 14.\n\nTwo.\n\nThree.\n\nFour.';
  const thai = 'บทที่ 1: ทดสอบ\n\nคำแปลย่อหน้า 1\n\nคำแปลย่อหน้า 3\n\nคำแปลย่อหน้า 4';
  const view = alignForView(source, thai);
  assert.equal(view.gaps.length, 1);
  const gap = view.gaps[0];
  assert.equal(gap.unsure, true);
  assert.ok(gap.candidates.some((c) => c.source === 'Two.' && c.before === 2), 'ย่อหน้าที่หายจริงอยู่ในตัวเลือก พร้อมตำแหน่งใส่ที่ถูก');
  assert.match(view.summary, /ไม่แน่ใจว่าย่อหน้าไหน/);
  // บทจริงที่ชัดเจน ("Who are you?") ยังชี้จุดเดียวแบบมั่นใจ
  const clear = alignForView(join(SOURCE), join(without(THAI, 3)));
  assert.equal(clear.gaps[0].unsure, undefined);
});

test('รวม / แตก / เติม / จำนวนเท่าเดิมแต่คู่เลื่อน → ชี้ถูกที่', () => {
  const merged = [...THAI.slice(0, 1), `${THAI[1]} ${THAI[2]}`, ...THAI.slice(3)];
  assert.deepEqual(alignChapter(join(SOURCE), join(merged)).problems.map((p) => [p.kind, p.sourceIndexes]), [['merged', [1, 2]]]);
  const cut = THAI[6].indexOf(' เขาคิด');
  const split = [...THAI.slice(0, 6), THAI[6].slice(0, cut), THAI[6].slice(cut + 1), ...THAI.slice(7)];
  assert.deepEqual(alignChapter(join(SOURCE), join(split)).problems.map((p) => [p.kind, p.sourceIndexes, p.translationIndexes]), [['split', [6], [6, 7]]]);
  const extra = [...THAI, '(จบ)'];
  assert.deepEqual(alignChapter(join(SOURCE), join(extra)).problems.map((p) => [p.kind, p.translationIndexes]), [['extra', [9]]]);
  // ตกหล่นข้อ 3 แล้วแตกข้อ 6 → จำนวนเท่าเดิม 9 = 9 (นับอย่างเดียวมองไม่เห็น)
  const shifted = [...THAI.slice(0, 3), ...THAI.slice(4, 6), THAI[6].slice(0, cut), THAI[6].slice(cut + 1), ...THAI.slice(7)];
  const result = alignChapter(join(SOURCE), join(shifted));
  assert.equal(result.translationCount, result.sourceCount);
  assert.equal(result.aligned, false);
  assert.ok(result.problems.some((p) => p.kind === 'missing' && p.sourceIndexes.includes(3)));
});

let server;
let base;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
};

test('หน้าเว็บได้ต้นฉบับเสมอ + คำเตือนบอกตำแหน่ง · ซ่อมเฉพาะจุด (แทรกที่หาย / ลบที่เติม) แล้วคำเตือนหาย · ฉบับ AI เดิมไม่ถูกแตะ', async () => {
  const series = (await call('POST', '/series', { name: 'จับคู่ย่อหน้า' })).data;
  const { added } = (await call('POST', `/series/${series.id}/chapters`, { items: [{ text: join(SOURCE) }] })).data;
  const id = added[0].id;
  // จำลองคำแปลของ AI ที่ตกหล่น "Who are you?" และเติม "(ต่อ)" ท้ายบท แล้วบันทึกผ่านทางเดียวกับตอนแปลจริง
  const repo = require('../src/db/chapterRepo');
  await repo.saveTranslation(id, join([...without(THAI, 3), 'ข้อความแปลกที่ AI เติมเอง ไม่มีในต้นฉบับเลยแม้แต่น้อย']), 'fake-model');
  let chapter = (await call('GET', `/chapters/${id}`)).data;
  assert.match(chapter.error, /^ย่อหน้า/);
  assert.match(chapter.error, /AI ตกหล่น ต้นฉบับย่อหน้าที่ 3/);
  assert.match(chapter.error, /AI เติมเอง คำแปลบรรทัดที่ 8/);
  assert.equal(chapter.paragraphs.pairs[3].source, SOURCE[4]);
  await call('POST', `/chapters/${id}/flags`, { paragraphIndex: 5, reason: 'name' });

  // แทรกคำแปลของ "Who are you?" ตรงช่องที่หาย
  const gap = chapter.paragraphs.gaps[0];
  chapter = (await call('POST', `/chapters/${id}/paragraphs/insert`, { before: gap.before, text: '“นายเป็นใคร?”' })).data;
  assert.equal(chapter.paragraphs.pairs[3].translation, '“นายเป็นใคร?”');
  const flag = await sql.get('SELECT paragraph_index AS i FROM chapter_flags WHERE chapter_id = ?', [id]);
  assert.equal(flag.i, 6, 'เรื่องที่แจ้งไว้เลื่อนตามบรรทัดที่แทรก');
  // ลบบรรทัดที่ AI เติมเอง
  const extra = chapter.paragraphs.pairs.findIndex((p) => p.kind === 'extra');
  chapter = (await call('DELETE', `/chapters/${id}/paragraphs/${extra}`)).data;
  assert.deepEqual([chapter.paragraphs.aligned, chapter.error], [true, null]);
  assert.equal(chapter.editedTranslation, join(THAI));
  assert.match(chapter.aiTranslation, /AI เติมเอง/, 'ฉบับ AI เดิมยังอยู่');
  // ป้าย "แก้แล้ว" มีแค่บรรทัดที่เติม ไม่ใช่ทุกบรรทัดที่เลื่อนตามมา · ปุ่มย้อนดึงบรรทัดคู่ที่ถูก
  assert.deepEqual(chapter.editedParagraphs, [3]);
  assert.equal((await call('PUT', `/chapters/${id}/paragraphs/3`, { revert: true })).status, 409, 'บรรทัดที่เติมเองไม่มีคู่ในฉบับ AI');
  chapter = (await call('PUT', `/chapters/${id}/paragraphs/6`, { text: 'แก้บรรทัดหกเล่นๆ' })).data;
  assert.deepEqual(chapter.editedParagraphs, [3, 6]);
  chapter = (await call('PUT', `/chapters/${id}/paragraphs/6`, { revert: true })).data;
  assert.equal(chapter.paragraphs.pairs[6].translation, THAI[6], 'ย้อนได้บรรทัดคู่ที่ถูก ไม่ใช่บรรทัดที่เลื่อน');
  assert.deepEqual(chapter.editedParagraphs, [3]);

  // ตรวจข้อมูลที่ส่งมา
  assert.equal((await call('POST', `/chapters/${id}/paragraphs/insert`, { before: 99, text: 'x' })).status, 400);
  assert.equal((await call('POST', `/chapters/${id}/paragraphs/insert`, { before: 0, text: 'สอง\nบรรทัด' })).status, 400);
  assert.equal((await call('DELETE', `/chapters/${id}/paragraphs/99`)).status, 400);
});

test('แปลรวด: ตอนที่ย่อหน้าเกินแบบอื่น (ไม่ใช่ "(จบ)") ไม่ถูกรับ → ส่งไปแปลเดี่ยวใหม่ (เดิมรับไว้พร้อมคำเตือน)', async () => {
  const gemini = require('../src/services/geminiTranslate');
  const { translateBatch } = require('../src/services/batchTranslate');
  const series = (await call('POST', '/series', { name: 'รวดย่อหน้าเกิน' })).data;
  const glossaryRepo = require('../src/db/glossaryRepo');
  const full = await glossaryRepo.getSeries(series.id);
  const chapters = [
    { id: null, sourceText: join(SOURCE) },
    { id: null, sourceText: join(SOURCE.map((s) => s.replace('Sunny', 'Nephis'))) },
  ];
  const original = gemini.translateText;
  gemini.translateText = async () =>
    `<<<NMT_PART 1>>>\n${join(THAI)}\n<<<NMT_PART 2>>>\n${join([...THAI.slice(0, 5), 'ย่อหน้าที่ AI แตกออกมาเอง', ...THAI.slice(5)].map((t) => t.replace('ซันนี่', 'เนฟิส')))}\n<<<NMT_TERMS>>>\n[]`;
  try {
    const { results } = await translateBatch(chapters, full, null);
    assert.deepEqual(results.map((r) => [r.ok, r.reason ?? null]), [[true, null], [false, 'paragraphs']]);
  } finally {
    gemini.translateText = original;
  }
});
