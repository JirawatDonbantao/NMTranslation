// การสลับโมเดลสำรอง + สมุดบันทึกคำขอ + สรุปโควตา (offline: แทนตัวเรียกโมเดลด้วยตัวปลอม ไม่ออกเน็ต)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.GEMINI_MODELS = 'gemini-3.6-flash,gemini-3.8-flash,gemini-4-hydrogen';

const test = require('node:test');
const assert = require('node:assert/strict');
const sql = require('./sql');
const modelClient = require('../src/services/modelClient');
const gemini = require('../src/services/geminiTranslate');
const usageRepo = require('../src/db/usageRepo');
const { quotaSnapshot } = require('../src/services/quota');

const original = modelClient.callModel;
const httpError = (status, message) => Object.assign(new Error(message), { status });
const ok = (text = 'คำแปล') => ({ text, finishReason: 'STOP', usage: { promptTokenCount: 10, candidatesTokenCount: 20 } });

// กำหนดพฤติกรรมของแต่ละโมเดล: ฟังก์ชันที่คืนผลหรือโยน error · บันทึกลำดับโมเดลที่ถูกเรียก
function fakeModels(behaviour) {
  const called = [];
  modelClient.callModel = async (args) => {
    called.push(args.model.id);
    const run = behaviour[args.model.id];
    if (!run) throw new Error(`ไม่ได้กำหนดพฤติกรรมของ ${args.model.id}`);
    return run(args);
  };
  return called;
}

test.beforeEach(async () => {
  await sql.exec('DELETE FROM api_usage; DELETE FROM model_state;');
  gemini.resetBusy();
});
test.after(() => {
  modelClient.callModel = original;
});

