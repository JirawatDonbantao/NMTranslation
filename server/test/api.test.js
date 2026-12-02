// ทดสอบ API ผ่าน HTTP จริง แต่ใช้ฐานข้อมูลในหน่วยความจำ และ key ปลอม (เรียก Gemini ไม่ได้แน่นอน ไม่เสียโควตา)
// ต้องตั้ง env ก่อน require โมดูลอื่น เพราะฐานข้อมูลเปิดตอน require ครั้งแรก
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const { buildSystemInstruction, contextHashFor } = require('../src/services/geminiTranslate');
const { saveTranslation } = require('../src/db/translationMemory');
const { matchEntries } = require('../src/services/glossary');
const repo = require('../src/db/glossaryRepo');

let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());

const call = async (method, path, body) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
};

test('สร้างเรื่อง ชื่อซ้ำได้ 409 ชื่อว่างได้ 400', async () => {
  const created = await call('POST', '/series', { name: 'Shadow Slave', styleNote: 'ผู้เล่าประชด' });
  assert.equal(created.status, 201);
  assert.equal(created.data.name, 'Shadow Slave');
  assert.equal((await call('POST', '/series', { name: 'Shadow Slave' })).status, 409);
  assert.equal((await call('POST', '/series', { name: '  ' })).status, 400);
});

test('สิทธิ์ของเรื่อง: ค่าเริ่มต้น = ส่วนตัว · ตั้ง/แก้ได้ · ค่าผิด = 400 (เฟส 3.7)', async () => {
  const { data: plain } = await call('POST', '/series', { name: 'Rights Default' });
  assert.equal(plain.rights, 'private');
  const { data: own } = await call('POST', '/series', { name: 'Rights Own', rights: 'own' });
  assert.equal(own.rights, 'own');
  assert.equal((await call('POST', '/series', { name: 'Rights Bad', rights: 'stolen' })).status, 400);

  const updated = await call('PUT', `/series/${plain.id}`, { rights: 'licensed' });
  assert.equal(updated.data.rights, 'licensed');
  // แก้ช่องอื่นโดยไม่ส่ง rights → ค่าเดิมคงอยู่
  const renamed = await call('PUT', `/series/${plain.id}`, { name: 'Rights Renamed' });
  assert.equal(renamed.data.rights, 'licensed');
  assert.equal((await call('PUT', `/series/${plain.id}`, { rights: 'x' })).status, 400);
});

test('เพิ่ม/นำเข้า/แก้/ลบศัพท์', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Test Series' });

  const added = await call('POST', `/series/${series.id}/glossary`, { source: 'Echo', target: 'เอคโค' });
  assert.equal(added.status, 201);
  assert.equal((await call('POST', `/series/${series.id}/glossary`, { source: 'Echo' })).status, 400);
  assert.equal((await call('POST', `/series/${series.id}/glossary`, { source: 'X', target: 'Y', kind: 'bad' })).status, 400);

  // นำเข้าซ้ำคำเดิม = แทนที่คำแปล (upsert)
  const imported = await call('POST', `/series/${series.id}/glossary/import`, {
    text: 'Echo = เสียงสะท้อน\nAspect = แอสเปกต์ | ศัพท์',
  });
  assert.deepEqual(imported.data, { imported: 2 });
  const bad = await call('POST', `/series/${series.id}/glossary/import`, { text: 'ok = ได้\nผิด' });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.details.map((d) => d.line), [2]);

  const list = await call('GET', `/series/${series.id}/glossary`);
  assert.deepEqual(list.data.map((e) => [e.source, e.target]), [['Aspect', 'แอสเปกต์'], ['Echo', 'เสียงสะท้อน']]);

  const echo = list.data.find((e) => e.source === 'Echo');
  const updated = await call('PUT', `/glossary/${echo.id}`, { note: 'ร่างจำลองของสัตว์ร้าย' });
  assert.equal(updated.data.note, 'ร่างจำลองของสัตว์ร้าย');
  assert.equal((await call('DELETE', `/glossary/${echo.id}`)).status, 204);
  assert.equal((await call('DELETE', `/glossary/${echo.id}`)).status, 404);

  const seriesList = await call('GET', '/series');
  assert.equal(seriesList.data.find((s) => s.id === series.id).entryCount, 1);
});

