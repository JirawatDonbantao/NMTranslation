const express = require('express');
const repo = require('../db/glossaryRepo');
const { KINDS, parseImport } = require('../services/glossary');

const router = express.Router();

const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');
const isUniqueError = (error) => error?.code === 'SQLITE_CONSTRAINT_UNIQUE';

// ตรวจข้อมูลศัพท์หนึ่งรายการ คืน { entry } หรือ { error }
function validateEntry(body, { partial = false } = {}) {
  const entry = {};
  for (const field of ['source', 'target', 'note']) {
    if (body?.[field] !== undefined) entry[field] = cleanText(body[field]);
  }
  if (body?.kind !== undefined) {
    if (!KINDS.includes(body.kind)) return { error: `kind ต้องเป็นหนึ่งใน: ${KINDS.join(', ')}` };
    entry.kind = body.kind;
  }
  if (!partial && (!entry.source || !entry.target)) return { error: 'ต้องมีทั้งคำต้นฉบับ (source) และคำแปล (target)' };
  if (partial && (entry.source === '' || entry.target === '')) return { error: 'คำต้นฉบับและคำแปลห้ามว่าง' };
  return { entry };
}

// แนวเรื่อง: array ของข้อความสั้นๆ ไม่เกิน 10 แนว · undefined = ไม่ได้ส่งมา
function validateGenres(value) {
  if (value === undefined) return { genres: undefined };
  if (!Array.isArray(value) || value.length > 10) return { error: 'แนวเรื่องต้องเป็นรายการไม่เกิน 10 แนว' };
  const genres = [...new Set(value.map(cleanText).filter(Boolean))];
  if (genres.some((g) => g.length > 30)) return { error: 'ชื่อแนวเรื่องยาวเกินไป' };
  return { genres };
}

// ---------- เรื่อง ----------
router.get('/series', (req, res) => res.json(repo.listSeries()));

router.get('/series/:id', (req, res) => {
  const series = repo.getSeries(toId(req.params.id));
  if (!series) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(series);
});

router.post('/series', (req, res) => {
  const name = cleanText(req.body?.name);
  if (!name) return res.status(400).json({ error: 'กรุณาใส่ชื่อเรื่อง' });
  const { genres, error } = validateGenres(req.body?.genres);
  if (error) return res.status(400).json({ error });
  try {
    return res.status(201).json(repo.createSeries(name, cleanText(req.body?.styleNote), genres ?? []));
  } catch (error) {
    if (isUniqueError(error)) return res.status(409).json({ error: 'มีเรื่องชื่อนี้แล้ว' });
    throw error;
  }
});

router.put('/series/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const name = req.body?.name !== undefined ? cleanText(req.body.name) : undefined;
  if (name === '') return res.status(400).json({ error: 'ชื่อเรื่องห้ามว่าง' });
  const { genres, error } = validateGenres(req.body?.genres);
  if (error) return res.status(400).json({ error });
  try {
    return res.json(repo.updateSeries(id, { name, styleNote: req.body?.styleNote, genres }));
  } catch (error) {
    if (isUniqueError(error)) return res.status(409).json({ error: 'มีเรื่องชื่อนี้แล้ว' });
    throw error;
  }
});

router.delete('/series/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !repo.deleteSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.status(204).end();
});

// ---------- ศัพท์ ----------
router.get('/series/:id/glossary', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(repo.listEntries(id));
});

router.post('/series/:id/glossary', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const { entry, error } = validateEntry(req.body);
  if (error) return res.status(400).json({ error });
  return res.status(201).json(repo.upsertEntry(id, entry));
});

// วางหลายบรรทัด "source = target | ประเภท | โน้ต" ถ้ามีบรรทัดผิดรูปแบบ จะไม่บันทึกอะไรเลย และบอกว่าผิดบรรทัดไหน
router.post('/series/:id/glossary/import', (req, res) => {
  const id = toId(req.params.id);
  if (!id || !repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  if (typeof req.body?.text !== 'string') return res.status(400).json({ error: 'กรุณาส่งข้อความ (text)' });

  const { entries, errors } = parseImport(req.body.text);
  if (errors.length) return res.status(400).json({ error: 'รูปแบบไม่ถูกต้องบางบรรทัด', details: errors });
  if (!entries.length) return res.status(400).json({ error: 'ไม่พบศัพท์ในข้อความ' });
  return res.json({ imported: repo.importEntries(id, entries) });
});

router.put('/glossary/:entryId', (req, res) => {
  const entryId = toId(req.params.entryId);
  if (!entryId || !repo.getEntry(entryId)) return res.status(404).json({ error: 'ไม่พบศัพท์นี้' });
  const { entry, error } = validateEntry(req.body, { partial: true });
  if (error) return res.status(400).json({ error });
  try {
    return res.json(repo.updateEntry(entryId, entry));
  } catch (err) {
    if (isUniqueError(err)) return res.status(409).json({ error: 'มีคำต้นฉบับนี้ในเรื่องนี้แล้ว' });
    throw err;
  }
});

router.delete('/glossary/:entryId', (req, res) => {
  const entryId = toId(req.params.entryId);
  if (!entryId || !repo.deleteEntry(entryId)) return res.status(404).json({ error: 'ไม่พบศัพท์นี้' });
  return res.status(204).end();
});

module.exports = router;
