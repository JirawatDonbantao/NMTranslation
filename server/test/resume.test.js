// เฟส 3 ก้อน C + D: แปลต่อจากที่ค้าง / บทยาวแบ่งส่วน / เลือกโมเดลเอง
// ผ่าน HTTP จริง · DB ในหน่วยความจำ · แทนตัวเรียกโมเดลด้วยตัวปลอม (ทดสอบการสลับโมเดลและคำแปลค้างของจริง ไม่ออกเน็ต)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.GEMINI_MODELS = 'gemini-3.6-flash,gemini-3.8-flash';
delete process.env.NMT_DISABLE_GEMINI;

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const sql = require('./sql');
const modelClient = require('../src/services/modelClient');
const gemini = require('../src/services/geminiTranslate');
const usageRepo = require('../src/db/usageRepo');

let server;
let base;
const original = modelClient.callModel;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  modelClient.callModel = original;
  server.close();
});
test.beforeEach(async () => {
  await sql.exec('DELETE FROM api_usage; DELETE FROM model_state; DELETE FROM translation_cache;');
  gemini.resetBusy();
  delete process.env.NMT_MAX_PART_CHARS;
  // ปิดการแปลต่ออัตโนมัติ เพื่อทดสอบเส้นทางกด "แปลต่อ" เอง (เปิดเฉพาะ test ที่ทดสอบการแปลต่ออัตโนมัติ)
  process.env.NMT_AUTO_RESUMES = '0';
});

test('ถูกบล็อกกลางทางแต่ได้ย่อหน้าครบมาบ้าง → แปลต่ออัตโนมัติจากตรงนั้น (ไม่ให้โมเดลถัดไปเริ่มใหม่ทั้งบท)', async () => {
  delete process.env.NMT_AUTO_RESUMES;
  const { chapter } = await newChapter();
  const calls = fakeModel(({ systemInstruction, text }, n) =>
    n === 1
      ? { text: `${THAI.slice(0, 3).join('\n\n')}\n\nบรรทัดส`, finishReason: 'PROHIBITED_CONTENT' }
      : { text: `${THAI.slice(3).join('\n\n')}\n<<<NMT_TERMS>>>\n[]\n<<<NMT_SUMMARY>>>\nสรุป` }
  );
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.model), ['gemini-3.6-flash', 'gemini-3.6-flash']);
  assert.equal(calls[1].text, 'Line three.\n\nLine four.\n\nLine five.');
  assert.match(calls[1].system, /CONTINUATION/);
  assert.ok(run.events.some((e) => e.type === 'resume' && e.count === 3));
  assert.equal(run.last.translation, THAI.join('\n\n'));
  assert.equal(run.shown.trimEnd(), THAI.join('\n\n'));
});

test('AI ตกบรรทัดชื่อบทแล้วถูกบล็อก → ใส่ "บทที่ N: ชื่ออังกฤษ" กลับ นับย่อหน้าถูก แปลต่อแล้วไม่มีย่อหน้าซ้ำ (บัคจริงบท 10)', async () => {
  delete process.env.NMT_AUTO_RESUMES;
  const { chapter } = await newChapter();
  const long = 'บรรทัดหนึ่งเป็นประโยคยาวที่บรรยายเรื่องราวต่อไปเรื่อยๆ ยาวเกินกว่าที่ชื่อบทจะเป็นได้ และจบด้วยเครื่องหมายจบประโยค ซึ่งไม่ใช่ชื่อบทแน่นอน!';
  const calls = fakeModel((args, n) =>
    n === 1
      ? { text: `${[long, THAI[2], THAI[3]].join('\n\n')}\n\nบรรทัดส`, finishReason: 'PROHIBITED_CONTENT' }
      : { text: `${THAI.slice(4).join('\n\n')}\n<<<NMT_TERMS>>>\n[]` }
  );
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.equal(calls[1].text, 'Line four.\n\nLine five.');
  assert.equal(run.last.translation, ['บทที่ 9: Dark', long, ...THAI.slice(2)].join('\n\n'));
  assert.deepEqual(run.last.paragraphs, { sourceCount: 6, translationCount: 6, missing: 0, extra: 0 });
});

