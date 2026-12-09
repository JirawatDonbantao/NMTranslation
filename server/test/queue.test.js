// ทดสอบคิวแปล + แปลหลายตอนต่อคำขอ (Q2) · DB ในหน่วยความจำ · Gemini ปลอม (ไม่เสียโควตา)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
process.env.NMT_BATCH_SIZE = '3';
process.env.NMT_QUEUE_RETRY_MS = '20';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const gemini = require('../src/services/geminiTranslate');
const queueWorker = require('../src/services/queueWorker');
const { splitParts, buildBatchInput } = require('../src/services/batchTranslate');

let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());
test.afterEach(() => queueWorker.reset());

const call = async (method, path, body) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
};

async function withFakeGemini(reply, run) {
  const original = gemini.translateText;
  const calls = [];
  gemini.translateText = async (text, profile, options = {}) => {
    calls.push({ text, systemInstruction: options.systemInstruction, streamed: Boolean(options.onChunk), hiddenStream: options.hiddenStream });
    const full = typeof reply === 'function' ? await reply(text, options, calls.length) : reply;
    options.onModel?.({ id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', fallback: false });
    options.onChunk?.(full);
    return full;
  };
  try {
    await run(calls);
  } finally {
    gemini.translateText = original;
  }
}

// "แปล" ต้นฉบับแบบปลอม: ทุกบรรทัดที่มีเนื้อหา → บรรทัดไทย (คงเส้นแบ่งส่วน) · drop = ทิ้งย่อหน้าสุดท้ายของส่วนนั้น
function fakeTranslate(text, { drop = [], terms = '[]' } = {}) {
  const lines = text.split('\n');
  const partOf = [];
  const lastLineOfPart = new Map();
  let part = 0;
  lines.forEach((line, i) => {
    const marker = /^<<<NMT_PART (\d+)>>>$/.exec(line.trim());
    if (marker) part = Number(marker[1]);
    else if (line.trim()) lastLineOfPart.set(part, i);
    partOf[i] = marker ? -1 : part;
  });
  const out = [];
  lines.forEach((line, i) => {
    if (partOf[i] === -1) return out.push(line.trim());
    if (!line.trim()) return out.push('');
    if (drop.includes(partOf[i]) && lastLineOfPart.get(partOf[i]) === i) return;
    out.push(/^Chapter/.test(line) ? `บทที่ ${line.match(/\d+/)?.[0]}: ชื่อตอน` : /^Sunny/.test(line) ? `ซันนี่เดิน ${i}` : `ย่อหน้าภาษาไทย ${i}`);
  });
  return `${out.join('\n')}\n<<<NMT_TERMS>>>\n${terms}`;
}

const chapterText = (n, extra = '') => `Chapter ${n}: Part ${n}\n\nSunny walked ${n}.\n\nThe road ${n}.${extra}`;

async function makeSeries(name, count) {
  const { data: series } = await call('POST', '/series', { name });
  const items = Array.from({ length: count }, (_, i) => ({ name: `${i + 1}.txt`, text: chapterText(i + 1, name) }));
  await call('POST', `/series/${series.id}/chapters`, { items });
  return series;
}

const chapters = async (seriesId) => (await call('GET', `/series/${seriesId}/chapters`)).data;

test('แยกคำแปลตามเส้นแบ่งส่วน · ส่วนซ้ำใช้อันแรก · ข้อความก่อนส่วนแรกถูกทิ้ง', async () => {
  const parts = splitParts('คำนำ\n<<<NMT_PART 1>>>\nหนึ่ง\n\n<<<NMT_PART 2>>>\nสอง\n<<<NMT_PART 2>>>\nซ้ำ');
  assert.deepEqual([...parts.entries()], [[1, 'หนึ่ง'], [2, 'สอง']]);
  assert.equal(buildBatchInput([{ sourceText: 'A\n' }, { sourceText: 'B' }]), '<<<NMT_PART 1>>>\nA\n\n<<<NMT_PART 2>>>\nB');
});

test('ประมาณจำนวนคำขอ: รวดละ 3 ตอน และไม่เกินเพดานตัวอักษร', async () => {
  assert.equal(queueWorker.estimateRequests([100, 100, 100, 100, 100]), 2);
  assert.equal(queueWorker.estimateRequests([]), 0);
  const max = queueWorker.BATCH_MAX_CHARS;
  assert.equal(queueWorker.estimateRequests([max - 10, 20, 20]), 2); // ตอนแรกเกือบเต็มเพดาน → ตอนถัดไปต้องไปคำขอใหม่
  assert.equal(queueWorker.estimateRequests([max + 5000]), 1); // ตอนเดียวยาวเกินเพดานก็ยังแปลเดี่ยวได้
});

test('แปลทั้งเรื่องผ่านคิว: 5 ตอน = 2 คำขอ (3 + 2) เรียงตามลำดับ · จดศัพท์จากรวด', async () => {
  const series = await makeSeries('Queue Story', 5);
  const terms = JSON.stringify([{ source: 'Sunny', target: 'ซันนี่', kind: 'character', note: '' }]);
  await withFakeGemini(
    (text) => fakeTranslate(text, { terms }),
    async (calls) => {
      const before = await call('GET', `/series/${series.id}/queue`);
      assert.equal(before.data.phase, 'idle');
      assert.deepEqual(before.data.estimate, { queuedRequests: 0, untranslated: 5, untranslatedRequests: 2 });

      const started = await call('POST', `/series/${series.id}/queue`, {});
      assert.equal(started.data.added, 5);
      await queueWorker.whenIdle();

      assert.equal(calls.length, 2);
      assert.match(calls[0].text, /<<<NMT_PART 3>>>/);
      assert.doesNotMatch(calls[0].text, /<<<NMT_PART 4>>>/);
      assert.match(calls[0].systemInstruction, /consecutive chapters/);
      // จำนวนย่อหน้ารายตอนในรวด (2 ธ.ค. 2026)
      assert.match(calls[0].systemInstruction, /Paragraph counts[^.]*<<<NMT_PART 1>>> = \d+, <<<NMT_PART 2>>> = \d+, <<<NMT_PART 3>>> = \d+/);
      assert.equal(calls[0].streamed, true); // stream เสมอ (กัน Node ตัดที่ 300 วิ)
      assert.equal(calls[0].hiddenStream, true);
      assert.match(calls[1].text, /Chapter 4[\s\S]*Chapter 5/);

      const list = await chapters(series.id);
      assert.deepEqual(list.map((c) => c.status), ['done', 'done', 'done', 'done', 'done']);
      assert.equal(list[0].titleTh, 'บทที่ 1: ชื่อตอน');
      assert.equal(list[0].error, null);

      const status = (await call('GET', `/series/${series.id}/queue`)).data;
      assert.equal(status.phase, 'idle');
      assert.deepEqual([status.run.total, status.run.done, status.run.failed, status.run.requests], [5, 5, 0, 2]);

      const glossary = (await call('GET', `/series/${series.id}/glossary`)).data;
      assert.deepEqual(glossary.map((e) => [e.source, e.target, e.status]), [['Sunny', 'ซันนี่', 'trial']]);

      // แปลครบแล้ว กดอีกรอบ = ไม่มีอะไรเข้าคิว
      assert.equal((await call('POST', `/series/${series.id}/queue`, {})).data.added, 0);
    }
  );
});

test('รวดแล้วตอนกลางย่อหน้าหาย → เก็บตอนที่ผ่าน แล้วแปลเดี่ยวเฉพาะตอนนั้น', async () => {
  const series = await makeSeries('Drop Story', 3);
  await withFakeGemini(
    (text, options, n) => fakeTranslate(text, { drop: n === 1 ? [2] : [] }),
    async (calls) => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
      assert.equal(calls.length, 2);
      assert.doesNotMatch(calls[1].text, /NMT_PART/); // รอบสองเป็นแปลเดี่ยว
      assert.deepEqual([calls[1].streamed, calls[1].hiddenStream], [true, true]);
      assert.match(calls[1].text, /^Chapter 2/);
      const list = await chapters(series.id);
      assert.deepEqual(list.map((c) => [c.status, c.error]), [['done', null], ['done', null], ['done', null]]);
    }
  );
});

test('เลือกเฉพาะบางตอน · ตอนที่แปลแล้วไม่เข้าคิว · chapterIds ผิดรูปแบบได้ 400', async () => {
  const series = await makeSeries('Pick Story', 3);
  const list = await chapters(series.id);
  assert.equal((await call('POST', `/series/${series.id}/queue`, { chapterIds: 'x' })).status, 400);
  await withFakeGemini(fakeTranslate, async (calls) => {
    await call('POST', `/series/${series.id}/queue`, { chapterIds: [list[1].id] });
    await queueWorker.whenIdle();
    assert.equal(calls.length, 1);
    assert.doesNotMatch(calls[0].text, /NMT_PART/); // ตอนเดียว = ใช้ท่อแปลปกติ
    assert.deepEqual((await chapters(series.id)).map((c) => c.status), ['draft', 'done', 'draft']);
    assert.equal((await call('POST', `/series/${series.id}/queue`, { chapterIds: [list[1].id] })).data.added, 0);
  });
});

test('โควตาหมดทุกโมเดล → กลับเข้าคิว รอถึงเวลารีเซ็ต · ยกเลิกคิวแล้วกลับเป็นยังไม่แปล', async () => {
  const series = await makeSeries('Quota Story', 2);
  const resetAt = Date.now() + 3_600_000;
  await withFakeGemini(
    () => {
      throw Object.assign(new Error('หมด'), { code: 'ALL_EXHAUSTED', status: 429, resetAt });
    },
    async () => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
      const status = (await call('GET', `/series/${series.id}/queue`)).data;
      assert.equal(status.phase, 'waiting_quota');
      assert.equal(status.resumeAt, resetAt);
      assert.equal(status.queued, 2);
      assert.match(status.run.lastError, /โควตา/);
      assert.deepEqual((await chapters(series.id)).map((c) => c.status), ['queued', 'queued']);

      const cancelled = await call('DELETE', `/series/${series.id}/queue`);
      assert.equal(cancelled.data.removed, 2);
      assert.equal(cancelled.data.phase, 'idle');
      assert.deepEqual((await chapters(series.id)).map((c) => c.status), ['draft', 'draft']);
    }
  );
});

