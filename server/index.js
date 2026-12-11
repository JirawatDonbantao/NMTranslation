const express = require('express');
const cors = require('cors');
const glossaryRoutes = require('./src/routes/glossaryRoutes');
const chapterRoutes = require('./src/routes/chapterRoutes');
const { validateTranslateRequest, translateChapter, toErrorResponse } = require('./src/services/translationService');
const { quotaSnapshot } = require('./src/services/quota');
const chapterRepo = require('./src/db/chapterRepo');
const { chapterInfoOf, hashSource, countWords } = require('./src/utils/chapters');
const db = require('./src/db/client');
const { originAllowed, sameSite } = require('./src/middleware/sameSite');
const { streamNdjson } = require('./src/utils/ndjson');
const { requireUser, configProblem } = require('./src/middleware/requireUser');
const { ownership } = require('./src/middleware/ownership');
const { rateLimiter, authFailureLimiter, spaceLimiter, trustProxy } = require('./src/middleware/limits');
const { securityHeaders } = require('./src/middleware/securityHeaders');
const { jsonBody } = require('./src/middleware/bodyLimits');
const { accountGuards } = require('./src/middleware/accountGuards');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', trustProxy()); // IP จริงหลังตัวกลางของ Render (นับบัตรไม่ผ่านต่อ IP)
app.use(securityHeaders);

// เช็กว่า server ตื่นและฐานข้อมูลตอบ (ใช้ตอน deploy) ไม่บอกข้อมูลอื่น จึงไม่ต้องผ่านตัวกันเว็บอื่น
app.get('/api/health', async (req, res) => {
  try {
    await db.get('SELECT 1 AS ok');
    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(503).json({ ok: false });
  }
});

app.use(sameSite);
app.use(cors({ exposedHeaders: ['X-NMT-Unknown'], origin: (origin, done) => done(null, !origin || originAllowed(origin)) }));
// บัตรผ่าน (เฟส 4.4): บนเว็บทุกคำขอต้อง login และเป็นสมาชิก · ในเครื่อง = ผู้ใช้ local
app.use('/api', authFailureLimiter); // IP ที่บัตรไม่ผ่านบ่อย (4.6)
app.use('/api', requireUser);
app.use('/api', rateLimiter); // ต่อบัญชี (4.6)
// กันข้ามบัญชี (4.6): ของในที่อยู่ (/series/:id, /chapters/:id, …) ต้องเป็นของบัญชีนี้ ไม่งั้น 404
app.use('/api', ownership);
app.use('/api', accountGuards); // บัญชีที่รอลบ / เรื่องที่ถูกระงับ: อ่านได้ แก้ไม่ได้ (4.7)
app.use('/api', spaceLimiter); // พื้นที่ต่อสมาชิก (4.6)
// อ่านข้อมูลที่ส่งมา *หลัง* ผ่านด่านบัตร/เจ้าของ/พื้นที่ (คนไม่มีบัตรส่งก้อนใหญ่มาก็ไม่ถูกอ่าน)
// ขนาดตามชนิดเส้นทาง: เพิ่มตอน 32 MB · ข้อความทั้งตอน/รูป 4 MB · ที่เหลือ 1 MB (middleware/bodyLimits.js)
app.use(jsonBody);
app.use('/api', require('./src/routes/authRoutes'));
app.use('/api', require('./src/routes/keyRoutes'));

app.use('/api', glossaryRoutes);
app.use('/api', chapterRoutes);
app.use('/api', require('./src/routes/styleRoutes'));

// แปลด่วนจากหน้า "แปล" ที่เลือกเรื่องไว้ → เก็บเป็นตอนของเรื่องนั้นให้ด้วย (ต้นฉบับซ้ำ = อัปเดตตอนเดิม)
async function saveAsChapter(input, result) {
  if (!input.series) return null;
  const chapterId = await chapterRepo.ensureChapter(input.series.id, {
    ...chapterInfoOf(input.text), // ชื่อ + เลขบท (ไม่มีเลข = ตอนนำ) เรียงตามบทถูก
    text: input.text.replace(/\r\n?/g, '\n').trim(),
    hash: hashSource(input.text),
    words: countWords(input.text),
  });
  if (chapterId) {
    await chapterRepo.saveTranslation(chapterId, result.translation, result.model?.id);
    await chapterRepo.saveSummary(chapterId, result.summary);
  }
  return chapterId;
}

