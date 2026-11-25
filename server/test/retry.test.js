const test = require('node:test');
const assert = require('node:assert/strict');
const { withRetry } = require('../src/utils/retry');

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
const run = async (fn) => {
  let calls = 0;
  const result = await withRetry(
    async () => {
      calls++;
      return fn(calls);
    },
    { delayMs: 1, shouldRetry: (e) => e.status === 503 }
  ).catch((e) => e);
  return { calls, result };
};
const fail = (status) => {
  throw httpError(status);
};

test('ลองใหม่: 503 สองครั้งแล้วสำเร็จ · 404 ไม่ลอง · 503 ตลอดยอมแพ้ที่ 3', async () => {
  assert.deepEqual(await run((n) => (n < 3 ? fail(503) : 'ok')), { calls: 3, result: 'ok' });
  const notFound = await run(() => fail(404));
  assert.deepEqual([notFound.calls, notFound.result.status], [1, 404]);
  const busy = await run(() => fail(503));
  assert.deepEqual([busy.calls, busy.result.status], [3, 503]);
});
