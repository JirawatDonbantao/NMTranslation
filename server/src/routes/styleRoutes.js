// สำนวนที่เตือนของเรื่อง (แท็บ "สำนวน" ในคลังศัพท์) · 0 คำขอ ไม่แตะคำแปล
const express = require('express');
const chapterRepo = require('../db/chapterRepo');
const repo = require('../db/glossaryRepo');
const { txRoute } = require('../utils/txRoute');
const { LIMITS, SHORT, builtinOf, conflictWith, effectiveRules, putRule, validateRule } = require('../services/styleRules');
const { findStyleMatches } = require('../utils/styleCheck');
const { splitParagraphs } = require('../utils/paragraphs');

const router = express.Router();
const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const MAX_EXAMPLES = 5;
const AROUND = 18;

const seriesOf = async (req, res) => {
  const id = toId(req.params.id);
  const series = id ? await repo.getSeries(id) : null;
  if (!series) res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return series;
};

// ย่อหน้าที่แปลแล้วของทุกบท (ย่อหน้าที่ยังเป็นต้นฉบับไม่นับ)
async function translatedParagraphs(seriesId) {
  const numbers = new Map((await chapterRepo.listTranslatedSources(seriesId)).map((c) => [c.id, c.number]));
  return (await chapterRepo.listTexts(seriesId))
    .filter((c) => c.text && numbers.has(c.id))
    .map((c) => {
      const source = splitParagraphs(c.sourceText).map((p) => p.text.trim());
      const lines = splitParagraphs(c.text).map((p) => p.text.trim());
      return { id: c.id, number: numbers.get(c.id), title: c.titleTh ?? c.title, lines: lines.filter((line, i) => line !== source[i]) };
    });
}

// เจอกี่จุด กี่บท จะเตือนกี่บท + ตัวอย่าง (กระจายคนละบท)
function usageOf(rule, chapters, targets, withExamples = false) {
  const usage = { count: 0, chapters: 0, warned: 0, examples: [] };
  for (const chapter of chapters) {
    let inChapter = 0;
    for (const line of chapter.lines) {
      for (const [start, end] of findStyleMatches(line, rule, targets)) {
        inChapter += 1;
        if (withExamples && inChapter === 1 && usage.examples.length < MAX_EXAMPLES) {
          usage.examples.push({ number: chapter.number, title: chapter.title, before: line.slice(Math.max(0, start - AROUND), start), word: rule.word, after: line.slice(end, end + AROUND) });
        }
      }
    }
    usage.count += inChapter;
    if (inChapter) usage.chapters += 1;
    if (inChapter > rule.max) usage.warned += 1;
  }
  return usage;
}

async function listView(series) {
  const entries = await repo.listEntries(series.id);
  const targets = entries.map((e) => e.target);
  const chapters = await translatedParagraphs(series.id);
  return {
    limits: LIMITS,
    rules: effectiveRules(series.styleRules).map((rule) => ({ ...rule, conflict: conflictWith(rule.word, entries), usage: usageOf(rule, chapters, targets) })),
  };
}

router.get('/series/:id/style-rules', async (req, res) => {
  const series = await seriesOf(req, res);
  if (series) res.json(await listView(series));
});

// ดูก่อนบันทึก (ไม่เก็บ) · คืน error ของข้อมูลใน error เพื่อให้หน้าเว็บบอกขณะพิมพ์
router.post('/series/:id/style-rules/preview', async (req, res) => {
  const series = await seriesOf(req, res);
  if (!series) return undefined;
  const { rule, error } = validateRule(req.body);
  if (error) return res.json({ error });
  const entries = await repo.listEntries(series.id);
  const conflict = conflictWith(rule.word, entries);
  const taken = effectiveRules(series.styleRules).find((r) => r.word === rule.word) ?? null;
  return res.json({
    ...usageOf(rule, await translatedParagraphs(series.id), entries.map((e) => e.target), true),
    conflict,
    taken, // มีสำนวนนี้อยู่แล้ว
    short: [...rule.word].length < SHORT,
  });
});

// body: { word, max, hint, except, off, previous?, isNew? }
router.put('/series/:id/style-rules', txRoute(async (req, res) => {
  const series = await seriesOf(req, res);
  if (!series) return undefined;
  const previous = typeof req.body?.previous === 'string' ? req.body.previous : null;
  const result = putRule(series.styleRules, req.body, { previous, isNew: req.body?.isNew === true, entries: await repo.listEntries(series.id) });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json(await listView(await repo.setStyleRules(series.id, result.saved)));
}));

// ?word= · ของระบบ = คืนค่าเดิม · ที่เพิ่มเอง = ลบ
router.delete('/series/:id/style-rules', txRoute(async (req, res) => {
  const series = await seriesOf(req, res);
  if (!series) return undefined;
  const word = typeof req.query.word === 'string' ? req.query.word : '';
  if (!series.styleRules.some((r) => r.word === word) && !builtinOf(word)) return res.status(404).json({ error: 'ไม่พบสำนวนนี้' });
  return res.json(await listView(await repo.setStyleRules(series.id, series.styleRules.filter((r) => r.word !== word))));
}));

module.exports = router;