test('โมเดลหลักโควตารายวันหมด (429) → ใช้ตัวสำรอง และจำไว้ว่าตัวหลักหมดจนถึงเวลาที่ Google บอก', async () => {
  const called = fakeModels({
    'gemini-3.6-flash': () => {
      throw httpError(429, 'Generate content requests per day limit exceeded on Free Tier. Please retry in 1h30m0s.');
    },
    'gemini-3.8-flash': () => ok('แปลด้วยตัวสำรอง'),
  });
  let used = null;
  const text = await gemini.translateText('Hello', 'novel', { onModel: (m) => (used = m) });
  assert.equal(text, 'แปลด้วยตัวสำรอง');
  assert.deepEqual(called, ['gemini-3.6-flash', 'gemini-3.8-flash']);
  assert.deepEqual(used, { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', fallback: true });

  const until = await usageRepo.exhaustedUntil('gemini-3.6-flash');
  assert.ok(Math.abs(until - (Date.now() + 90 * 60_000)) < 5_000);
  // บันทึกทั้งคำขอที่ล้มและที่สำเร็จ (Google นับทั้งคู่)
  assert.equal(await usageRepo.countToday('gemini-3.6-flash'), 1);
  assert.equal(await usageRepo.countToday('gemini-3.8-flash'), 1);

  // ครั้งต่อไป ไม่ยิงตัวหลักซ้ำเลย (ไม่เสียโควตาเปล่า)
  called.length = 0;
  await gemini.translateText('Again', 'novel');
  assert.deepEqual(called, ['gemini-3.8-flash']);
});

test('503 / ถูกบล็อกก่อนมีข้อความ → ลองตัวถัดไป · ไม่จดว่าโควตาหมด', async () => {
  const called = fakeModels({
    'gemini-3.6-flash': () => {
      throw httpError(503, 'The model is overloaded');
    },
    'gemini-3.8-flash': () => ({ text: '', finishReason: 'PROHIBITED_CONTENT' }),
    'gemini-4-hydrogen': () => ok('ตัวที่สามแปลได้'),
  });
  assert.equal(await gemini.translateText('Hi', 'novel'), 'ตัวที่สามแปลได้');
  assert.deepEqual(called, ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen']);
  assert.equal(await usageRepo.exhaustedUntil('gemini-3.6-flash'), null);
});

test('ล้มหลังจากมีคำแปลออกจอแล้ว → ไม่สลับโมเดล (คำแปลจะซ้ำ) โยน error ออกไป', async () => {
  const called = fakeModels({
    'gemini-3.6-flash': ({ onChunk }) => {
      onChunk('ครึ่งแรก');
      throw Object.assign(new Error('Incomplete JSON segment at the end'), { chunksEmitted: 1 });
    },
    'gemini-3.8-flash': () => ok(),
  });
  await assert.rejects(gemini.translateText('Hi', 'novel', { onChunk: () => {} }), /Incomplete JSON/);
  assert.deepEqual(called, ['gemini-3.6-flash']);
});

test('คิวแปล (hiddenStream): การเชื่อมต่อขาดกลางทาง → เริ่มใหม่กับโมเดลถัดไปได้ เพราะไม่มีใครเห็นข้อความระหว่างทาง', async () => {
  const called = fakeModels({
    'gemini-3.6-flash': ({ onChunk }) => {
      onChunk('ครึ่งแรก');
      throw Object.assign(new Error('fetch failed'), { chunksEmitted: 1 });
    },
    'gemini-3.8-flash': () => ok('ฉบับเต็ม'),
  });
  const text = await gemini.translateText('Hi', 'novel', { onChunk: () => {}, hiddenStream: true });
  assert.equal(text, 'ฉบับเต็ม');
  assert.deepEqual(called, ['gemini-3.6-flash', 'gemini-3.8-flash']);
});

test('โมเดลรับงานแล้วเงียบ (ไม่มีข้อความแรกตามเวลา) → ตัดแล้วลองตัวถัดไป · บอกผู้ใช้ว่าเปลี่ยนเพราะอะไร', async () => {
  process.env.NMT_FIRST_CHUNK_MS = '50';
  try {
    const called = fakeModels({
      // ค้างไปเรื่อยๆ จนกว่าจะถูกยกเลิก (แบบ 3.8 Flash ที่เงียบ 279 วิ)
      'gemini-3.6-flash': ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
      'gemini-3.8-flash': ({ onChunk }) => {
        onChunk('ฉบับเต็ม');
        return { ...ok('ฉบับเต็ม'), chunksEmitted: 1 };
      },
    });
    const attempts = [];
    const text = await gemini.translateText('Hi', 'novel', { onChunk: () => {}, onAttempt: (a) => attempts.push(a) });
    assert.equal(text, 'ฉบับเต็ม');
    assert.deepEqual(called, ['gemini-3.6-flash', 'gemini-3.8-flash']);
    assert.equal(attempts[0].previous, null);
    assert.deepEqual(attempts[1].previous, { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', reason: 'timeout' });
    assert.equal(await usageRepo.exhaustedUntil('gemini-3.6-flash'), null);
  } finally {
    delete process.env.NMT_FIRST_CHUNK_MS;
  }
});

test('ตัวตั้งเวลาเลิกนับเมื่อข้อความแรกมาแล้ว (คำตอบยาวไม่ถูกตัด)', async () => {
  process.env.NMT_FIRST_CHUNK_MS = '30';
  try {
    fakeModels({
      'gemini-3.6-flash': async ({ onChunk }) => {
        onChunk('เริ่ม');
        await new Promise((r) => setTimeout(r, 80));
        onChunk('จบ');
        return { ...ok('เริ่มจบ'), chunksEmitted: 2 };
      },
    });
    assert.equal(await gemini.translateText('Hi', 'novel', { onChunk: () => {} }), 'เริ่มจบ');
  } finally {
    delete process.env.NMT_FIRST_CHUNK_MS;
  }
});

test('ยกเลิกระหว่างรอข้อความแรก → ABORTED (ไม่นับเป็นหมดเวลา)', async () => {
  const controller = new AbortController();
  const called = fakeModels({
    'gemini-3.6-flash': ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        setTimeout(() => controller.abort(), 10);
      }),
    'gemini-3.8-flash': () => ok(),
  });
  const error = await gemini.translateText('Hi', 'novel', { onChunk: () => {}, signal: controller.signal }).catch((e) => e);
  assert.equal(error.code, 'ABORTED');
  assert.deepEqual(called, ['gemini-3.6-flash']);
});

test('ถูกบล็อกกลางคำตอบ (PROHIBITED_CONTENT หลังมีข้อความออกจอ) → ล้างจอแล้วเริ่มใหม่กับโมเดลถัดไป', async () => {
  const called = fakeModels({
    'gemini-3.6-flash': ({ onChunk }) => {
      onChunk('ครึ่งแรก');
      return { text: 'ครึ่งแรก', finishReason: 'PROHIBITED_CONTENT', chunksEmitted: 1 };
    },
    'gemini-3.8-flash': ({ onChunk }) => {
      onChunk('ฉบับเต็ม');
      return { ...ok('ฉบับเต็ม'), chunksEmitted: 1 };
    },
  });
  const events = [];
  let used = null;
  const text = await gemini.translateText('Hi', 'novel', {
    onChunk: (piece) => events.push(piece),
    onRestart: () => events.push('<restart>'),
    onModel: (m) => (used = m),
  });
  assert.equal(text, 'ฉบับเต็ม');
  assert.deepEqual(called, ['gemini-3.6-flash', 'gemini-3.8-flash']);
  assert.deepEqual(events, ['ครึ่งแรก', '<restart>', 'ฉบับเต็ม']);
  assert.equal(used.id, 'gemini-3.8-flash');
  assert.equal(await usageRepo.exhaustedUntil('gemini-3.6-flash'), null);
});

test('ถูกบล็อกกลางคำตอบทุกโมเดล → INCOMPLETE_RESPONSE', async () => {
  const blocked = () => ({ text: 'บางส่วน', finishReason: 'PROHIBITED_CONTENT', chunksEmitted: 1 });
  fakeModels({ 'gemini-3.6-flash': blocked, 'gemini-3.8-flash': blocked, 'gemini-4-hydrogen': blocked });
  await assert.rejects(gemini.translateText('Hi', 'novel', { onChunk: () => {} }), (err) => {
    assert.equal(err.code, 'INCOMPLETE_RESPONSE');
    assert.equal(err.finishReason, 'PROHIBITED_CONTENT');
    return true;
  });
});

test('ทุกโมเดลโควตาหมด → ALL_EXHAUSTED พร้อมเวลาที่ใช้ได้อีกครั้ง', async () => {
  const daily = () => {
    throw httpError(429, 'requests per day limit exceeded. Please retry in 2h0m0s.');
  };
  fakeModels({ 'gemini-3.6-flash': daily, 'gemini-3.8-flash': daily, 'gemini-4-hydrogen': daily });
  const error = await gemini.translateText('Hi', 'novel').catch((e) => e);
  assert.equal(error.code, 'ALL_EXHAUSTED');
  assert.equal(error.status, 429);
  assert.ok(error.resetAt > Date.now());

  // ครั้งต่อไปไม่ยิงใครเลย
  const called = fakeModels({});
  const again = await gemini.translateText('Hi', 'novel').catch((e) => e);
  assert.equal(again.code, 'ALL_EXHAUSTED');
  assert.deepEqual(called, []);
});

test('ใช้ครบลิมิตรายวันตามสมุดบันทึกแล้ว → ข้ามโมเดลนั้นโดยไม่ต้องยิง', async () => {
  for (let i = 0; i < 20; i++) await usageRepo.recordCall({ model: 'gemini-3.6-flash', ok: true });
  const called = fakeModels({ 'gemini-3.8-flash': () => ok() });
  await gemini.translateText('Hi', 'novel');
  assert.deepEqual(called, ['gemini-3.8-flash']);
});

test('กดยกเลิก → ABORTED และไม่ลองโมเดลถัดไป', async () => {
  const controller = new AbortController();
  const called = fakeModels({
    'gemini-3.6-flash': () => {
      controller.abort();
      throw Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
    },
    'gemini-3.8-flash': () => ok(),
  });
  const error = await gemini.translateText('Hi', 'novel', { signal: controller.signal }).catch((e) => e);
  assert.equal(error.code, 'ABORTED');
  assert.deepEqual(called, ['gemini-3.6-flash']);
});

test('อ่านเวลาที่ Google ให้รอได้ทั้งสองแบบ', async () => {
  assert.equal(gemini.retryDelayMs({ message: 'Please retry in 5h32m16.5s.' }), (5 * 3600 + 32 * 60 + 16.5) * 1000);
  assert.equal(gemini.retryDelayMs({ message: '..."retryDelay":"19936s"...' }), 19_936_000);
  assert.equal(gemini.retryDelayMs({ message: 'no hint' }), null);
});

test('สรุปโควตา: นับที่ใช้วันนี้ ตัวที่หมดเหลือ 0 และรวมเฉพาะโมเดลในลำดับใช้งาน', async () => {
  await usageRepo.recordCall({ model: 'gemini-3.6-flash', ok: true });
  await usageRepo.recordCall({ model: 'gemini-3.6-flash', ok: false, status: 503 });
  await usageRepo.markExhausted('gemini-3.8-flash', Date.now() + 60_000);
  const snapshot = await quotaSnapshot();
  const byId = Object.fromEntries(snapshot.models.map((m) => [m.id, m]));
  assert.deepEqual([byId['gemini-3.6-flash'].used, byId['gemini-3.6-flash'].remaining], [2, 18]);
  assert.equal(byId['gemini-3.8-flash'].remaining, 0);
  assert.equal(byId['gemini-3.5-flash-lite'].inChain, false);
  assert.equal(snapshot.remainingInChain, 18 + 0 + 20);
  assert.equal(snapshot.limitInChain, 60);
  assert.ok(snapshot.resetAt > Date.now());
});

test('โมเดลตอบ 503 → พักไว้ คำขอถัดไปข้ามตัวนั้นโดยไม่ต้องยิง (ไม่เสียเวลา/โควตาซ้ำ)', async () => {
  let calls = fakeModels({
    'gemini-3.6-flash': () => {
      throw httpError(503, 'The model is overloaded');
    },
    'gemini-3.8-flash': () => ok('ตัวสำรองแปลได้'),
    'gemini-4-hydrogen': () => ok('ไม่ควรถึง'),
  });
  await gemini.translateText('Hi', 'novel');
  assert.deepEqual(calls, ['gemini-3.6-flash', 'gemini-3.8-flash']);
  const skipped = (await gemini.availableModels()).skipped;
  assert.deepEqual(skipped.map((s) => [s.model.id, s.reason]), [['gemini-3.6-flash', 'busy']]);
  assert.ok(skipped[0].until > Date.now() + 9 * 60_000);

  calls = fakeModels({ 'gemini-3.8-flash': () => ok('รอบสอง') });
  assert.equal(await gemini.translateText('Hello again', 'novel'), 'รอบสอง');
  assert.deepEqual(calls, ['gemini-3.8-flash']);
});

test('เงียบจนหมดเวลา → พักโมเดลนั้นไว้เหมือนกัน', async () => {
  process.env.NMT_FIRST_CHUNK_MS = '30';
  try {
    fakeModels({
      'gemini-3.6-flash': ({ signal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
      'gemini-3.8-flash': ({ onChunk }) => {
        onChunk('ได้');
        return ok('ได้');
      },
    });
    await gemini.translateText('Hi', 'novel', { onChunk: () => {} });
    assert.deepEqual((await gemini.availableModels()).skipped.map((s) => s.reason), ['busy']);
  } finally {
    delete process.env.NMT_FIRST_CHUNK_MS;
  }
});

test('ทุกโมเดลที่เหลือถูกพัก → ALL_BUSY พร้อมเวลาที่ลองได้ ไม่ยิงคำขอเลย', async () => {
  fakeModels({
    'gemini-3.6-flash': () => {
      throw httpError(503, 'overloaded');
    },
    'gemini-3.8-flash': () => {
      throw httpError(500, 'internal');
    },
    'gemini-4-hydrogen': () => {
      throw httpError(503, 'overloaded');
    },
  });
  await assert.rejects(gemini.translateText('Hi', 'novel'), (e) => e.status === 503 && e.code !== 'ALL_BUSY');
  const calls = fakeModels({});
  await assert.rejects(gemini.translateText('Hi again', 'novel'), (e) => e.code === 'ALL_BUSY' && e.busyUntil > Date.now());
  assert.deepEqual(calls, []);
  const { toErrorResponse } = require('../src/services/translationService');
  assert.match(toErrorResponse({ code: 'ALL_BUSY', status: 503, busyUntil: Date.now() + 5 * 60_000 }).error, /5 นาที/);
});

test('error เครือข่ายฝั่งเรา (fetch failed) ไม่พักโมเดล', async () => {
  fakeModels({
    'gemini-3.6-flash': () => {
      throw new Error('fetch failed');
    },
    'gemini-3.8-flash': () => ok('ได้'),
  });
  await gemini.translateText('Hi', 'novel');
  assert.deepEqual((await gemini.availableModels()).skipped, []);
});

test('ส่งค่าปิดตัวกรอง 4 หมวดที่ปรับได้ไปกับทุกคำขอ', async () => {
  const { SAFETY_SETTINGS } = modelClient;
  assert.equal(SAFETY_SETTINGS.length, 4);
  assert.ok(SAFETY_SETTINGS.every((s) => s.threshold === 'BLOCK_NONE'));
});

// 4.9: วัดก่อนปรับ — log บอกเวลาจนข้อความแรกขึ้น และเวลารวม (ใช้ตัดสินว่ารอโมเดลเงียบ 45 วิ นานไปไหม)
test('log คำขอที่สำเร็จบอกวินาทีจนข้อความแรก และวินาทีรวม', async () => {
  fakeModels({
    'gemini-3.6-flash': async ({ onChunk }) => {
      await new Promise((r) => setTimeout(r, 120));
      onChunk?.('คำ');
      await new Promise((r) => setTimeout(r, 400));
      return ok('คำแปล');
    },
  });
  const lines = [];
  const log = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    await gemini.translateText('Hello.', 'novel', { onChunk: () => {} });
  } finally {
    console.log = log;
  }
  const line = lines.find((l) => l.startsWith('🧠'));
  const [, first, total] = line.match(/ข้อความแรก (\d+\.\d) วิ · รวม (\d+\.\d) วิ/).map(Number);
  assert.ok(first >= 0.1 && first < 10, line);
  assert.ok(total - first > 0.25 && total < 10, line);
});
