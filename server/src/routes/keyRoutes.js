// คีย์ Gemini ของฉัน (เฟส 4.5) · คีย์เต็มไม่เคยถูกส่งกลับ เห็นแค่ 4 ตัวท้าย
const express = require('express');
const userKeys = require('../services/userKeys');
const modelClient = require('../services/modelClient');
const { isKeyInvalid } = require('../services/geminiTranslate');
const queueWorker = require('../services/queueWorker');

const router = express.Router();
const sendError = (res, error) => {
  if (!(error instanceof userKeys.KeyError)) throw error;
  return res.status(error.status).json({ error: error.message, code: error.code });
};

// ถาม Google ว่าคีย์ใช้ได้ไหม (ไม่นับโควตาการแปล) · ปิด Gemini ไว้ (test) = ข้าม
// คืน true = Google ตอบรับแล้ว · false = ไม่ได้ตรวจ (ปิด Gemini ไว้)
async function verify(key) {
  if (process.env.NMT_DISABLE_GEMINI === '1') return false;
  try {
    await modelClient.checkKey(key);
    return true;
  } catch (error) {
    if (isKeyInvalid(error)) throw new userKeys.KeyError('Google ไม่รับคีย์นี้ ตรวจว่าคัดลอกครบ และคีย์ยังไม่ถูกลบ', 'API_KEY_INVALID');
    console.error('ตรวจคีย์กับ Google ไม่ได้', error.status ?? '', String(error.message).slice(0, 120));
    throw new userKeys.KeyError('ตรวจคีย์กับ Google ไม่ได้ตอนนี้ ลองใหม่อีกครั้ง', 'KEY_CHECK_FAILED', 503);
  }
}

router.get('/keys/gemini', async (req, res) => res.json(await userKeys.keyInfo(req.user.id)));

router.put('/keys/gemini', async (req, res) => {
  if (userKeys.usesServerKey(req.user.id)) return res.status(400).json({ error: 'ในเครื่องใช้คีย์จาก server/.env (GEMINI_API_KEY)' });
  try {
    const key = userKeys.cleanKey(req.body?.key);
    const checked = await verify(key);
    const info = await userKeys.save(req.user.id, key);
    queueWorker.start(req.user.id); // คิวที่หยุดเพราะไม่มีคีย์ → ทำต่อ
    return res.json({ ...info, checked });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/keys/gemini/test', async (req, res) => {
  try {
    return res.json({ ok: true, checked: await verify(await userKeys.keyForCurrentOwner()) });
  } catch (error) {
    return sendError(res, error);
  }
});

router.delete('/keys/gemini', async (req, res) => {
  if (userKeys.usesServerKey(req.user.id)) return res.status(400).json({ error: 'ในเครื่องใช้คีย์จาก server/.env (GEMINI_API_KEY)' });
  await userKeys.remove(req.user.id);
  return res.json(await userKeys.keyInfo(req.user.id));
});

module.exports = router;
