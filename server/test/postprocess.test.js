// Unit test แบบ offline (ไม่เรียก Gemini) รันด้วย: npm run test:unit
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeQuotes, findLeftovers, postprocessTranslation } = require('../src/utils/postprocess');

test('แปลง " เป็นคู่ “ ”', async () => {
  assert.equal(normalizeQuotes('"หยุดก่อน" เขาพูด "มีธุระอะไร"'), '“หยุดก่อน” เขาพูด “มีธุระอะไร”');
});

test('นับคู่ใหม่ทุกบรรทัด (บทพูดหลายย่อหน้าที่ย่อหน้าแรกไม่ปิด)', async () => {
  const input = '"ย่อหน้าแรกยังไม่จบ\n"ย่อหน้าสองจบแล้ว"';
  assert.equal(normalizeQuotes(input), '“ย่อหน้าแรกยังไม่จบ\n“ย่อหน้าสองจบแล้ว”');
});

test('ไม่แตะเครื่องหมายโค้งที่มีอยู่แล้ว และข้อความที่ไม่มีเครื่องหมาย', async () => {
  assert.equal(normalizeQuotes('“ถูกแล้ว”'), '“ถูกแล้ว”');
  assert.equal(normalizeQuotes('ไม่มีบทพูด\n\nย่อหน้าสอง'), 'ไม่มีบทพูด\n\nย่อหน้าสอง');
});

test('เจอคำอังกฤษที่หลุด พร้อมเลขบรรทัดและจำนวนครั้ง', async () => {
  const result = findLeftovers('บรรทัดแรก\nเขาใช้ Hollow Sight แล้ว\n(End) และ Sight อีกครั้ง');
  assert.deepEqual(result, [
    { type: 'อังกฤษ', text: 'Hollow', line: 2, count: 1 },
    { type: 'อังกฤษ', text: 'Sight', line: 2, count: 2 },
    { type: 'อังกฤษ', text: 'End', line: 3, count: 1 },
  ]);
});

test('เจออักษรญี่ปุ่นและเกาหลีที่หลุด', async () => {
  const result = findLeftovers('แสงสว่างス\n안녕 นะ');
  assert.deepEqual(result.map((r) => [r.type, r.text]), [
    ['ญี่ปุ่น/จีน', 'ス'],
    ['เกาหลี', '안녕'],
  ]);
});

test('ไม่เตือนตัวเลข ตัวอักษรเดี่ยว หรือข้อความไทยล้วน', async () => {
  assert.deepEqual(findLeftovers('เวลาที่เหลือ: 71:59:58 ระดับ A'), []);
});

test('postprocessTranslation ทำทั้งสองอย่าง', async () => {
  const { text, leftovers } = postprocessTranslation('"สวัสดี" (End)');
  assert.equal(text, '“สวัสดี” (End)');
  assert.equal(leftovers.length, 1);
});

test('แปลง \' เป็น ‘ ’ เฉพาะบรรทัดที่มีจำนวนคู่', () => {
  const { normalizeSingleQuotes } = require('../src/utils/postprocess');
  assert.equal(normalizeSingleQuotes("'อะไรนะ?'"), '‘อะไรนะ?’');
  assert.equal(normalizeSingleQuotes("he don't"), "he don't");
});

test('ลบ : ท้ายบรรทัดบรรยายที่ตามด้วยบทพูด แต่ไม่แตะข้อความระบบ', async () => {
  const { removeColonBeforeDialogue } = require('../src/utils/postprocess');
  assert.equal(removeColonBeforeDialogue('เขาพูดต่อ:\n\n“ฟังนะ”'), 'เขาพูดต่อ\n\n“ฟังนะ”');
  assert.equal(removeColonBeforeDialogue('รายการ:\n- หนึ่ง'), 'รายการ:\n- หนึ่ง');
  assert.equal(removeColonBeforeDialogue('[เป้าหมาย:\n“x”'), '[เป้าหมาย:\n“x”');
});

// ---------- เติม ? คืน ----------
const { restoreQuestionMarks } = require('../src/utils/postprocess');