test('รวดถูกบล็อก → แยกแปลเดี่ยว · ตอนที่ยังถูกบล็อกเป็น failed แล้วคิวไปต่อ', async () => {
  const series = await makeSeries('Blocked Story', 2);
  const blocked = () =>
    Object.assign(new Error('blocked'), { code: 'EMPTY_RESPONSE', finishReason: 'PROHIBITED_CONTENT' });
  await withFakeGemini(
    (text) => {
      if (/NMT_PART/.test(text) || /^Chapter 1/.test(text)) throw blocked();
      return fakeTranslate(text);
    },
    async (calls) => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
      assert.equal(calls.length, 3); // รวด 1 + เดี่ยว 2
      const list = await chapters(series.id);
      assert.deepEqual(list.map((c) => c.status), ['failed', 'done']);
      assert.match(list[0].error, /ปฏิเสธ/);
      const status = (await call('GET', `/series/${series.id}/queue`)).data;
      assert.deepEqual([status.run.done, status.run.failed], [1, 1]);
    }
  );
});

test('Gemini ล่มชั่วคราว → รอแล้วลองใหม่เอง', async () => {
  const series = await makeSeries('Busy Story', 1);
  await withFakeGemini(
    (text, options, n) => {
      if (n === 1) throw Object.assign(new Error('busy'), { status: 503 });
      return fakeTranslate(text);
    },
    async (calls) => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
      // ลองใหม่ตั้งไว้ 20 ms: เครื่องหนัก (ทั้งชุดบน PGlite) คำขอเช็กสถานะช้ากว่านั้น คิวลองใหม่ไปแล้ว → ยอมทั้งสองจังหวะ
      // สิ่งที่ต้องไม่เกิด: ติดป้าย "แปลไม่สำเร็จ" ทันทีที่ Google ล่ม (8 ธ.ค. 2026: ล้มเพราะเห็น 'idle' แทน 'waiting_retry')
      const { phase } = (await call('GET', `/series/${series.id}/queue`)).data;
      assert.ok(phase === 'waiting_retry' || calls.length >= 2, `phase=${phase} calls=${calls.length}`);
      assert.notEqual((await chapters(series.id))[0].status, 'failed');
      // รอจนคิวลองใหม่จริง (เดิมรอตายตัว 60 ms → เครื่องช้า/PGlite คิวยังไม่ทันเริ่ม test ล้มเป็นบางครั้ง · 2 ธ.ค. 2026)
      const until = Date.now() + 5000;
      while (calls.length < 2 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 10));
      await queueWorker.whenIdle();
      assert.equal(calls.length, 2);
      assert.deepEqual((await chapters(series.id)).map((c) => c.status), ['done']);
    }
  );
});

