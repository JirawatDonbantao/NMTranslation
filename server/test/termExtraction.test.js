// Unit test ของ Glossary อัตโนมัติ: แยกคำแปล/ศัพท์ระหว่าง stream และตรวจศัพท์ก่อนบันทึก (offline)
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TERMS_MARKER,
  createTermsSplitter,
  splitTranslationAndTerms,
  parseTermsJson,
  validateNewTerms,
} = require('../src/services/termExtraction');

const runSplitter = (chunks) => {
  const splitter = createTermsSplitter();
  let shown = '';
  for (const chunk of chunks) shown += splitter.push(chunk);
  const end = splitter.finish();
  return { shown: shown + end.rest, ...end };
};

test('stream: ไม่ส่งเส้นแบ่งและรายการศัพท์ให้ผู้ใช้เห็น แม้เส้นแบ่งถูกตัดคร่อมก้อน', async () => {
  const full = `ย่อหน้าหนึ่ง\n\nย่อหน้าสอง\n${TERMS_MARKER}\n[{"source":"Teo","target":"เทโอ"}]`;
  // ลองตัดทุกตำแหน่งเป็นสองก้อน
  for (let cut = 1; cut < full.length; cut++) {
    const { shown, translation, termsRaw } = runSplitter([full.slice(0, cut), full.slice(cut)]);
    assert.equal(shown.includes('<<<'), false, `cut=${cut}`);
    assert.equal(translation, 'ย่อหน้าหนึ่ง\n\nย่อหน้าสอง');
    assert.match(termsRaw, /"Teo"/);
  }
});

test('stream: ไม่มีเส้นแบ่ง = ข้อความทั้งหมดคือคำแปล', async () => {
  const { shown, translation, termsRaw } = runSplitter(['คำแปล', 'ทั้งหมด <<< ไม่ใช่เส้นแบ่ง']);
  assert.equal(shown, 'คำแปลทั้งหมด <<< ไม่ใช่เส้นแบ่ง');
  assert.equal(translation, shown);
  assert.equal(termsRaw, null);
});

test('stream: ข้อความส่วนใหญ่ถูกส่งออกระหว่างทาง ไม่ได้รอจนจบ', async () => {
  const splitter = createTermsSplitter();
  const first = splitter.push('ก'.repeat(100));
  assert.ok(first.length >= 100 - TERMS_MARKER.length);
});

test('อ่าน JSON ศัพท์ได้แม้มี code fence หรือข้อความเกิน และคืน [] เมื่อพัง', async () => {
  assert.equal(parseTermsJson('\n```json\n[{"source":"A","target":"เอ"}]\n```').length, 1);
  assert.deepEqual(parseTermsJson('[{"source":"A"'), []);
  assert.deepEqual(parseTermsJson('ไม่มีอะไร'), []);
  assert.deepEqual(parseTermsJson(null), []);
  assert.equal(splitTranslationAndTerms(`x\n${TERMS_MARKER}\n[]`).translation, 'x');
});

test('ตรวจศัพท์: ต้องอยู่ทั้งในต้นฉบับและคำแปล, ตัดคำธรรมดา, ไม่ซ้ำของเดิม', async () => {
  const sourceText = 'Teo met Rin at the Lantern Ward. The monster roared. Hollow Sight awoke.';
  const translation = 'เทโอพบรินที่เขตโคมไฟ สัตว์ประหลาดคำราม เนตรกลวงตื่นขึ้น';
  const result = validateNewTerms(
    [
      { source: 'Teo', target: 'เทโอ', kind: 'character', note: 'ผู้ชาย' },
      { source: 'Rin', target: 'ริน', kind: 'character' }, // มีอยู่แล้ว → ตัด
      { source: 'Lantern Ward', target: 'เขตโคมไฟ', kind: 'place' },
      { source: 'monster', target: 'สัตว์ประหลาด' }, // คำธรรมดา (ตัวเล็กหมด) → ตัด
      { source: 'Ghost King', target: 'ราชาผี' }, // ไม่มีในต้นฉบับ → ตัด
      { source: 'Hollow Sight', target: 'ดวงตาว่างเปล่า' }, // คำแปลไม่ตรงกับที่ใช้จริง → ตัด
      { source: 'teo', target: 'เทโอ' }, // ซ้ำในรายการเดียวกัน → ตัด
      { source: 'Lantern Ward', target: 'เขตโคมไฟ', kind: 'weird' }, // ซ้ำ → ตัด
    ],
    { sourceText, translation, existingSources: ['rin'] }
  );
  assert.deepEqual(result, [
    { source: 'Teo', target: 'เทโอ', kind: 'character', note: 'ผู้ชาย' },
    { source: 'Lantern Ward', target: 'เขตโคมไฟ', kind: 'place', note: '' },
  ]);
});