test('เติม ? ให้บทพูดที่ต้นฉบับเป็นคำถาม (จับคู่ตามลำดับในย่อหน้า)', async () => {
  const source = '"Are you lost, boy?"\n\n"Hey! I\'m talking to you!" he said. "Who are you?"';
  const translation = '“หลงทางเหรอไอ้หนู”\n\n“เฮ้ย! ฉันพูดกับแกอยู่นะ!” เขาว่า “แกเป็นใคร”';
  const result = restoreQuestionMarks(source, translation);
  assert.equal(result.text, '“หลงทางเหรอไอ้หนู?”\n\n“เฮ้ย! ฉันพูดกับแกอยู่นะ!” เขาว่า “แกเป็นใคร?”');
  assert.equal(result.restored, 2);
});

test('ไม่เติมซ้ำ และไม่เติมหลัง ! ... —', async () => {
  const source = '"Really?"\n"What?!"\n"Wait...?"\n"You—?"';
  const translation = '“จริงเหรอ?”\n“อะไรนะ!”\n“เดี๋ยว...”\n“แก—”';
  assert.equal(restoreQuestionMarks(source, translation).restored, 0);
});

test('เติมในความคิด *...* และย่อหน้าบรรยายที่เป็นคำถาม แต่ไม่แตะข้อความระบบ', async () => {
  const source = '*Why me?* she thought.\nWas it real?\n[Continue?]';
  const translation = '*ทำไมต้องเป็นฉัน* เธอคิด\nมันเป็นเรื่องจริงหรือเปล่า\n[ดำเนินการต่อ]';
  assert.equal(
    restoreQuestionMarks(source, translation).text,
    '*ทำไมต้องเป็นฉัน?* เธอคิด\nมันเป็นเรื่องจริงหรือเปล่า?\n[ดำเนินการต่อ]'
  );
});

test('จำนวนย่อหน้าหรือจำนวนบทพูดไม่เท่ากัน → ไม่แตะเลย', async () => {
  assert.equal(restoreQuestionMarks('"A?"\n"B?"', '“เอ”').restored, 0);
  assert.equal(restoreQuestionMarks('"A?" "B?"', '“เอ บี”').restored, 0);
  assert.equal(restoreQuestionMarks('', '“เอ”').restored, 0);
});

test('postprocessTranslation ใช้ต้นฉบับเติม ? ได้ (ทำหลังแปลง " เป็น “ ”)', async () => {
  const { text, questionMarksRestored } = postprocessTranslation('"ใครน่ะ"', '"Who is it?"');
  assert.equal(text, '“ใครน่ะ?”');
  assert.equal(questionMarksRestored, 1);
});

test('อังกฤษในวงเล็บที่กำกับคำไทย ไม่นับเป็นคำหลุด แต่คำหลุดจริงยังถูกจับ', async () => {
  assert.deepEqual(findLeftovers('● หลับใหล (Dormant)\n● ทรราช (Tyrant)'), []);
  assert.deepEqual(findLeftovers('เขาใช้ Hollow Sight (ดวงตา)').map((l) => l.text), ['Hollow', 'Sight']);
});

test('จับคำหลุดอักษรอื่น (รัสเซีย กรีก อาหรับ)', async () => {
  assert.deepEqual(
    findLeftovers('ไม่มีแม้แต่ оружие ที่จะใช้').map((l) => [l.type, l.text]),
    [['อักษรอื่น', 'оружие']]
  );
});

