const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withRetry(task, { attempts = 3, delayMs = 2000, shouldRetry = () => true } = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt === attempts || !shouldRetry(error)) {
        throw error;
      }
      const wait = delayMs * 2 ** (attempt - 1);
      console.log(`⏳ ลองใหม่ครั้งที่ ${attempt}/${attempts - 1} ใน ${wait / 1000} วินาที`);
      await sleep(wait);
    }
  }
}

module.exports = { withRetry };