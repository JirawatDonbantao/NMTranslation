// server สำหรับทดสอบในเบราว์เซอร์: ฐานข้อมูลในหน่วยความจำ + AI ปลอม (ไม่แตะข้อมูลจริง ไม่เรียก Gemini)
// GET /api/__mode/ok | slowstop (ตอบครึ่งทางแล้วรอ พอถูกหยุดใช้เวลา 1.5 วิ แบบ AI จริง) | slow (ตอบครบใน 3 วิ)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'fake';
delete process.env.NMT_DISABLE_GEMINI;
const { createRequire } = require('node:module');
const path = require('node:path');
const requireServer = createRequire(path.join(__dirname, '../server/index.js'));
process.chdir(path.join(__dirname, '../server'));
const app = requireServer('./index.js');
const modelClient = requireServer('./src/services/modelClient');
const express = requireServer('express');

let mode = 'ok';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const thai = (text) =>
  text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l, i) => (/^Chapter (\d+)/.test(l) ? `บทที่ ${/\d+/.exec(l)[0]}: ทดสอบ` : `คำแปลย่อหน้า ${i}`))
    .join('\n\n');

// เกลาบท (คำขอมีคู่ SRC/TH): ส่งข้อเสนอข้อแรกทันที อีกข้อตามมาใน 2.5 วิ (ดูว่าข้อเสนอขึ้นทีละข้อ + ออกจากหน้าแล้วยังทำต่อ)
const refineReply = async (onChunk) => {
  const first = '[{"index": 1, "text": "คำแปลย่อหน้า 1 ฉบับเกลา", "reason": "ชัดขึ้น"},';
  const second = ' {"index": 2, "text": "คำแปลย่อหน้า 2 ฉบับเกลา", "reason": "ลื่นขึ้น"}]';
  onChunk?.(first);
  await wait(2500);
  onChunk?.(second);
  return { text: first + second, finishReason: 'STOP', usage: {}, chunksEmitted: 2 };
};

modelClient.callModel = async ({ text, onChunk, signal }) => {
  if (/\nSRC: /.test(text)) return refineReply(onChunk);
  const full = thai(text);
  if (mode === 'slowstop') {
    const partialText = `${full.split('\n\n').slice(0, 3).join('\n\n')}\n\nครึ่ง`;
    return new Promise((_, reject) => {
      setTimeout(() => onChunk?.(partialText), 200);
      signal.addEventListener('abort', () => setTimeout(() => reject(Object.assign(new Error('aborted'), { name: 'AbortError', chunksEmitted: 1, partialText })), 1500));
    });
  }
  if (mode === 'slow') await wait(3000);
  onChunk?.(full);
  return { text: full, finishReason: 'STOP', usage: {}, chunksEmitted: 1 };
};

const outer = express();
outer.get('/api/__mode/:mode', (req, res) => {
  mode = req.params.mode;
  res.json({ mode });
});
outer.use(app);
outer.listen(Number(process.env.PORT), '127.0.0.1', () => console.log('ready'));