test('ลบบรรทัด (จบ) ที่โมเดลเติมเอง แต่เก็บไว้ถ้าต้นฉบับจบด้วย end', async () => {
  assert.equal(postprocessTranslation('หนึ่ง\n\nสอง\n\n(จบ)\n', 'One.\n\nTwo.').text, 'หนึ่ง\n\nสอง');
  assert.equal(postprocessTranslation('หนึ่ง\n\n(จบ)', 'One.\n\n(The End)').text, 'หนึ่ง\n\n(จบ)');
  // บท 155 (2 ธ.ค.): ประโยคสุดท้ายมีคำว่า end แต่ไม่ใช่บรรทัดจบ → "(จบ)" ที่โมเดลเติมต้องถูกลบ
  assert.equal(postprocessTranslation('หนึ่ง\n\nจุดจบได้เริ่มต้นขึ้นแล้ว\n\n(จบ)', 'One.\n\nThe end had begun.').text, 'หนึ่ง\n\nจุดจบได้เริ่มต้นขึ้นแล้ว');
  assert.equal(postprocessTranslation('หนึ่ง\n\nTHE END', 'One.\n\nTHE END').text, 'หนึ่ง\n\nTHE END');
});

test('บรรทัดที่โมเดลเติมเอง (เส้นคั่น/ยังมีต่อ/หัวคำแปล) ลบเฉพาะส่วนที่เกินต้นฉบับ · ของที่ต้นฉบับมีเก็บไว้', () => {
  const pp = (t, s) => postprocessTranslation(t, s).text;
  // บท 17 (17 พ.ย.): "---" ท้ายบท
  assert.equal(pp('หนึ่ง\n\nสอง\n\n---', 'One.\n\nTwo.'), 'หนึ่ง\n\nสอง');
  // ต้นฉบับมีเส้นคั่นฉาก = เก็บ (ต่างรูปแบบได้) · เกินมาอีกเส้น = ลบเส้นท้าย
  assert.equal(pp('หนึ่ง\n\n---\n\nสอง', 'One.\n\n***\n\nTwo.'), 'หนึ่ง\n\n---\n\nสอง');
  assert.equal(pp('หนึ่ง\n\n* * *\n\nสอง\n\n* * *', 'One.\n\n***\n\nTwo.'), 'หนึ่ง\n\n* * *\n\nสอง');
  // หัวที่โมเดลเกริ่น + ท้ายที่โมเดลเติมหลายบรรทัด
  assert.equal(pp('คำแปล:\n\nหนึ่ง\n\nสอง\n\n(ต่อตอนหน้า)\n\n(จบบทที่ 3)', 'One.\n\nTwo.'), 'หนึ่ง\n\nสอง');
  assert.equal(pp('หนึ่ง\n\nสอง\n\nโปรดติดตามตอนต่อไป...', 'One.\n\nTwo.'), 'หนึ่ง\n\nสอง');
  // ต้นฉบับมี (To be continued) เอง = จำนวนเท่ากัน ไม่ลบ
  assert.equal(pp('หนึ่ง\n\n(ยังมีต่อ)', 'One.\n\n(To be continued)'), 'หนึ่ง\n\n(ยังมีต่อ)');
  // ย่อหน้าเกินแต่ไม่ใช่บรรทัดแบบนี้ (โมเดลแตกย่อหน้า) = ไม่เดา ไม่ลบเนื้อหา
  assert.equal(pp('หนึ่ง\n\nสอง\n\nสาม', 'One.\n\nTwo.'), 'หนึ่ง\n\nสอง\n\nสาม');
  // คำว่า จบ / ต่อ ในประโยคปกติ ไม่ใช่บรรทัดเติม
  assert.equal(pp('เรื่องจบแล้ว\n\nต่อไปนี้คือเรื่องใหม่\n\nจบ!', 'It ended.\n\nNext is new.'), 'เรื่องจบแล้ว\n\nต่อไปนี้คือเรื่องใหม่');
  assert.equal(pp('“จบ”\n\nสอง\n\nสาม', 'One.\n\nTwo.'), '“จบ”\n\nสอง\n\nสาม');
  assert.equal(postprocessTranslation('จบแล้วจริงๆ', 'Done.').text, 'จบแล้วจริงๆ');
});

