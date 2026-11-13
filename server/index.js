const express = require('express');
const cors = require('cors');
const { translateText, buildSystemInstruction, contextHashFor, PROFILE_NAMES } = require('./src/services/geminiTranslate');
const { getCached, saveTranslation } = require('./src/db/translationMemory');
const { getSeries, listEntries } = require('./src/db/glossaryRepo');
const { matchEntries, findMissingTerms } = require('./src/services/glossary');
const { postprocessTranslation } = require('./src/utils/postprocess');
const glossaryRoutes = require('./src/routes/glossaryRoutes');

const app = express();

app.use(cors());
// บทยาวๆ เกินค่าเริ่มต้น 100KB ได้ (ข้อความไทย 1 ตัวอักษร = 3 ไบต์)
app.use(express.json({ limit: '2mb' }));

app.get('/api/hello', (req, res) => {
  res.json({ message: 'Server ทำงานแล้ว' });
});

app.use('/api', glossaryRoutes);

app.post('/api/translate', async (req, res) => {
  const text = req.body?.text;
  const profile = req.body?.profile ?? 'novel';
  const seriesId = req.body?.seriesId ?? null;

  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'กรุณาส่งข้อความที่จะแปล' });
  }
  if (!PROFILE_NAMES.includes(profile)) {
    return res.status(400).json({ error: 'profile ไม่ถูกต้อง' });
  }

  // ถ้าเลือกเรื่อง ดึงเฉพาะศัพท์ที่อยู่ในบทนี้ + โน้ตสไตล์ประจำเรื่อง
  let series = null;
  if (seriesId !== null) {
    series = Number.isInteger(seriesId) ? getSeries(seriesId) : null;
    if (!series) return res.status(400).json({ error: 'ไม่พบเรื่องที่เลือก' });
  }
  const glossaryEntries = series ? matchEntries(text, listEntries(series.id)) : [];
  const systemInstruction = buildSystemInstruction(profile, {
    glossaryEntries,
    styleNote: series?.styleNote ?? '',
  });
  const contextHash = contextHashFor(systemInstruction);

  // ผลลัพธ์ที่ส่งกลับเหมือนกันทั้งทางแคชและทางแปลใหม่
  const respond = (rawTranslation, fromCache) => {
    const { text: translation, leftovers } = postprocessTranslation(rawTranslation);
    return {
      translation,
      fromCache,
      leftovers,
      glossaryUsed: glossaryEntries.length,
      glossaryMissing: findMissingTerms(translation, glossaryEntries),
    };
  };

  try {
    const cachedTranslation = getCached(text, profile, contextHash);
    if (cachedTranslation !== null) {
      console.log('✅ ดึงจาก Cache');
      return res.json(respond(cachedTranslation, true));
    }

    console.log(`🔄 ยิง Gemini ใหม่ (Glossary ${glossaryEntries.length} คำ)`);
    const rawTranslation = await translateText(text, profile, { systemInstruction });
    const result = respond(rawTranslation, false);
    saveTranslation(text, profile, contextHash, result.translation);
    return res.json(result);
  } catch (error) {
    console.error(error);

    if (error.status === 503) {
      return res.status(503).json({ error: 'Gemini คนใช้เยอะ ให้ลองใหม่ในสักครู่' });
    }
    if (error.code === 'EMPTY_RESPONSE' || error.code === 'INCOMPLETE_RESPONSE') {
      return res.status(502).json({ error: 'Gemini ส่งคำแปลกลับมาไม่ครบ ลองกดแปลใหม่อีกครั้ง' });
    }

    return res.status(500).json({ error: 'แปลไม่สำเร็จ' });
  }
});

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