test('ลบเรื่องแล้วศัพท์หายด้วย', async () => {
  const { data: series } = await call('POST', '/series', { name: 'To Delete' });
  await call('POST', `/series/${series.id}/glossary`, { source: 'A', target: 'เอ' });
  assert.equal((await call('DELETE', `/series/${series.id}`)).status, 204);
  assert.equal((await call('GET', `/series/${series.id}/glossary`)).status, 404);
  assert.equal((await repo.listEntries(series.id)).length, 0);
});

test('แปล: seriesId ที่ไม่มีได้ 400', async () => {
  const result = await call('POST', '/translate', { text: 'hello', seriesId: 9999 });
  assert.equal(result.status, 400);
});

test('แปล: แคชแยกตาม Glossary และรายงานศัพท์ที่ไม่ได้ใช้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Cache Series' });
  await call('POST', `/series/${series.id}/glossary`, { source: 'Aspect', target: 'แอสเปกต์' });
  const text = 'Check your Aspect first.';

  // ใส่คำแปลลงแคชด้วยคีย์เดียวกับที่ server จะคำนวณ (จำลองว่าเคยแปลแล้ว ไม่ต้องเรียก Gemini)
  const glossaryEntries = matchEntries(text, await repo.listEntries(series.id));
  // เลือกเรื่องไว้ = ขอศัพท์ + สรุปตอน · เรื่องใหม่ที่ยังไม่มีโน้ตสไตล์ = ขอโน้ตสไตล์ที่เสนอด้วย (เฟส 3)
  const hash = contextHashFor(
    buildSystemInstruction('novel', { glossaryEntries, styleNote: '', collectTerms: true, summaryParts: 1, collectStyle: true, paragraphCount: 1 })
  );
  await saveTranslation(text, 'novel', hash, '"ตรวจแง่มุมของแกก่อน"');

  const hit = await call('POST', '/translate', { text, profile: 'novel', seriesId: series.id });
  assert.equal(hit.status, 200);
  assert.equal(hit.data.fromCache, true);
  assert.equal(hit.data.translation, '“ตรวจแง่มุมของแกก่อน”');
  assert.equal(hit.data.glossaryUsed, 1);
  assert.deepEqual(hit.data.glossaryMissing, [{ source: 'Aspect', target: 'แอสเปกต์' }]);

  // แก้ศัพท์ → คีย์แคชเปลี่ยน → ไม่ได้คำแปลเก่า (ไปถึงขั้นเรียก Gemini ซึ่งถูกปิดไว้ → 503)
  await call('POST', `/series/${series.id}/glossary`, { source: 'Aspect', target: 'ภาคลักษณ์' });
  const miss = await call('POST', '/translate', { text, profile: 'novel', seriesId: series.id });
  assert.equal(miss.status, 503);
});

// ---------- Glossary อัตโนมัติ + stream (ใช้ Gemini ปลอม ไม่ออกเน็ต) ----------
const gemini = require('../src/services/geminiTranslate');
const { TERMS_MARKER } = require('../src/services/termExtraction');

// แทนที่ gemini.translateText ชั่วคราว: ส่งคำตอบที่กำหนดทีละก้อน แล้วนับจำนวนครั้งที่ถูกเรียก
async function withFakeGemini(fullReply, run) {
  const original = gemini.translateText;
  const calls = { count: 0 };
  gemini.translateText = async (text, profile, options = {}) => {
    calls.count += 1;
    if (options.onChunk) {
      for (let i = 0; i < fullReply.length; i += 7) options.onChunk(fullReply.slice(i, i + 7));
    }
    return fullReply;
  };
  try {
    await run(calls);
  } finally {
    gemini.translateText = original;
  }
}