test('ลบจุดท้ายบรรทัดภาษาไทย แต่ไม่แตะ ... ตัวเลข หรือภาษาอังกฤษ', async () => {
  const { removeThaiTrailingPeriods } = require('../src/utils/postprocess');
  assert.equal(removeThaiTrailingPeriods('ระดับ: ผู้ท้าชิง.\nก้าว. ก้าว. อีกก้าว.'), 'ระดับ: ผู้ท้าชิง\nก้าว. ก้าว. อีกก้าว');
  assert.equal(removeThaiTrailingPeriods('แต่ว่า...\nรุ่น 2.\nOK.'), 'แต่ว่า...\nรุ่น 2.\nOK.');
});

test('จุดไข่ปลา ... เปลี่ยนเป็น … ทุกที่ (รวมก่อน ? และในบทพูด)', async () => {
  const { normalizeEllipsis } = require('../src/utils/postprocess');
  assert.equal(normalizeEllipsis('แต่ว่า...\n“ไม่นะ....”\nจริงเหรอ...?'), 'แต่ว่า…\n“ไม่นะ…”\nจริงเหรอ…?');
  assert.equal(normalizeEllipsis('รุ่น 2. ก้าว.'), 'รุ่น 2. ก้าว.');
  assert.equal(postprocessTranslation('“แต่ว่า...”', '"But..."').text, '“แต่ว่า…”');
  // เดิมก็ไม่เติม ? หลังจุดไข่ปลา (กัน "...?" แปลกๆ) → ยังเหมือนเดิม
  assert.equal(postprocessTranslation('จริงเหรอ...', 'Really...?').text, 'จริงเหรอ…');
});

// ---------- เฟส 3: ":" กลางประโยค ----------
const { removeMidSentenceColons } = require('../src/utils/postprocess');

test('ตัด ":" กลางประโยคบรรยายไทย เมื่อต้นฉบับย่อหน้านั้นไม่มี ":"', async () => {
  const source = 'He took a step forward without hesitating.\n\nAttribute: "Fated".';
  const text = 'เขาก้าวไปข้างหน้าหนึ่งก้าว: โดยไม่ลังเล\n\nคุณลักษณะ: “ลิขิต”';
  assert.equal(removeMidSentenceColons(text, source), 'เขาก้าวไปข้างหน้าหนึ่งก้าว โดยไม่ลังเล\n\nคุณลักษณะ: “ลิขิต”');
});

test('ไม่แตะ : ที่ต้นฉบับมี / ข้อความระบบ [ ] / เวลา / ไม่มีต้นฉบับ', async () => {
  assert.equal(removeMidSentenceColons('ระดับ: ผู้หลับใหล', 'Rank: Dormant'), 'ระดับ: ผู้หลับใหล');
  assert.equal(removeMidSentenceColons('[ระดับ: ผู้หลับใหล]', 'You have received a rank.'), '[ระดับ: ผู้หลับใหล]');
  assert.equal(removeMidSentenceColons('เวลา 12:30 น.', 'At 12.30.'), 'เวลา 12:30 น.');
  assert.equal(removeMidSentenceColons('ก้าว: โดย', ''), 'ก้าว: โดย');
});

test('จับคู่ย่อหน้าไม่ได้: ตัดเฉพาะเมื่อทั้งต้นฉบับไม่มี ":"', async () => {
  assert.equal(removeMidSentenceColons('หนึ่ง: สอง\n\nสาม', 'One two three.'), 'หนึ่ง สอง\n\nสาม');
  assert.equal(removeMidSentenceColons('หนึ่ง: สอง\n\nสาม', 'Rank: one.\n\nTwo.\n\nThree.'), 'หนึ่ง: สอง\n\nสาม');
});

test('postprocess รวมขั้นตอนตัด ":" กลางประโยคไว้แล้ว', async () => {
  assert.equal(postprocessTranslation('เขาเดินไป: อย่างช้าๆ', 'He walked slowly.').text, 'เขาเดินไป อย่างช้าๆ');
});

test('ลิงก์ markdown → เหลือข้อความ, รูปลบทิ้ง, ไม่แตะ [ข้อความระบบ]', async () => {
  const { stripMarkdownLinks } = require('../src/utils/postprocess');
  assert.equal(
    stripMarkdownLinks('อ่าน [Chapter 5](https://x.com/a) ต่อ![img](https://x/y.png)\n[ระดับ: ผู้หลับใหล]'),
    'อ่าน Chapter 5 ต่อ\n[ระดับ: ผู้หลับใหล]'
  );
  assert.equal(postprocessTranslation('ดู [ที่นี่](https://a.b/c) นะ').text, 'ดู ที่นี่ นะ');
});