test('กดแปลตอนเองระหว่างรอคิว = เอาตอนนั้นออกจากคิว', async () => {
  const series = await makeSeries('Manual Story', 2);
  const list = await chapters(series.id);
  await withFakeGemini(
    () => {
      throw Object.assign(new Error('หมด'), { code: 'ALL_EXHAUSTED', status: 429, resetAt: Date.now() + 3_600_000 });
    },
    async () => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
    }
  );
  await withFakeGemini(fakeTranslate, async () => {
    const response = await fetch(`${base}/chapters/${list[0].id}/translate/stream`, { method: 'POST' });
    await response.text();
    const status = (await call('GET', `/series/${series.id}/queue`)).data;
    assert.equal(status.queued, 1);
    assert.deepEqual((await chapters(series.id)).map((c) => c.status), ['done', 'queued']);
    await call('DELETE', `/series/${series.id}/queue`);
  });
});

test('แปลรวด: สรุปแต่ละตอนเก็บแยก · รวดถัดไปได้สรุปของตอนก่อนหน้า · โน้ตสไตล์เสนอครั้งเดียว', async () => {
  const series = await makeSeries('Summary Batch', 4);
  await withFakeGemini(
    (text) => {
      const numbers = [...text.matchAll(/^<<<NMT_PART (\d+)>>>$/gm)].map((m) => Number(m[1]));
      const firstChapter = Number(/Chapter (\d+)/.exec(text)[1]);
      const summaries = numbers.length
        ? numbers.map((n) => `<<<NMT_SUMMARY ${n}>>>\nสรุปตอน ${firstChapter + n - 1}`).join('\n')
        : `<<<NMT_SUMMARY>>>\nสรุปตอน ${firstChapter}`;
      return `${fakeTranslate(text)}\n${summaries}\n<<<NMT_STYLE>>>\nซันนี่ใช้ ฉัน`;
    },
    async (calls) => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
      assert.equal(calls.length, 2);
      assert.match(calls[0].systemInstruction, /<<<NMT_SUMMARY n>>> \(n = 1 to 3\)/);
      assert.match(calls[0].systemInstruction, /<<<NMT_STYLE>>>/);
      assert.doesNotMatch(calls[0].systemInstruction, /PREVIOUS CHAPTER SUMMARY/);
      assert.match(calls[1].systemInstruction, /PREVIOUS CHAPTER SUMMARY[\s\S]*สรุปตอน 3/);
      assert.doesNotMatch(calls[1].systemInstruction, /<<<NMT_STYLE>>>/);
    }
  );
  const list = await chapters(series.id);
  const summaries = [];
  for (const c of list) summaries.push((await call('GET', `/chapters/${c.id}`)).data.summary);
  assert.deepEqual(summaries, ['สรุปตอน 1', 'สรุปตอน 2', 'สรุปตอน 3', 'สรุปตอน 4']);
  assert.equal((await call('GET', `/series/${series.id}`)).data.styleSuggestion, 'ซันนี่ใช้ ฉัน');
});

