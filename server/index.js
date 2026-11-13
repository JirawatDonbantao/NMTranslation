const express = require('express');
const cors = require('cors');
const { translateText, PROFILE_NAMES } = require('./src/services/geminiTranslate');
const { getCached, saveTranslation } = require('./src/db/translationMemory');
const { postprocessTranslation } = require('./src/utils/postprocess');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/hello', (req, res) => {
  res.json({ message: 'Server ทำงานแล้ว' });
});

app.post('/api/translate', async (req, res) => {
  const text = req.body?.text;
  const profile = req.body?.profile ?? 'novel';

  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'กรุณาส่งข้อความที่จะแปล' });
  }

  if (!PROFILE_NAMES.includes(profile)) {
    return res.status(400).json({ error: 'profile ไม่ถูกต้อง' });
  }

  try {
    const cachedTranslation = getCached(text, profile);

    if (cachedTranslation !== null) {
      console.log('✅ ดึงจาก Cache');
      // ผ่าน postprocess ด้วย เพราะแคชเก่าบันทึกไว้ก่อนมีขั้นตอนนี้
      const { text: translation, leftovers } = postprocessTranslation(cachedTranslation);
      return res.json({ translation, fromCache: true, leftovers });
    }

    console.log('🔄 ยิง Gemini ใหม่');
    const rawTranslation = await translateText(text, profile);
    const { text: translation, leftovers } = postprocessTranslation(rawTranslation);
    saveTranslation(text, profile, translation);

    return res.json({ translation, fromCache: false, leftovers });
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

app.listen(5000, () => console.log('Server running on port 5000'));