test('AI ตกบรรทัดชื่อบท (แปลสำเร็จ) → ใส่ "บทที่ N: ชื่ออังกฤษ" ให้ย่อหน้าตรงกับต้นฉบับ · ชื่อบทสั้นที่ไม่มีคำว่าบทที่ไม่ถูกแตะ', async () => {
  const { chapter } = await newChapter();
  fakeModel(() => ({ text: `${THAI.slice(1).join('\n\n')}\n<<<NMT_TERMS>>>\n[]` }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  // บรรทัดแรกของคำแปลเป็นประโยคสั้น ("บรรทัดหนึ่ง") ดูเหมือนชื่อบท → ไม่เดา ปล่อยเตือนย่อหน้าหายแทน
  assert.equal(run.last.paragraphs.missing, 1);

  const other = await newChapter(SOURCE.replace('Line one.', 'Line one is a long sentence that keeps going and going, well past what a chapter title would be.'));
  const long = 'บรรทัดหนึ่งเป็นประโยคยาวที่บรรยายเรื่องราวต่อไปเรื่อยๆ ยาวเกินกว่าที่ชื่อบทจะเป็นได้ และจบด้วยเครื่องหมายจบประโยค ซึ่งไม่ใช่ชื่อบทแน่นอน!';
  fakeModel(() => ({ text: `${[long, ...THAI.slice(2)].join('\n\n')}\n<<<NMT_TERMS>>>\n[]` }));
  const fixed = await stream(`/chapters/${other.chapter.id}/translate/stream`);
  assert.equal(fixed.last.paragraphs.missing, 0);
  assert.match(fixed.last.translation, /^บทที่ 9: Dark\n\nบรรทัดหนึ่งเป็น/);
});

test('บท 156 จริง (2 ธ.ค.): AI ข้ามชื่อบท "Free Lunch" แต่บรรทัดแรกเป็นประโยคไทยสั้นไม่มีจุด → ต้องเติมชื่อบทกลับ · ชื่อบทที่แปลแล้วไม่ถูกเติมซ้ำ', () => {
  const { restoreMissingHeading } = require('../src/services/translationService');
  const opening = ['Chapter 156 - Chapter 156 - 156: Free Lunch', 'Their first hunt was surprisingly uneventful.'];
  const dropped = 'การล่าครั้งแรกของพวกเขาราบรื่นอย่างน่าประหลาด\n\nด้วยการนำทางของคนนำทางผู้เชี่ยวชาญ';
  assert.equal(restoreMissingHeading(dropped, opening), `บทที่ 156: Free Lunch\n\n${dropped}`);
  // AI แปลชื่อบทแล้ว (ไม่มีคำว่าบทที่) หรือใส่ "บทที่" มาเอง → ไม่แตะ
  for (const kept of ['มื้อฟรี\n\nการล่าครั้งแรก…', 'บทที่ 156: มื้อฟรี\n\nการล่าครั้งแรก…', 'อาหารกลางวันที่ไม่ต้องจ่าย\n\nการล่าครั้งแรก…']) {
    assert.equal(restoreMissingHeading(kept, opening), kept);
  }
  // ย่อหน้าแรกเป็นบทพูดสั้น "Who are you?" แล้ว AI ข้ามชื่อบท → เติม (บทพูดไม่เหมือนชื่อบท)
  const talk = ['Chapter 12: The Long Road Home', '"Who are you?"'];
  assert.match(restoreMissingHeading('“นายเป็นใคร?”\n\nเขาไม่ตอบ', talk), /^บทที่ 12: The Long Road Home\n\n“นายเป็นใคร\?”/);
  assert.equal(restoreMissingHeading('ถนนสายยาวกลับบ้าน\n\n“นายเป็นใคร?”', talk), 'ถนนสายยาวกลับบ้าน\n\n“นายเป็นใคร?”');
});

test('แปลรวด: AI ข้ามชื่อบทของตอนหนึ่ง → เติมกลับในรวดเลย ตอนนั้นผ่าน (ไม่ต้องเสียคำขอแปลเดี่ยวใหม่)', async () => {
  const { translateBatch } = require('../src/services/batchTranslate');
  const glossaryRepo = require('../src/db/glossaryRepo');
  const created = await (await fetch(`${base}/series`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'รวดชื่อบทหาย' }) })).json();
  const series = await glossaryRepo.getSeries(created.id);
  const chapters = [
    { id: null, sourceText: 'Chapter 156: Free Lunch\n\nTheir first hunt was surprisingly uneventful.\n\nThey hid in the ruins.' },
    { id: null, sourceText: 'Chapter 157: Wind of Change\n\nThe wind changed.\n\nEveryone looked up.' },
  ];
  const fake = gemini.translateText;
  gemini.translateText = async () =>
    '<<<NMT_PART 1>>>\nการล่าครั้งแรกของพวกเขาราบรื่นอย่างน่าประหลาด\n\nพวกเขาซ่อนตัวในซากปรักหักพัง\n<<<NMT_PART 2>>>\nบทที่ 157: สายลมแห่งความเปลี่ยนแปลง\n\nลมเปลี่ยนทิศ\n\nทุกคนเงยหน้าขึ้น\n<<<NMT_TERMS>>>\n[]';
  try {
    const { results } = await translateBatch(chapters, series, null);
    // ตอนแรก: AI ส่งมา 2 ย่อหน้า (ข้ามชื่อบท) → เติมชื่อบทแล้วครบ 3 ตรงต้นฉบับ · ตอนสอง: ปกติ
    assert.deepEqual(results.map((r) => r.ok), [true, true]);
    assert.match(results[0].result.translation, /^บทที่ 156: Free Lunch\n\nการล่าครั้งแรก/);
  } finally {
    gemini.translateText = fake;
  }
});

