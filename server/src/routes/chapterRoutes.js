// API ของตอน: เพิ่ม (หลายไฟล์/ข้อความยาว), รายการ, อ่าน, แปล, ลบ, จำตำแหน่งที่อ่าน
const express = require('express');
const chapterRepo = require('../db/chapterRepo');
const seriesRepo = require('../db/glossaryRepo');
const { translateChapter, toErrorResponse } = require('../services/translationService');
const { splitItems } = require('../utils/chapters');
const { alignParagraphs } = require('../utils/paragraphs');
const { findLeftovers } = require('../utils/postprocess');
const { streamNdjson } = require('../utils/ndjson');

const router = express.Router();

const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const MAX_ITEMS = 200;
const MAX_CHARS = 400_000;

// ---------- ตอนของเรื่อง ----------
router.get('/series/:id/chapters', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(chapterRepo.listChapters(id));
});

// body: { items: [{ text, name? }], dryRun? }
// ข้อความยาวที่มีหัว Chapter/บท/ตอน หลายหัวจะถูกตัดเป็นหลายตอน · หลายไฟล์ที่มีเลขตอนจะเรียงตามเลข
// dryRun = ดูก่อนว่าจะได้กี่ตอน (ยังไม่บันทึก) · ตอนที่ต้นฉบับซ้ำของเดิมจะถูกข้าม
router.post('/series/:id/chapters', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const items = req.body?.items;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'กรุณาส่งข้อความหรือไฟล์อย่างน้อยหนึ่งรายการ' });
  if (items.length > MAX_ITEMS) return res.status(400).json({ error: `ส่งได้ครั้งละไม่เกิน ${MAX_ITEMS} ไฟล์` });
  if (items.some((item) => typeof item?.text !== 'string' || item.text.length > MAX_CHARS)) {
    return res.status(400).json({ error: 'ข้อความต้องเป็นตัวอักษร และยาวไม่เกิน 400,000 ตัวต่อไฟล์' });
  }

  const chapters = splitItems(items);
  if (!chapters.length) return res.status(400).json({ error: 'ไม่พบเนื้อหาในข้อความที่ส่งมา' });

  if (req.body?.dryRun) {
    const existing = new Set(chapterRepo.listHashes(id));
    const seen = new Set();
    return res.json({
      chapters: chapters.map(({ title, words, number, hash }) => {
        const duplicate = existing.has(hash) || seen.has(hash);
        seen.add(hash);
        return { title, words, number, duplicate };
      }),
    });
  }
  return res.status(201).json(chapterRepo.addChapters(id, chapters));
});

// จำตำแหน่งที่อ่าน body: { chapterId, percent (0–1) } · อ่านถึง 90% = นับว่าอ่านตอนนี้แล้ว
router.put('/series/:id/progress', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const chapter = chapterRepo.getChapterRow(toId(req.body?.chapterId));
  if (!chapter || chapter.seriesId !== id) return res.status(400).json({ error: 'ไม่พบตอนนี้ในเรื่องนี้' });
  const raw = Number(req.body?.percent);
  const percent = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  seriesRepo.setLastRead(id, chapter.id, percent);
  if (percent >= 0.9) chapterRepo.markRead(chapter.id);
  return res.json({ ok: true });
});

// ---------- ตอนเดียว ----------
// คืนตอน + คำแปลที่ใช้แสดง (ฉบับแก้ถ้ามี ไม่งั้นฉบับ AI) + ย่อหน้าที่จับคู่กับต้นฉบับ + คำหลุด (คำนวณใหม่ทุกครั้ง ไม่เก็บ)
router.get('/chapters/:id', (req, res) => {
  const chapter = chapterRepo.getChapter(toId(req.params.id));
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const text = chapter.editedTranslation ?? chapter.aiTranslation;
  return res.json({
    ...chapter,
    text,
    paragraphs: text ? alignParagraphs(chapter.sourceText, text) : null,
    leftovers: text ? findLeftovers(text) : [],
  });
});

router.put('/chapters/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !chapterRepo.getChapterRow(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const title = req.body?.title !== undefined ? String(req.body.title).trim() : undefined;
  if (title === '') return res.status(400).json({ error: 'ชื่อตอนห้ามว่าง' });
  const position = req.body?.position !== undefined ? Number(req.body.position) : undefined;
  if (position !== undefined && !Number.isInteger(position)) return res.status(400).json({ error: 'ลำดับตอนต้องเป็นจำนวนเต็ม' });
  return res.json(chapterRepo.updateChapter(id, { title, position }));
});

router.delete('/chapters/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !chapterRepo.deleteChapter(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  return res.status(204).end();
});

// แปลตอน (stream แบบเดียวกับ /api/translate/stream) · ?force=1 = แปลใหม่ข้ามแคช
// event "done" มี chapter (สถานะล่าสุด) ด้วย
router.post('/chapters/:id/translate/stream', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? chapterRepo.getChapterRow(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  if (chapter.status === 'translating') return res.status(409).json({ error: 'ตอนนี้กำลังแปลอยู่' });
  const series = seriesRepo.getSeries(chapter.seriesId);

  chapterRepo.setStatus(id, 'translating');
  return streamNdjson(res, async (send, signal) => {
    try {
      const result = await translateChapter(
        { text: chapter.sourceText, profile: 'novel', series, force: req.query.force === '1' },
        (text) => send(text === null ? { type: 'restart' } : { type: 'chunk', text }),
        signal
      );
      chapterRepo.saveTranslation(id, result.translation, result.model?.id);
      return { ...result, chapter: chapterRepo.getChapter(id) };
    } catch (err) {
      if (err.code === 'ABORTED') chapterRepo.markCancelled(id);
      else chapterRepo.markFailed(id, toErrorResponse(err).error);
      throw err;
    }
  });
});

module.exports = router;
