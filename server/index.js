const express = require('express');
const cors = require('cors');
const { translateText } = require('./src/services/geminiTranslate');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/hello', (req, res) => {
  res.json({ message: 'Server ทำงานแล้ว' });
});

app.post('/api/translate', async (req, res) => {
  const { text } = req.body;
  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'กรุณาส่งข้อความที่จะแปล' });
  }
  try {
    const translation = await translateText(text);
    res.json({ translation });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'แปลไม่สำเร็จ' });
  }
});

app.listen(5000, () => console.log('Server running on port 5000'));