test('แปลต่ออัตโนมัติมีเพดาน: ติดบล็อกซ้ำๆ → หยุดแล้วเก็บคำแปลค้างให้ผู้ใช้ตัดสิน', async () => {
  delete process.env.NMT_AUTO_RESUMES;
  const { chapter } = await newChapter();
  // ได้ทีละ 1 ย่อหน้าแล้วถูกบล็อกทุกครั้ง
  const calls = fakeModel(({ text }) => ({ text: `แปล ${text.split('\n\n')[0]}\n\nครึ่ง`, finishReason: 'PROHIBITED_CONTENT' }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'error');
  // ครั้งแรก + แปลต่ออัตโนมัติ 2 ครั้ง + ครั้งที่ 3 ไม่หยุดเองแล้ว (ลองโมเดลถัดไปตามปกติ)
  assert.ok(calls.length <= 5, `ใช้ ${calls.length} คำขอ`);
  assert.equal(run.last.partial.count, 3);
});

const call = async (method, path, body) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
};

const stream = async (path) => {
  const response = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const text = await response.text();
  if (!response.ok) return { status: response.status, data: JSON.parse(text), events: [] };
  const events = text.trim().split('\n').map((l) => JSON.parse(l));
  const shown = [];
  for (const e of events) {
    if (e.type === 'restart') shown.length = 0;
    if (e.type === 'chunk') shown.push(e.text);
  }
  return { status: response.status, events, last: events.at(-1), shown: shown.join('') };
};

// ตัวเรียกโมเดลปลอม: behaviour(args, n) → { text, finishReason } หรือโยน error · บันทึกทุกครั้งที่เรียก
function fakeModel(behaviour) {
  const calls = [];
  modelClient.callModel = async (args) => {
    calls.push({ model: args.model.id, text: args.text, system: args.systemInstruction });
    const out = await behaviour(args, calls.length);
    if (out.text) args.onChunk?.(out.text);
    return { finishReason: 'STOP', usage: {}, chunksEmitted: out.text ? 1 : 0, ...out };
  };
  return calls;
}

const SOURCE = ['Chapter 9: Dark', '', 'Line one.', '', 'Line two.', '', 'Line three.', '', 'Line four.', '', 'Line five.'].join('\n');
const THAI = ['บทที่ 9: มืด', 'บรรทัดหนึ่ง', 'บรรทัดสอง', 'บรรทัดสาม', 'บรรทัดสี่', 'บรรทัดห้า'];

let seq = 0;
async function newChapter(source = SOURCE, seriesBody = {}) {
  seq += 1;
  const series = (await call('POST', '/series', { name: `Resume ${seq}`, ...seriesBody })).data;
  const added = await call('POST', `/series/${series.id}/chapters`, { items: [{ text: source }] });
  return { series, chapter: added.data.added[0] };
}

