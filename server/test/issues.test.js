// ตำแหน่งของจุดที่ต้องตรวจ (server utils/issues.js) + การระบายสี (client lib/issues.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { findIssues } = require('../src/utils/issues');
const { findLeftovers } = require('../src/utils/postprocess');
const client = import(pathToFileURL(path.join(__dirname, '../../client/src/lib/issues.js')).href);

const text = ['บทที่ 1: ชื่อ', '', '  ดื่มกาแฟใส่ทั้้งนมจริงและน้ำตาล', '', 'ทว่าเขา ทว่าเธอ', '', 'ทว่าเปิด https://a.b/c แล้วพูดว่า Memory แต่หลับใหล (Dormant) คาราวาน', '', '“ฉันว่าคุณกับนายข้าง”'].join('\n');
const at = (issues, key) => issues.find((i) => i.key === key);

test('บอกย่อหน้า ช่วงตัวอักษร และคำเต็ม (บท 29 จริง “ทั้้ง”)', async () => {
  const issues = findIssues(text, { entries: [{ source: 'caravan', target: 'ขบวน', avoid: 'คาราวาน' }], pronounHits: [{ index: 4, name: '', word: 'คุณ / นาย', expected: 'ปน' }] });
  const paragraphs = text.split('\n').filter((l) => l.trim()).map((l) => l.trim());
  for (const issue of issues) for (const p of issue.places) assert.equal(paragraphs[p.index].slice(p.start, p.end), p.text, issue.key);
  const typo = at(issues, 'typo:วรรณยุกต์ซ้ำ');
  assert.equal(typo.places[0].index, 1);
  assert.ok(typo.places[0].text.includes('ทั้้ง'), typo.places[0].text);
  assert.doesNotMatch(typo.places[0].text, /^[ัิ-ฺ็-๎]/); // ไม่เริ่มด้วยวรรณยุกต์ (ตัวอักษรจะแยกกัน)
  assert.deepEqual(at(issues, 'style:ทว่า').places.map((p) => p.index), [2, 2, 3]);
  assert.equal(at(issues, 'avoid:caravan:คาราวาน').places[0].index, 3);
  assert.deepEqual(issues.filter((i) => i.kind === 'leftover').map((i) => i.places[0].text), ['https://a.b/c', 'Memory']);
  assert.deepEqual(issues.find((i) => i.kind === 'pronoun').places.map((p) => p.text), ['คุณ', 'นาย']);
  assert.equal(issues[0].kind, 'typo');
});

test('ไม่เกินเกณฑ์สำนวน = ไม่เตือน · ย่อหน้าที่ยังไม่แปลไม่นับ · ไม่มีคำแปล = ว่าง', async () => {
  assert.equal(findIssues('ทว่า ทว่า').length, 0);
  assert.equal(findIssues('English words\n\nไทย', { skip: [0] }).length, 0);
  assert.deepEqual(findIssues(null), []);
  assert.deepEqual(findLeftovers('ก Memory ข Memory').map((l) => [l.text, l.count, l.line]), [['Memory', 2, 1]]);
});

test('จุดเยอะมากจำกัดจำนวน แต่บอกยอดจริง', async () => {
  const [issue] = findIssues(Array(80).fill('คำ oops').join('\n'));
  assert.deepEqual([issue.places.length, issue.count], [50, 80]);
});

test('ระบายสี: ช่วงทับกันเหลืออันที่กำลังดู · ข้อความเปลี่ยนแล้วช่วงเกินไม่พัง · ก่อนหน้า/ถัดไปวนรอบ', async () => {
  const { marksFor, splitMarks, stepPlace, issuesAt } = await client;
  const issues = [
    { key: 'a', kind: 'typo', title: 'A', hint: '', places: [{ index: 0, start: 1, end: 4 }, { index: 2, start: 0, end: 1 }] },
    { key: 'b', kind: 'style', title: 'B', hint: 'h', places: [{ index: 0, start: 2, end: 5 }] },
  ];
  assert.deepEqual(marksFor(issues, 0).map((m) => [m.start, m.end]), [[1, 4]]);
  assert.deepEqual(marksFor(issues, 0, { key: 'b', at: 0 }).map((m) => [m.start, m.active]), [[2, true]]);
  const parts = splitMarks('กขคงจฉ', marksFor(issues, 0));
  assert.deepEqual(parts.map((x) => x.text), ['ก', 'ขคง', 'จฉ']);
  assert.deepEqual(splitMarks('กข', marksFor(issues, 0)).map((x) => x.text), ['กข']);
  assert.deepEqual([stepPlace(issues[0], 1, 1), stepPlace(issues[0], 0, -1)], [0, 1]);
  assert.deepEqual(issuesAt(issues, 2).map((i) => i.key), ['a']);
});

test('เตือนเครื่องหมายความคิดผิด: ต้นฉบับเป็นความคิดแต่คำแปลไม่ใช่ ‘…’ · ดอกจันที่ต้นฉบับไม่มี', () => {
  const source = "Chapter 1: A\n\n'What?'\n\n'Fine.'\n\nHe left.\n\n*Bold* move.";
  const text = 'บทที่ 1: เอ\n\n*อะไรนะ?*\n\n‘ก็ได้’\n\nเขา*จาก*ไป\n\n*กล้า*มาก';
  const issues = findIssues(text, { source }).filter((i) => i.key === 'typo:thought');
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].places.map((p) => p.index), [1, 3]);
  assert.deepEqual(findIssues(text, {}).filter((i) => i.key === 'typo:thought'), [], 'ไม่มีต้นฉบับ = ไม่เตือน');
});