// ตรวจก่อน 4.8 (9 ธ.ค. 2026): ลบตอนหนึ่งระหว่างที่รวดกำลังแปล → ตอนอื่นในรวดต้องกลับเข้าคิว ไม่หลุดคิวเงียบๆ
// (เดิม: ทั้งรวดถูกยกเลิก ตอนที่ไม่ได้ลบกลายเป็น "ยังไม่แปล" แล้วคิวข้ามไปแปลตอนถัดไป ลำดับศัพท์ขาดช่วง)
test('ลบตอนกลางรวด → ตอนอื่นในรวดกลับเข้าคิวและแปลต่อตามลำดับ', async () => {
  const series = await makeSeries('Delete Mid Batch', 4);
  const list = await chapters(series.id);
  await withFakeGemini(
    (text, options, n) => {
      if (n > 1) return fakeTranslate(text);
      // คำขอแรก (รวด 1–3) ค้างจนถูกหยุด
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(Object.assign(new Error('ยกเลิก'), { code: 'ABORTED' })), { once: true });
      });
    },
    async (calls) => {
      await call('POST', `/series/${series.id}/queue`, {});
      const until = Date.now() + 5000;
      while (calls.length < 1 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal((await call('DELETE', `/chapters/${list[1].id}`)).status, 204);
      for (let i = 0; i < 200; i += 1) {
        await queueWorker.whenIdle();
        const { queued, translating } = (await call('GET', `/series/${series.id}/queue`)).data;
        if (!queued && !translating) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const after = await chapters(series.id);
      assert.deepEqual(after.map((c) => [c.id, c.status]), [list[0], list[2], list[3]].map((c) => [c.id, 'done']));
      // ตอนที่ 1 ต้องถูกแปลก่อนตอนที่ 3 (คำขอถัดไปเริ่มที่บท 1)
      assert.match(calls[1].text, /^(<<<NMT_PART 1>>>\n)?Chapter 1/);
    }
  );
});