test('ถูกบล็อกกลางทางทุกโมเดล → เก็บย่อหน้าที่ครบไว้ บอกให้กด "แปลต่อ"', async () => {
  const { chapter } = await newChapter();
  // ตัวแรกแปลได้ 3 ย่อหน้า + ครึ่งย่อหน้าที่ 4 แล้วถูกบล็อก · ตัวที่สองถูกบล็อกเร็วกว่า
  fakeModel(({ model }) =>
    model.id === 'gemini-3.6-flash'
      ? { text: `${THAI.slice(0, 3).join('\n\n')}\n\nบรรทัดส`, finishReason: 'PROHIBITED_CONTENT' }
      : { text: `${THAI[0]}\n\nบรร`, finishReason: 'PROHIBITED_CONTENT' }
  );
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'error');
  assert.deepEqual(run.last.partial, { count: 3, total: 6 });
  assert.match(run.last.error, /3\/6 ย่อหน้า.*แปลต่อ/);

  const saved = (await call('GET', `/chapters/${chapter.id}`)).data;
  assert.equal(saved.status, 'failed');
  assert.equal(saved.partialCount, 3);
  assert.equal(saved.partialTranslation, THAI.slice(0, 3).join('\n\n'));
  const list = (await call('GET', `/series/${chapter.seriesId}/chapters`)).data;
  assert.equal(list[0].partialCount, 3);
});