const readNdjson = async (path, body) => {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const lines = (await response.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { status: response.status, events: lines };
};

test('stream + จดศัพท์อัตโนมัติ: ไม่ส่งรายการศัพท์ให้ผู้ใช้, บันทึกเฉพาะคำที่ผ่านการตรวจ, ไม่ทับคำของผู้ใช้', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Auto Series' });
  await call('POST', `/series/${series.id}/glossary`, { source: 'Rin', target: 'ริน', kind: 'character' });
  const text = 'Teo waved at Rin near the Lantern Ward.';
  const reply =
    '"เทโอโบกมือให้รินใกล้เขตโคมไฟ"\n' +
    `${TERMS_MARKER}\n` +
    '[{"source":"Teo","target":"เทโอ","kind":"character","note":"ผู้ชาย"},' +
    '{"source":"Lantern Ward","target":"เขตโคมไฟ","kind":"place"},' +
    '{"source":"Rin","target":"รินนี่","kind":"character"},' +
    '{"source":"near","target":"ใกล้"}]';

  await withFakeGemini(reply, async (calls) => {
    const { status, events } = await readNdjson('/translate/stream', { text, seriesId: series.id });
    assert.equal(status, 200);
    const chunks = events.filter((e) => e.type === 'chunk').map((e) => e.text).join('');
    assert.equal(chunks.includes('<<<') || chunks.includes('source'), false);
    const done = events.at(-1);
    assert.equal(done.type, 'done');
    assert.equal(done.translation, '“เทโอโบกมือให้รินใกล้เขตโคมไฟ”');
    assert.deepEqual(done.newTerms.map((t) => [t.source, t.target, t.origin]), [
      ['Teo', 'เทโอ', 'auto'],
      ['Lantern Ward', 'เขตโคมไฟ', 'auto'],
    ]);
    // คำของผู้ใช้ไม่ถูกเขียนทับ
    const rin = (await repo.listEntries(series.id)).find((e) => e.source === 'Rin');
    assert.deepEqual([rin.target, rin.origin], ['ริน', 'manual']);

    // แปลบทเดิมอีกรอบ: Glossary เปลี่ยนแล้ว แต่ต้องได้จากแคช ไม่เรียก Gemini ซ้ำ
    const again = await call('POST', '/translate', { text, seriesId: series.id });
    assert.equal(again.data.fromCache, true);
    assert.equal(again.data.glossaryUsed, 3);
    assert.equal(calls.count, 1);
  });
});

test('ไม่เลือกเรื่อง = ไม่ขอและไม่จดศัพท์', async () => {
  await withFakeGemini('คำแปลธรรมดา', async () => {
    const { events } = await readNdjson('/translate/stream', { text: 'Plain text without series.' });
    const done = events.at(-1);
    assert.equal(done.type, 'done');
    assert.deepEqual(done.newTerms, []);
  });
});

test('stream: Gemini ล้มกลางทาง → event error พร้อมข้อความไทย', async () => {
  const original = gemini.translateText;
  gemini.translateText = async () => {
    const error = new Error('blocked');
    error.code = 'EMPTY_RESPONSE';
    error.finishReason = 'PROHIBITED_CONTENT';
    throw error;
  };
  try {
    const { events } = await readNdjson('/translate/stream', { text: 'Something new to translate.' });
    assert.equal(events.at(-1).type, 'error');
    assert.equal(events.at(-1).status, 502);
    assert.match(events.at(-1).error, /ปฏิเสธ/);
  } finally {
    gemini.translateText = original;
  }
});

test('stream ขาดกลางทาง → ข้อความไทยที่บอกสาเหตุ', async () => {
  const original = gemini.translateText;
  gemini.translateText = async (text, profile, options) => {
    options.onChunk('ครึ่งแรกของคำแปล');
    throw new Error('Incomplete JSON segment at the end');
  };
  try {
    const { events } = await readNdjson('/translate/stream', { text: 'Another new text.' });
    assert.equal(events[0].type, 'chunk');
    assert.equal(events.at(-1).type, 'error');
    assert.match(events.at(-1).error, /ขาดกลางทาง/);
  } finally {
    gemini.translateText = original;
  }
});

test('ถูกบล็อกกลางทาง (INCOMPLETE + PROHIBITED_CONTENT) → ข้อความ "ปฏิเสธ"', async () => {
  const original = gemini.translateText;
  gemini.translateText = async () => {
    const error = new Error('incomplete');
    error.code = 'INCOMPLETE_RESPONSE';
    error.finishReason = 'PROHIBITED_CONTENT';
    throw error;
  };
  try {
    const { events } = await readNdjson('/translate/stream', { text: 'Yet another new text.' });
    assert.match(events.at(-1).error, /ปฏิเสธ/);
  } finally {
    gemini.translateText = original;
  }
});