// แปลแล้วตอบทีเดียว (ใช้กับสคริปต์/เครื่องมืออื่น)
app.post('/api/translate', async (req, res) => {
  const { input, error } = await validateTranslateRequest(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const result = await translateChapter(input);
    return res.json({ ...result, chapterId: await saveAsChapter(input, result) });
  } catch (err) {
    console.error(err);
    const { status, error: message } = toErrorResponse(err);
    return res.status(status).json({ error: message });
  }
});

// แปลแบบทยอยส่ง (NDJSON ดูรายละเอียดใน src/utils/ndjson.js)
app.post('/api/translate/stream', async (req, res) => {
  const { input, error } = await validateTranslateRequest(req.body);
  if (error) return res.status(400).json({ error });

  return streamNdjson(res, async (send, signal) => {
    const result = await translateChapter(input, (text) => send(text === null ? { type: 'restart' } : { type: 'chunk', text }), signal, send);
    return { ...result, chapterId: await saveAsChapter(input, result) };
  }, { seriesId: input.series?.id });
});

// สรุปโควตาของแต่ละโมเดล (ป้ายโควตาในหน้าเว็บ)
app.get('/api/quota', async (req, res) => res.json(await quotaSnapshot()));

// ฟีเจอร์ที่เปิดด้วย env (หน้าเว็บซ่อนปุ่มที่ปิดไว้)
app.get('/api/features', (req, res) => res.json({ linkImport: require('./src/services/linkImport').linkImportEnabled(req.user) }));

// error ที่ไม่ได้ดักไว้ในแต่ละ route ให้ตอบเป็น JSON แทนหน้า HTML ของ Express
app.use((error, req, res, next) => {
  // ข้อมูลใหญ่เกิน / JSON เสีย = ฝั่งผู้ส่งผิด จดบรรทัดเดียวพอ (เดิมพิมพ์ทั้ง stack ทุกครั้ง)
  if (['entity.too.large', 'entity.parse.failed'].includes(error.type)) console.warn(`⚠️ ${req.method} ${req.path}: ${error.type} (${error.length ?? '?'} ไบต์)`);
  else console.error(error);
  if (res.headersSent) return next(error);
  if (error.type === 'entity.too.large') {
    const mb = Math.round((error.limit / 1024 / 1024) * 10) / 10;
    return res.status(413).json({ error: `ข้อมูลที่ส่งมาใหญ่เกินไป (ส่วนนี้รับได้ไม่เกิน ${mb} MB)`, code: 'BODY_TOO_LARGE' });
  }
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'ข้อมูลที่ส่งมาไม่ใช่ JSON ที่ถูกต้อง' });
  return res.status(500).json({ error: 'เกิดข้อผิดพลาดใน server' });
});

// รันตรงๆ (node index.js) ค่อยเปิดพอร์ต ส่วนตอน test จะ require ไปเปิดพอร์ตเอง
// เปิดทุกการ์ดเครือข่าย (มือถือในวง Wi-Fi เดียวกันเรียกผ่านหน้าเว็บที่ Vite proxy มาได้)
if (require.main === module) {
  // บนเว็บแต่ไม่ได้ตั้งระบบล็อกอิน = ไม่ยอมเปิด (กันเผลอเปิดข้อมูลโล่ง)
  const problem = configProblem();
  if (problem) {
    console.error(`ไม่เปิด server: ${problem}`);
    process.exit(1);
  }
  const port = Number(process.env.PORT) || 5000;
  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
    require('./src/services/queueWorker').start(); // มีคิวค้างจากรอบก่อน → ทำต่อ
    // ถังขยะ: ตอนที่ลบเกิน 30 วันลบจริง ตอนเปิดและทุกวัน
    // บัญชีที่ขอลบครบ 7 วันแล้ว ลบจริง (4.7) ตอนเปิดและทุกวันเหมือนกัน
    const { purgeDue } = require('./src/services/accountCleanup');
    const purge = async () => {
      await chapterRepo.purgeExpired().catch((error) => console.error('ล้างถังขยะไม่สำเร็จ', error));
      await purgeDue().catch((error) => console.error('ลบบัญชีที่ครบกำหนดไม่สำเร็จ', error));
    };
    purge(); // ไม่รอ: ทำเบื้องหลัง ดัก error แล้ว
    setInterval(purge, 86_400_000).unref();
  });
}

module.exports = app;