test('ตัด "The " ข้างหน้าศัพท์ทิ้ง', async () => {
  const result = validateNewTerms([{ source: 'The Lantern Ward', target: 'วอร์ดตะเกียง', kind: 'place' }], {
    sourceText: 'They reached the Lantern Ward.',
    translation: 'พวกเขามาถึงวอร์ดตะเกียง',
  });
  assert.deepEqual(result.map((t) => t.source), ['Lantern Ward']);
});

test('ชั้น 1: ไม่จดศัพท์ที่มีแค่ในชื่อตอน / คำธรรมดาที่โผล่แบบตัวเล็กด้วย / คำที่ผู้ใช้เคยลบ', async () => {
  const sourceText = 'Chapter 2: The Gatekeeper\n\nThe Trial began. Every trial is cruel. Rain fell on Rin. The Lantern Ward glowed.';
  const translation = 'บททดสอบเริ่มขึ้น ทุกการทดสอบล้วนโหดร้าย ฝนตกใส่ริน เขตโคมไฟเรืองแสง ผู้เฝ้าประตู';
  const result = validateNewTerms(
    [
      { source: 'The Gatekeeper', target: 'ผู้เฝ้าประตู' }, // มีแค่ในชื่อตอน
      { source: 'Trial', target: 'บททดสอบ' }, // มี "trial" ตัวเล็กในเนื้อเรื่อง = คำธรรมดา
      { source: 'Rin', target: 'ริน', kind: 'character' },
      { source: 'Lantern Ward', target: 'เขตโคมไฟ', kind: 'place' }, // ผู้ใช้เคยลบ
    ],
    { sourceText, translation, rejectedSources: ['lantern ward'] }
  );
  assert.deepEqual(result.map((t) => t.source), ['Rin']);
});

// ---------- เฟส 3: สรุปตอน + โน้ตสไตล์ในส่วนท้าย ----------
const { parseTail } = require('../src/services/termExtraction');

test('แยกส่วนท้าย: ศัพท์ + สรุป + โน้ตสไตล์ ไม่โผล่บนจอ แม้เส้นแบ่งถูกตัดกลาง chunk', async () => {
  const raw = 'คำแปลบรรทัดเดียว\n<<<NMT_TERMS>>>\n[]\n<<<NMT_SUMMARY>>>\nซันนี่ตื่น\n<<<NMT_STYLE>>>\nใช้ "ฉัน"';
  const chunks = [];
  for (let i = 0; i < raw.length; i += 5) chunks.push(raw.slice(i, i + 5));
  const splitter = createTermsSplitter();
  let shown = '';
  for (const chunk of chunks) shown += splitter.push(chunk);
  const result = splitter.finish();
  shown += result.rest;
  assert.equal(shown.trim(), 'คำแปลบรรทัดเดียว');
  assert.equal(result.translation, 'คำแปลบรรทัดเดียว');
  assert.equal(result.summary, 'ซันนี่ตื่น');
  assert.equal(result.style, 'ใช้ "ฉัน"');
  assert.equal(result.termsRaw.trim(), '[]');
});

test('โมเดลข้ามส่วนศัพท์ไปส่งสรุปเลย → ยังตัดคำแปลถูกที่', async () => {
  const splitter = createTermsSplitter();
  splitter.push('สวัสดี\n<<<NMT_SUMMARY>>>\nสรุปสั้น');
  const result = splitter.finish();
  assert.equal(result.translation, 'สวัสดี');
  assert.equal(result.summary, 'สรุปสั้น');
  assert.equal(result.style, '');
});

test('แปลรวด: สรุปแยกตามเลขส่วน', async () => {
  const { summaries, termsRaw } = parseTail('<<<NMT_TERMS>>> []\n<<<NMT_SUMMARY 1>>>\nหนึ่ง\n<<<NMT_SUMMARY 2>>>\nสอง');
  assert.equal(termsRaw.trim(), '[]');
  assert.equal(summaries.get(1), 'หนึ่ง');
  assert.equal(summaries.get(2), 'สอง');
});