test('โควตารายวันหมด (429) → บอกเป็นภาษาไทยพร้อมเวลาที่ต้องรอ', async () => {
  const original = gemini.translateText;
  gemini.translateText = async () => {
    const error = new Error(
      'Quota exceeded for metric: generate_content_free_tier_requests ... Generate content requests per day limit exceeded on Free Tier. Please retry in 5h32m16.03s.'
    );
    error.status = 429;
    throw error;
  };
  try {
    const result = await call('POST', '/translate', { text: 'Quota test text.' });
    assert.equal(result.status, 429);
    assert.equal(result.data.error, 'โควตา Gemini ฟรีของวันนี้หมดแล้ว (Google ให้รออีกประมาณ 5 ชม. 32 นาที)');
  } finally {
    gemini.translateText = original;
  }
});

test('ระบบตรวจศัพท์: ทดลองไม่ถูกยืนยันเอง, ลบแล้วไม่จดซ้ำ, ใส่เองแล้วยกเลิกการปฏิเสธ', async () => {
  const { data: series } = await call('POST', '/series', { name: 'Three Layers' });

  // ตอนที่ 1: จด Kael (ตัวละคร) กับ Ember Gate (สถานที่) เป็น "ทดลอง"
  const ch1 = 'Chapter 1: Ember Gate\n\nKael walked to the Ember Gate.';
  const reply1 = `“เคลเดินไปที่ประตูถ่านเพลิง”\n${TERMS_MARKER}\n[{"source":"Kael","target":"เคล","kind":"character"},{"source":"Ember Gate","target":"ประตูถ่านเพลิง","kind":"place"}]`;
  await withFakeGemini(`บทที่ 1: ประตูถ่านเพลิง\n\n${reply1}`, async () => {
    const r = await call('POST', '/translate', { text: ch1, seriesId: series.id });
    assert.deepEqual(r.data.newTerms.map((t) => [t.source, t.status]), [['Kael', 'trial'], ['Ember Gate', 'trial']]);
  });

  // ผู้ใช้ลบ Ember Gate → ถูกปฏิเสธ
  const ember = (await repo.listEntries(series.id)).find((e) => e.source === 'Ember Gate');
  await call('DELETE', `/glossary/${ember.id}`);

  // ตอนที่ 2: Kael ถูกใช้ตรง → ยังเป็นทดลอง (ยืนยันได้เฉพาะผู้ใช้) · Gemini เสนอ Ember Gate อีก → ไม่ถูกจด
  const ch2 = 'Kael returned to the Ember Gate at dawn.';
  const reply2 = `“เคลกลับไปที่ประตูถ่านเพลิงตอนรุ่งสาง”\n${TERMS_MARKER}\n[{"source":"Ember Gate","target":"ประตูถ่านเพลิง","kind":"place"}]`;
  await withFakeGemini(reply2, async () => {
    const r = await call('POST', '/translate', { text: ch2, seriesId: series.id });
    assert.equal(r.data.termsConfirmed, 0);
    assert.deepEqual(r.data.newTerms, []);
  });
  assert.equal((await repo.listEntries(series.id)).find((e) => e.source === 'Kael').status, 'trial');

  // ผู้ใช้ใส่ Ember Gate เอง → ยกเลิกการปฏิเสธ และเป็นคำของผู้ใช้
  const added = await call('POST', `/series/${series.id}/glossary`, { source: 'Ember Gate', target: 'ประตูอัคคี' });
  assert.deepEqual([added.data.origin, added.data.status], ['manual', 'confirmed']);
  assert.deepEqual(await repo.listRejected(series.id), []);
});

test('แคชเก่า (คีย์แบบก่อนมีโมเดลสำรอง) ยังถูกใช้ ไม่ต้องแปลใหม่', async () => {
  const { legacyContextHashFor } = require('../src/services/geminiTranslate');
  const text = 'Legacy cached chapter text.';
  await saveTranslation(text, 'novel', legacyContextHashFor(buildSystemInstruction('novel', { paragraphCount: 1 })), '"แคชรุ่นเก่า"');
  const result = await call('POST', '/translate', { text });
  assert.equal(result.status, 200);
  assert.equal(result.data.fromCache, true);
  assert.equal(result.data.translation, '“แคชรุ่นเก่า”');
  assert.equal(result.data.model, null);
});

test('GET /api/quota คืนสรุปโควตาของทุกโมเดล', async () => {
  const { status, data } = await call('GET', '/quota');
  assert.equal(status, 200);
  assert.ok(data.models.some((m) => m.id === 'gemini-3.6-flash' && m.limit === 20 && m.inChain));
  assert.ok(data.resetAt > Date.now());
});
