const express = require('express');
const cors = require('cors');
const glossaryRoutes = require('./src/routes/glossaryRoutes');
const { validateTranslateRequest, translateChapter, toErrorResponse } = require('./src/services/translationService');
const { quotaSnapshot } = require('./src/services/quota');

const app = express();

app.use(cors());
// บทยาวๆ เกินค่าเริ่มต้น 100KB ได้ (ข้อความไทย 1 ตัวอักษร = 3 ไบต์)
app.use(express.json({ limit: '2mb' }));

app.get('/api/hello', (req, res) => {
  res.json({ message: 'Server ทำงานแล้ว' });
});

app.use('/api', glossaryRoutes);

// แปลแล้วตอบทีเดียว (ใช้กับสคริปต์/เครื่องมืออื่น)
app.post('/api/translate', async (req, res) => {
  const { input, error } = validateTranslateRequest(req.body);
  if (error) return res.status(400).json({ error });

  try {
    return res.json(await translateChapter(input));
  } catch (err) {
    console.error(err);
    const { status, error: message } = toErrorResponse(err);
    return res.status(status).json({ error: message });
  }
});

// แปลแบบทยอยส่ง: ตอบเป็น NDJSON (หนึ่งบรรทัด = หนึ่ง JSON)
//   {"type":"chunk","text":"..."}  คำแปลที่มาเพิ่ม (ยังไม่ผ่าน postprocess)
//   {"type":"done", ...ผลลัพธ์เต็ม}  จบ ใช้คำแปลในนี้แทนที่ข้อความที่ทยอยมา
//   {"type":"error","status":502,"error":"..."}  ล้มกลางทาง
app.post('/api/translate/stream', async (req, res) => {
  const { input, error } = validateTranslateRequest(req.body);
  if (error) return res.status(400).json({ error });

  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();
  const send = (event) => {
    if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };

  // ผู้ใช้กดยกเลิก/ปิดหน้า → การเชื่อมต่อปิดก่อนแปลเสร็จ → หยุดคำขอที่ส่งไป Gemini ด้วย (ไม่ปล่อยให้ทำงานต่อเปล่าๆ)
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });

  try {
    const result = await translateChapter(input, (text) => send({ type: 'chunk', text }), controller.signal);
    send({ type: 'done', ...result });
  } catch (err) {
    if (err.code === 'ABORTED') console.log('⏹️ ผู้ใช้ยกเลิกการแปล');
    else console.error(err);
    send({ type: 'error', ...toErrorResponse(err) });
  }
  return res.end();
});

// สรุปโควตาของแต่ละโมเดล (ป้ายโควตาในหน้าเว็บ)
app.get('/api/quota', (req, res) => res.json(quotaSnapshot()));

// error ที่ไม่ได้ดักไว้ในแต่ละ route ให้ตอบเป็น JSON แทนหน้า HTML ของ Express
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'ข้อความยาวเกินไป' });
  return res.status(500).json({ error: 'เกิดข้อผิดพลาดใน server' });
});

// รันตรงๆ (node index.js) ค่อยเปิดพอร์ต ส่วนตอน test จะ require ไปเปิดพอร์ตเอง
if (require.main === module) {
  app.listen(5000, () => console.log('Server running on port 5000'));
}

module.exports = app;
