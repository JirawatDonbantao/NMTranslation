const express = require('express');
const cors = require('cors');
const { translateText } = require('./src/services/geminiTranslate');
const { getCached, saveTranslation } = require('./src/db/translationMemory');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/hello', (req, res) => {
  res.json({ message: 'Server ทำงานแล้ว' });
});

app.post('/api/translate', async (req, res) => {
  const text = req.body?.text;
  const profile = req.body?.profile;

  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'กรุณาส่งข้อความที่จะแปล' });
  }

  try {
    const cachedTranslation = getCached(text);

    if (cachedTranslation !== null) {
      console.log('✅ ดึงจาก Cache');
      return res.json({ translation: cachedTranslation });
    }

    console.log('🔄 ยิง Gemini ใหม่');
    const translation = await translateText(text, profile);
    saveTranslation(text, translation);

    return res.json({ translation });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'แปลไม่สำเร็จ' });
  }
});

app.listen(5000, () => console.log('Server running on port 5000'));