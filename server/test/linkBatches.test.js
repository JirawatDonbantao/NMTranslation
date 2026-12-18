// 4.9 ค4: วางลิงก์ได้ 40 · หน้าเว็บแบ่งส่งทีละรอบ (server ยังรับครั้งละไม่เกิน 20) · หลุดกลางทาง = ที่ดึงแล้วไม่หาย
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../client/src/lib/linkBatches.js')).href);
const { MAX_LINKS: SERVER_MAX } = require('../src/services/linkImport');

test('แยกลิงก์: บรรทัด/ช่องว่าง · ตัดซ้ำ · เกิน 40 = บอก', async () => {
  const { parseLinks, MAX_PASTE } = await load();
  assert.equal(MAX_PASTE, 40);
  assert.deepEqual(parseLinks('https://a/1\n https://a/2  https://a/1\n\n'), { urls: ['https://a/1', 'https://a/2'], tooMany: false });
  const many = Array.from({ length: 41 }, (_, i) => `https://a/${i}`).join('\n');
  assert.equal(parseLinks(many).tooMany, true);
});

test('ดึงทีละรอบ ไม่เกินที่ server รับ · นับความคืบหน้า · รอบที่ล้ม = เก็บที่ได้แล้ว · ดึงใหม่ข้ามลิงก์ที่ได้แล้ว', async () => {
  const { fetchInBatches, BATCH } = await load();
  assert.ok(BATCH <= SERVER_MAX);
  const urls = Array.from({ length: 40 }, (_, i) => `https://a/${i}`);
  const sent = [];
  const progress = [];
  let fail = true;
  const fetchBatch = async (list) => {
    sent.push(list.length);
    if (fail && sent.length === 3) throw new Error('เน็ตหลุด');
    return list.map((url) => ({ url, text: `ตอน ${url}` }));
  };
  const first = await fetchInBatches(urls, { fetchBatch, onProgress: (n) => progress.push(n) });
  assert.ok(sent.every((n) => n <= SERVER_MAX));
  assert.equal(first.error, 'เน็ตหลุด');
  assert.equal(first.results.length, BATCH * 2, 'สองรอบแรกยังอยู่');
  assert.deepEqual(progress, [BATCH, BATCH * 2]);

  fail = false;
  sent.length = 0;
  const again = await fetchInBatches(urls, { fetchBatch, previous: first.results });
  assert.equal(again.error, '');
  assert.equal(sent.reduce((a, b) => a + b, 0), 40 - BATCH * 2, 'ไม่ดึงซ้ำลิงก์ที่ได้แล้ว');
  assert.deepEqual(again.results.map((r) => r.url), urls, 'เรียงตามที่วาง');
});