test('เตือนลิงก์เว็บที่หลุดในคำแปล โดยไม่นับ https เป็นคำอังกฤษซ้ำ', async () => {
  const found = findLeftovers('ไปที่ https://foo.com/bar นะ');
  assert.deepEqual(found.map((f) => [f.type, f.text]), [['ลิงก์', 'https://foo.com/bar']]);
});

// 2 ธ.ค. 2026 บท 151: ความคิด 'What is going on?' ออกมาเป็น *…* · ทั้งเรื่องเจอ 60 ย่อหน้า (ดอกจัน / “บทพูด” / ' ตรง)
test('ความคิดในใจ: ต้นฉบับ \'…\' ทั้งย่อหน้า → คำแปลเป็น ‘…’ เสมอ · ไม่แตะบทพูด ประโยคผสม และย่อหน้าที่จำนวนไม่ตรง', () => {
  const { fixThoughtMarks, isThoughtSource, postprocessTranslation } = require('../src/utils/postprocess');
  const src = "Chapter 1: A\n\n'What is going on? Are we expecting trouble?'\n\n'Damn,' he thought.\n\n\"Hi.\"\n\n'Okay.'\n\n'Why?'\n\n'It's Sunny's.'";
  const tr = 'บทที่ 1: เอ\n\n*เกิดอะไรขึ้น? เรากำลังรอรับมือกับปัญหาอยู่หรือไง?*\n\n‘ให้ตายสิ’ เขาคิด\n\n“ไง”\n\n“โอเค”\n\nทำไม?\n\n\'มันของซันนี่\'';
  const out = fixThoughtMarks(src, tr);
  assert.equal(out.fixed, 4);
  assert.deepEqual(out.text.split('\n\n').slice(1), ['‘เกิดอะไรขึ้น? เรากำลังรอรับมือกับปัญหาอยู่หรือไง?’', '‘ให้ตายสิ’ เขาคิด', '“ไง”', '‘โอเค’', '‘ทำไม?’', '‘มันของซันนี่’']);
  assert.deepEqual(fixThoughtMarks(src, 'บทที่ 1: เอ\n\n*คิด*').fixed, 0, 'ย่อหน้าไม่ตรง = ไม่เดา');
  assert.deepEqual(["'Damn,' he thought.", "'Okay.'", "'Sunny' was here.", "''"].map(isThoughtSource), [false, true, false, false]);
  // ผ่านขั้นหลังแปลทั้งหมด (ตัวที่ใช้จริงตอนแปล)
  assert.equal(postprocessTranslation('บทที่ 1: เอ\n\n*เกิดอะไรขึ้น?*', "Chapter 1: A\n\n'What is going on?'").text, 'บทที่ 1: เอ\n\n‘เกิดอะไรขึ้น?’');
});

test('ดอกจันที่ต้นฉบับไม่มี → ‘…’ แม้อยู่กลางประโยค (บท 121: *ชื่อเล่น…* ซันนี่คิดในใจ) · ต้นฉบับมีดอกจัน = คงไว้', () => {
  const { fixThoughtMarks } = require('../src/utils/postprocess');
  const out = fixThoughtMarks("Chapter 1: A\n\n'What a stupid nickname,' Sunny thought, and left.\n\n*Bold* move.", 'บทที่ 1: เอ\n\n*ชื่อเล่นอะไรไร้สาระชะมัด* ซันนี่คิดในใจ แล้วจากไป\n\n*กล้า*มาก');
  assert.deepEqual(out.text.split('\n\n').slice(1), ['‘ชื่อเล่นอะไรไร้สาระชะมัด’ ซันนี่คิดในใจ แล้วจากไป', '*กล้า*มาก']);
});