// ตรวจก่อน 4.8 (ต5 ต่อ): ตัวทำงานตั้งสถานะ "รอโควตา" หลังจากผู้ใช้กดหยุดไปแล้ว (จังหวะชนกัน) → หน้าเว็บต้องไม่ค้าง "รอโควตา" ทั้งที่คิวว่าง
test('คิวว่างแล้ว = ไม่แสดงว่ารอโควตา แม้ตัวทำงานยังตั้งเวลารออยู่', async () => {
  const series = await makeSeries('Stale Wait', 1);
  await withFakeGemini(
    () => {
      throw Object.assign(new Error('หมด'), { code: 'ALL_EXHAUSTED', status: 429, resetAt: Date.now() + 3_600_000 });
    },
    async () => {
      await call('POST', `/series/${series.id}/queue`, {});
      await queueWorker.whenIdle();
      assert.equal((await call('GET', `/series/${series.id}/queue`)).data.phase, 'waiting_quota');
      // คิวถูกล้างโดยไม่ผ่าน cancel() (แบบจังหวะชนกัน: ตัวทำงานตั้งเวลารอหลังจากหยุดคิวไปแล้ว)
      const chapterRepo = require('../src/db/chapterRepo');
      await chapterRepo.dequeueAll(series.id);
      const status = (await call('GET', `/series/${series.id}/queue`)).data;
      assert.deepEqual([status.phase, status.queued, status.resumeAt], ['idle', 0, null]);
    }
  );
});