test('แปลต่อ: ส่งเฉพาะย่อหน้าที่เหลือ + แนบส่วนที่แปลแล้วเป็นบริบท · ได้ทั้งตอน สรุปทั้งตอน', async () => {
  const { chapter } = await newChapter();
  fakeModel(() => ({ text: `${THAI.slice(0, 3).join('\n\n')}\n\nบร`, finishReason: 'PROHIBITED_CONTENT' }));
  await stream(`/chapters/${chapter.id}/translate/stream`);

  const calls = fakeModel(() => ({ text: `${THAI.slice(3).join('\n\n')}\n<<<NMT_TERMS>>>\n[]\n<<<NMT_SUMMARY>>>\nสรุปทั้งตอน` }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream?resume=1`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, 'Line three.\n\nLine four.\n\nLine five.');
  assert.match(calls[0].system, /CONTINUATION/);
  assert.match(calls[0].system, /บรรทัดสอง/);
  assert.match(calls[0].system, /WHOLE chapter/);
  // จอเห็นส่วนเดิมก่อน แล้วส่วนใหม่ต่อท้าย (ไม่ซ้ำ)
  assert.equal(run.shown.trimEnd(), THAI.join('\n\n'));
  assert.equal(run.last.translation, THAI.join('\n\n'));
  assert.equal(run.last.paragraphs.missing, 0);

  const saved = (await call('GET', `/chapters/${chapter.id}`)).data;
  assert.equal(saved.status, 'done');
  assert.equal(saved.partialCount, null);
  assert.equal(saved.summary, 'สรุปทั้งตอน');
  assert.equal((await stream(`/chapters/${chapter.id}/translate/stream?resume=1`)).status, 409);
});

test('แปลต่อแล้วติดย่อหน้าเดิม → ข้ามย่อหน้านั้น (เก็บต้นฉบับ + แจ้งเตือน) แล้วแปลส่วนที่เหลือ', async () => {
  const { chapter } = await newChapter();
  fakeModel(() => ({ text: `${THAI.slice(0, 4).join('\n\n')}\n\nบร`, finishReason: 'PROHIBITED_CONTENT' }));
  await stream(`/chapters/${chapter.id}/translate/stream`);
  // แปลต่อแล้วถูกบล็อกทันที (ไม่ได้อะไรเพิ่ม) → คำแปลค้างเดิมยังอยู่ครบ
  fakeModel(() => ({ text: '', finishReason: 'PROHIBITED_CONTENT' }));
  const blocked = await stream(`/chapters/${chapter.id}/translate/stream?resume=1`);
  assert.equal(blocked.last.type, 'error');
  assert.equal((await call('GET', `/chapters/${chapter.id}`)).data.partialCount, 4);

  const calls = fakeModel(() => ({ text: THAI[5] }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream?resume=1&skip=1`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.equal(calls[0].text, 'Line five.');
  const lines = run.last.translation.split('\n\n');
  assert.equal(lines[4], 'Line four.');
  assert.equal(lines[5], 'บรรทัดห้า');
  assert.deepEqual(run.last.skipped, [4]);
  const saved = (await call('GET', `/chapters/${chapter.id}`)).data;
  assert.equal(saved.flags.length, 1);
  assert.equal(saved.flags[0].paragraphIndex, 4);
});

test('ข้ามย่อหน้าสุดท้าย → ไม่ต้องยิงคำขอเลย', async () => {
  const { chapter } = await newChapter();
  fakeModel(() => ({ text: `${THAI.slice(0, 5).join('\n\n')}\n\nบร`, finishReason: 'PROHIBITED_CONTENT' }));
  await stream(`/chapters/${chapter.id}/translate/stream`);
  const calls = fakeModel(() => ({ text: 'ไม่ควรถูกเรียก' }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream?resume=1&skip=1`);
  assert.equal(run.last.type, 'done');
  assert.equal(calls.length, 0);
  assert.equal(run.last.translation.split('\n\n')[5], 'Line five.');
});

test('เน็ตหลุดหลังคำแปลขึ้นจอแล้ว → เก็บส่วนที่ได้ไว้แปลต่อ', async () => {
  const { chapter } = await newChapter();
  modelClient.callModel = async ({ onChunk }) => {
    onChunk(`${THAI.slice(0, 3).join('\n\n')}\n\nบร`);
    throw Object.assign(new Error('fetch failed'), { chunksEmitted: 1, partialText: `${THAI.slice(0, 3).join('\n\n')}\n\nบร` });
  };
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'error');
  assert.match(run.last.error, /ขาดกลางทาง/);
  assert.equal((await call('GET', `/chapters/${chapter.id}`)).data.partialCount, 2 + 1);
});

test('ทิ้งคำแปลค้าง → แปลใหม่ทั้งตอน', async () => {
  const { chapter } = await newChapter();
  fakeModel(() => ({ text: `${THAI.slice(0, 3).join('\n\n')}\n\nบร`, finishReason: 'PROHIBITED_CONTENT' }));
  await stream(`/chapters/${chapter.id}/translate/stream`);
  const cleared = await call('DELETE', `/chapters/${chapter.id}/partial`);
  assert.equal(cleared.data.partialCount, null);
  // ข้อความ error เดิม ("กด แปลต่อ") ไม่ค้างอยู่
  assert.equal(cleared.data.status, 'draft');
  assert.equal(cleared.data.error, null);
});

test('บทยาว → แบ่งเป็นหลายส่วนที่ขอบย่อหน้า · ส่วนถัดไปได้คำแปลส่วนก่อนเป็นบริบท · ขอสรุปเฉพาะส่วนสุดท้าย', async () => {
  process.env.NMT_MAX_PART_CHARS = '30';
  const { chapter } = await newChapter();
  const calls = fakeModel(({ text }) => {
    const out = text
      .split('\n\n')
      .map((line) => THAI[['Chapter 9: Dark', 'Line one.', 'Line two.', 'Line three.', 'Line four.', 'Line five.'].indexOf(line)])
      .join('\n\n');
    return { text: `${out}\n<<<NMT_TERMS>>>\n[]\n<<<NMT_SUMMARY>>>\nสรุปส่วน` };
  });
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'done', run.last.error);
  assert.ok(calls.length >= 2, `แบ่ง ${calls.length} ส่วน`);
  assert.equal(calls.map((c) => c.text).join('\n\n'), SOURCE);
  assert.doesNotMatch(calls[0].system, /CONTINUATION/);
  assert.match(calls[1].system, /CONTINUATION/);
  assert.ok(calls.slice(0, -1).every((c) => !c.system.includes('<<<NMT_SUMMARY>>>')));
  assert.match(calls.at(-1).system, /<<<NMT_SUMMARY>>>/);
  assert.ok(run.events.some((e) => e.type === 'part'));
  assert.equal(run.last.translation, THAI.join('\n\n'));
  assert.equal(run.shown.trimEnd(), THAI.join('\n\n'));
  assert.equal((await call('GET', `/chapters/${chapter.id}`)).data.summary, 'สรุปส่วน');
});

test('บทยาว: ส่วนที่ 2 ล้ม → เก็บส่วนแรกไว้ แปลต่อจากส่วนที่ 2', async () => {
  process.env.NMT_MAX_PART_CHARS = '40';
  const { chapter } = await newChapter();
  fakeModel(({ text }, n) =>
    n === 1 ? { text: text.split('\n\n').map((_, i) => THAI[i]).join('\n\n') } : { text: '', finishReason: 'PROHIBITED_CONTENT' }
  );
  const run = await stream(`/chapters/${chapter.id}/translate/stream`);
  assert.equal(run.last.type, 'error');
  assert.ok(run.last.partial.count >= 2);
});

test('เลือกโมเดลประจำเรื่อง → ใช้ตัวนั้นตัวเดียว · ตัวนั้นหมดโควตา = แจ้งให้เลือกใหม่ ไม่สลับเอง', async () => {
  const { series, chapter } = await newChapter(SOURCE, { modelPref: 'gemini-3.8-flash' });
  assert.equal(series.modelPref, 'gemini-3.8-flash');
  assert.equal((await call('PUT', `/series/${series.id}`, { modelPref: 'nope' })).status, 400);

  let calls = fakeModel(() => ({ text: THAI.join('\n\n') }));
  assert.equal((await stream(`/chapters/${chapter.id}/translate/stream?force=1`)).last.type, 'done');
  assert.deepEqual(calls.map((c) => c.model), ['gemini-3.8-flash']);

  await usageRepo.markExhausted('gemini-3.8-flash', Date.now() + 3600_000);
  calls = fakeModel(() => ({ text: THAI.join('\n\n') }));
  const blocked = await stream(`/chapters/${chapter.id}/translate/stream?force=1`);
  assert.equal(blocked.last.type, 'error');
  assert.match(blocked.last.error, /3\.8 Flash.*อัตโนมัติ/);
  assert.equal(blocked.last.modelUnavailable, 'gemini-3.8-flash');
  assert.equal(calls.length, 0);

  // เลือก "อัตโนมัติ" ครั้งนี้ → ใช้ตัวอื่นได้
  const auto = await stream(`/chapters/${chapter.id}/translate/stream?force=1&model=auto`);
  assert.equal(auto.last.type, 'done');
  assert.deepEqual(calls.map((c) => c.model), ['gemini-3.6-flash']);
});

test('เลือกโมเดลนอกลำดับใช้งานได้ · ระบุโมเดลแล้วถูกบล็อก = ไม่ลองตัวอื่น', async () => {
  const { chapter } = await newChapter();
  const calls = fakeModel(() => ({ text: '', finishReason: 'PROHIBITED_CONTENT' }));
  const run = await stream(`/chapters/${chapter.id}/translate/stream?model=gemini-3.1-flash-lite`);
  assert.equal(run.last.type, 'error');
  assert.deepEqual(calls.map((c) => c.model), ['gemini-3.1-flash-lite']);
  assert.equal((await stream(`/chapters/${chapter.id}/translate/stream?model=bogus`)).status, 400);
});

test('คิวแปลรวดถูกบล็อก → แยกแปลเดี่ยวทันที ไม่ลองรวดกับโมเดลถัดไป (ประหยัดโควตา)', async () => {
  delete process.env.NMT_AUTO_RESUMES;
  const queueWorker = require('../src/services/queueWorker');
  const { series } = await newChapter();
  await call('POST', `/series/${series.id}/chapters`, { items: [{ text: SOURCE.replace('Chapter 9', 'Chapter 10') }] });
  const calls = fakeModel(({ text }) =>
    /NMT_PART/.test(text)
      ? { text: '<<<NMT_PART 1>>>\nบทที่ 9', finishReason: 'PROHIBITED_CONTENT' }
      : { text: `${THAI.join('\n\n')}\n<<<NMT_TERMS>>>\n[]` }
  );
  await call('POST', `/series/${series.id}/queue`, {});
  await queueWorker.whenIdle();
  const batchCalls = calls.filter((c) => /NMT_PART/.test(c.text));
  assert.equal(batchCalls.length, 1, 'รวดลองแค่โมเดลเดียว');
  assert.equal(calls.length, 3); // รวด 1 + เดี่ยว 2
  const list = (await call('GET', `/series/${series.id}/chapters`)).data;
  assert.deepEqual(list.map((c) => c.status), ['done', 'done']);
});

test('คิวแปล: ตอนที่มีคำแปลค้าง → แปลต่อจากตรงนั้น (เดี่ยว ไม่รวด)', async () => {
  const queueWorker = require('../src/services/queueWorker');
  const { chapter } = await newChapter();
  fakeModel(() => ({ text: `${THAI.slice(0, 3).join('\n\n')}\n\nบร`, finishReason: 'PROHIBITED_CONTENT' }));
  await stream(`/chapters/${chapter.id}/translate/stream`);

  const calls = fakeModel(() => ({ text: THAI.slice(3).join('\n\n') }));
  await call('POST', `/series/${chapter.seriesId}/queue`, {});
  await queueWorker.whenIdle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, 'Line three.\n\nLine four.\n\nLine five.');
  const saved = (await call('GET', `/chapters/${chapter.id}`)).data;
  assert.equal(saved.status, 'done');
  assert.equal(saved.aiTranslation, THAI.join('\n\n'));
});
