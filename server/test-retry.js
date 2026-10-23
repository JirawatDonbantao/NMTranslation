const { withRetry } = require('./src/utils/retry');

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
const retryOn503 = (error) => error.status === 503;

async function main() {
  // เคส 1: 503 สองครั้งแล้วสำเร็จ → ต้องได้ 'ok' และถูกเรียก 3 ครั้ง
  let calls = 0;
  const result = await withRetry(
    async () => {
      calls++;
      if (calls < 3) throw httpError(503);
      return 'ok';
    },
    { delayMs: 10, shouldRetry: retryOn503 }
  );
  console.log('เคส 1:', result === 'ok' && calls === 3 ? 'ผ่าน' : 'ไม่ผ่าน', `(เรียก ${calls} ครั้ง)`);

  // เคส 2: 404 ไม่ควรลองใหม่ → โยน error ทันที เรียกแค่ครั้งเดียว
  calls = 0;
  try {
    await withRetry(
      async () => {
        calls++;
        throw httpError(404);
      },
      { delayMs: 10, shouldRetry: retryOn503 }
    );
    console.log('เคส 2: ไม่ผ่าน (ควรโยน error)');
  } catch (error) {
    console.log('เคส 2:', error.status === 404 && calls === 1 ? 'ผ่าน' : 'ไม่ผ่าน', `(เรียก ${calls} ครั้ง)`);
  }

  // เคส 3: 503 ตลอด → ลองครบ 3 ครั้งแล้วยอมแพ้
  calls = 0;
  try {
    await withRetry(
      async () => {
        calls++;
        throw httpError(503);
      },
      { delayMs: 10, shouldRetry: retryOn503 }
    );
    console.log('เคส 3: ไม่ผ่าน (ควรโยน error)');
  } catch (error) {
    console.log('เคส 3:', error.status === 503 && calls === 3 ? 'ผ่าน' : 'ไม่ผ่าน', `(เรียก ${calls} ครั้ง)`);
  }
}

main();