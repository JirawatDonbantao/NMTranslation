// API ของตอน: เพิ่ม (หลายไฟล์/ข้อความยาว), รายการ, อ่าน, แปล, ลบ, จำตำแหน่งที่อ่าน
const express = require('express');
const chapterRepo = require('../db/chapterRepo');
const seriesRepo = require('../db/glossaryRepo');
const { translateChapter, toErrorResponse } = require('../services/translationService');
const { isThaiText, splitItems } = require('../utils/chapters');
const { splitParagraphs } = require('../utils/paragraphs');
const { alignForView } = require('../utils/paragraphAlign');
const { mapLines } = require('../utils/lineDiff');
const { toBookChapter } = require('../utils/book');
const { countUnknown, writeBookPdf } = require('../services/bookPdf');
const flagRepo = require('../db/flagRepo');
const { findLeftovers } = require('../utils/postprocess');
const { findAvoidHits } = require('../services/glossary');
const { findStyleHits, findTypoHits } = require('../utils/styleCheck');
const { activeRules } = require('../services/styleRules');
const { findIssues } = require('../utils/issues');
const { entriesAt } = require('../services/characterProfile');
const { findMixedHits, findPronounHits } = require('../utils/pronounCheck');
const { streamNdjson } = require('../utils/ndjson');
const { protectedTerms, replaceInText, PRIVATE_USE } = require('../utils/replace');
const activeJobs = require('../services/activeJobs');
const queueWorker = require('../services/queueWorker');
const { txRoute } = require('../utils/txRoute');
const { MODELS } = require('../config/models');
const { refineChapter } = require('../services/refine');
const { MAX_PEOPLE, surveyCandidates, surveyCharacters } = require('../services/characterSurvey');
const linkImport = require('../services/linkImport');
const { suggestParagraph } = require('../services/paragraphSuggest');
const { findChapterTerms } = require('../services/chapterTerms');

const router = express.Router();

// โมเดลที่จะใช้: query (auto/ไม่ส่ง/id) → โมเดลประจำเรื่อง → อัตโนมัติ (null) · ไม่รู้จัก = false
function pickModel(query, series) {
  if (query === 'auto') return null;
  const id = query || series?.modelPref || '';
  if (!id) return null;
  return MODELS[id] ? id : false;
}

const { toId } = require('../utils/errors');
const MAX_ITEMS = 1000; // EPUB/ZIP ทั้งเล่ม (ทั้งคำขอยังไม่เกิน 10 MB)
const MAX_CHARS = 400_000; // ต่อตอน
const MAX_ITEM_CHARS = 8_000_000; // ต่อไฟล์ (ทั้งเล่ม ตัดเป็นตอนก่อนบันทึก)

// ---------- ตอนของเรื่อง ----------
router.get('/series/:id/chapters', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await chapterRepo.listChapters(id));
});

// body: { items: [{ text, name? }], dryRun? }
// ข้อความยาวที่มีหัว Chapter/บท/ตอน หลายหัวจะถูกตัดเป็นหลายตอน · หลายไฟล์ที่มีเลขตอนจะเรียงตามเลข
// dryRun = ดูก่อนว่าจะได้กี่ตอน (ยังไม่บันทึก) · ตอนที่ต้นฉบับซ้ำของเดิมจะถูกข้าม
router.post('/series/:id/chapters', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const items = req.body?.items;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'กรุณาส่งข้อความหรือไฟล์อย่างน้อยหนึ่งรายการ' });
  if (items.length > MAX_ITEMS) return res.status(400).json({ error: `ส่งได้ครั้งละไม่เกิน ${MAX_ITEMS} ไฟล์` });
  if (items.some((item) => typeof item?.text !== 'string' || item.text.length > MAX_ITEM_CHARS)) {
    return res.status(400).json({ error: 'ข้อความต้องเป็นตัวอักษร และยาวไม่เกิน 8,000,000 ตัวต่อไฟล์' });
  }

  const all = splitItems(items);
  if (!all.length) return res.status(400).json({ error: 'ไม่พบเนื้อหาในข้อความที่ส่งมา' });
  const tooLong = all.find((c) => c.text.length > MAX_CHARS);
  if (tooLong) {
    return res.status(400).json({ error: `“${tooLong.title.slice(0, 60)}” ยาวเกิน 400,000 ตัวอักษร ระบบหาหัวตอน (เช่น Chapter 1) ไม่เจอ แบ่งไฟล์ก่อน` });
  }

  // เฟส 3.7: skipSameNumber = ข้ามตอนที่เลขบทซ้ำกับที่มีในเรื่องแล้ว (ข้อความจากเว็บ/ลิงก์ต่างจากไฟล์เดิมนิดหน่อย hash จึงไม่ซ้ำ)
  // หน้าเพิ่มตอนส่งมาเสมอ · API เดิมที่ไม่ส่ง = ทำงานแบบเดิม (ซ้ำเฉพาะเนื้อหาตรงกันทุกตัว)
  const numbers = req.body?.skipSameNumber ? new Set(await chapterRepo.listNumbers(id)) : new Set();
  const sameNumber = (c) => c.number !== null && c.number !== undefined && numbers.has(c.number);

  if (req.body?.dryRun) {
    const existing = new Set(await chapterRepo.listHashes(id));
    const trashed = new Set(await chapterRepo.listTrashHashes(id));
    const seen = new Set();
    return res.json({
      chapters: all.map(({ title, text, words, number, hash }) => {
        const exists = sameNumber({ number });
        const duplicate = exists || existing.has(hash) || seen.has(hash);
        seen.add(hash);
        return { title, words, number, duplicate, sameNumber: exists, inTrash: !exists && trashed.has(hash), thai: isThaiText(text) };
      }),
    });
  }
  const chapters = all.filter((c) => !sameNumber(c));
  if (!chapters.length) return res.status(200).json({ added: [], duplicates: all.map((c) => ({ title: c.title, existingId: null })) });
  return res.status(201).json(await chapterRepo.addChapters(id, chapters));
});

// จำตำแหน่งที่อ่าน body: { chapterId, percent (0–1) } · อ่านถึง 90% = นับว่าอ่านตอนนี้แล้ว
// เฟส 3.7 ก้อน C: ดึงเนื้อหาจากลิงก์ → คืนข้อความ (ยังไม่บันทึก) ให้หน้าเว็บส่งต่อเข้า POST /series/:id/chapters เหมือนวางข้อความ
// ใช้ได้เมื่อเปิด NMT_LINK_IMPORT=1 และเรื่องตั้งสิทธิ์เป็น "ส่วนตัว" เท่านั้น · บนเว็บเฉพาะแอดมิน
router.post('/series/:id/links/fetch', async (req, res) => {
  const id = toId(req.params.id);
  const series = id ? await seriesRepo.getSeries(id) : null;
  if (!series) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  if (!linkImport.linkImportEnabled(req.user)) {
    return res.status(403).json({ error: 'การดึงตอนจากลิงก์ปิดอยู่ หรือบัญชีนี้ใช้ไม่ได้ (เปิดให้เฉพาะผู้ดูแล) วางข้อความตอนแทนได้' });
  }
  if (series.rights !== 'private') {
    return res.status(403).json({ error: 'ดึงจากลิงก์ได้เฉพาะเรื่องที่ตั้งสิทธิ์เป็น “ส่วนตัว (อ่านเอง)”' });
  }
  const urls = req.body?.urls;
  if (!Array.isArray(urls) || !urls.length || !urls.every((u) => typeof u === 'string' && u.trim())) {
    return res.status(400).json({ error: 'กรุณาใส่ลิงก์อย่างน้อยหนึ่งลิงก์' });
  }
  const unique = [...new Set(urls.map((u) => u.trim()))];
  if (unique.length > linkImport.MAX_LINKS) return res.status(400).json({ error: `ดึงได้ครั้งละไม่เกิน ${linkImport.MAX_LINKS} ลิงก์` });
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const results = await linkImport.fetchLinks(unique, { signal: controller.signal });
  return res.json({ results });
});

router.put('/series/:id/progress', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const chapter = await chapterRepo.getChapterRow(toId(req.body?.chapterId));
  if (!chapter || chapter.seriesId !== id) return res.status(400).json({ error: 'ไม่พบตอนนี้ในเรื่องนี้' });
  const raw = Number(req.body?.percent);
  const percent = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  await seriesRepo.setLastRead(id, chapter.id, percent);
  if (percent >= 0.9) await chapterRepo.markRead(chapter.id);
  return res.json({ ok: true });
});

// ---------- ตอนเดียว ----------
// คืนตอน + คำแปลที่ใช้แสดง (ฉบับแก้ถ้ามี ไม่งั้นฉบับ AI) + ย่อหน้าที่จับคู่กับต้นฉบับ + คำหลุด (คำนวณใหม่ทุกครั้ง ไม่เก็บ)
// เฟส 3.8 B: แปลเองไปกี่ย่อหน้า (ย่อหน้าที่ยังเหมือนต้นฉบับ = ยังไม่แปล) · untranslated = เลขย่อหน้าที่ยังไม่แปล
function manualProgress(sourceText, edited) {
  const source = splitParagraphs(sourceText ?? '');
  const current = splitParagraphs(edited ?? '');
  const untranslated = source.map((p, i) => (current[i] && current[i].text.trim() !== p.text.trim() ? -1 : i)).filter((i) => i !== -1);
  return { done: source.length - untranslated.length, total: source.length, untranslated };
}

async function chapterView(chapter) {
  const text = chapter.editedTranslation ?? chapter.aiTranslation;
  // แปลเอง: ย่อหน้าที่ยังไม่แปลยังเป็นอังกฤษ → ตัวตรวจ (คำหลุด/สำนวน/คำต้องห้าม) ดูเฉพาะย่อหน้าที่แปลแล้ว
  const progress = chapter.manual ? manualProgress(chapter.sourceText, chapter.editedTranslation) : null;
  const checked = progress && text ? translatedOnly(text, progress.untranslated) : text;
  const entries = checked ? entriesAt(await seriesRepo.listEntries(chapter.seriesId), await chapterRepo.numberAt(chapter.id)) : [];
  const series = await seriesRepo.getSeries(chapter.seriesId);
  const styleRules = activeRules(series?.styleRules);
  // เลขย่อหน้าคิดจากข้อความเต็ม (ย่อหน้าที่ยังไม่แปลเป็นอังกฤษ ไม่มีสรรพนามไทยให้เจออยู่แล้ว)
  const pronounHits = checked ? [...findPronounHits(text, entries, series?.pronounRule), ...findMixedHits(text, entries)].sort((a, b) => a.index - b.index) : [];
  return {
    ...chapter,
    text,
    paragraphs: text ? alignForView(chapter.sourceText, text) : null, // จับคู่ทุกบรรทัด + ช่องที่ AI ตกหล่น (2 ธ.ค. 2026)
    editedParagraphs: editedParagraphIndexes(chapter.aiTranslation, chapter.editedTranslation),
    leftovers: checked ? findLeftovers(checked) : [],
    avoidHits: checked ? findAvoidHits(checked, entries) : [],
    styleHits: findStyleHits(checked, styleRules, entries.map((e) => e.target)),
    typoHits: findTypoHits(checked),
    pronounHits,
    issues: findIssues(text, { skip: progress?.untranslated, entries, pronounHits, styleRules, source: chapter.sourceText }), // จุดที่ต้องตรวจ + ตำแหน่ง
    manualProgress: progress,
    flags: await flagRepo.listForChapter(chapter.id),
  };
}

// ข้อความเฉพาะย่อหน้าที่แปลแล้ว (ย่อหน้าที่ยังไม่แปลเปลี่ยนเป็นบรรทัดว่าง · เลขบรรทัดของคำหลุดยังตรงกับของเดิม)
function translatedOnly(text, untranslated) {
  if (!untranslated.length) return text;
  const skip = new Set(untranslated);
  const lines = text.split(/\r?\n/);
  splitParagraphs(text).forEach((p, i) => {
    if (skip.has(i)) lines[p.index] = '';
  });
  return lines.join('\n');
}

// เลขย่อหน้าที่ฉบับแก้ต่างจากฉบับ AI (ป้าย "แก้แล้ว") · จำนวนย่อหน้าไม่เท่ากัน = เทียบรายย่อหน้าไม่ได้ คืน null
// ย่อหน้าที่ต่างจากฉบับ AI (ป้าย "แก้แล้ว") · จับคู่บรรทัดแบบทนการแทรก/ลบ (utils/lineDiff) ไม่ใช่ตามลำดับ
const paragraphTexts = (text) => splitParagraphs(text ?? '').map((p) => p.text.trim());
function editedParagraphIndexes(ai, edited) {
  if (!edited) return [];
  return mapLines(paragraphTexts(ai), paragraphTexts(edited)).flatMap((m, i) => (m.same ? [] : [i]));
}

router.get('/chapters/:id', async (req, res) => {
  const chapter = await chapterRepo.getChapter(toId(req.params.id));
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  return res.json(await chapterView(chapter));
});

// แก้คำแปลทั้งตอน body: { text } → เก็บเป็นฉบับแก้ (ฉบับ AI ยังอยู่) · ย่อหน้าต้องเท่าต้นฉบับ ไม่งั้นจับคู่ "ดูต้นฉบับ" ไม่ได้
router.put('/chapters/:id/translation', async (req, res) => {
  const id = toId(req.params.id);
  const row = id ? await chapterRepo.getChapterRow(id) : null;
  if (!row) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const text = req.body?.text;
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'กรุณาส่งคำแปล (text)' });
  if (text.length > MAX_CHARS) return res.status(400).json({ error: 'คำแปลยาวเกินไป' });
  const sourceCount = splitParagraphs(row.sourceText).length;
  const count = splitParagraphs(text).length;
  if (count !== sourceCount && !req.body?.allowMismatch) {
    return res.status(400).json({ error: `จำนวนย่อหน้าไม่ตรงต้นฉบับ (ต้นฉบับ ${sourceCount} → คำแปล ${count})`, sourceCount, count });
  }
  return res.json(await chapterView(await chapterRepo.saveEdited(id, text.replace(/\r\n/g, '\n'))));
});

// ทิ้งฉบับแก้ทั้งตอน กลับไปใช้ฉบับ AI
// เฟส 3.8 B: เริ่มแปลเอง (ไม่ใช้ AI · 0 คำขอ)
router.post('/chapters/:id/manual', async (req, res) => {
  const id = toId(req.params.id);
  const row = id ? await chapterRepo.getChapterRow(id) : null;
  if (!row) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const started = await chapterRepo.startManual(id);
  if (!started) {
    const busy = ['queued', 'translating'].includes(row.status);
    return res.status(409).json({ error: busy ? 'ตอนนี้อยู่ในคิวหรือกำลังแปลอยู่ ยกเลิกก่อนจึงแปลเองได้' : 'ตอนนี้มีคำแปลอยู่แล้ว (แก้ในโต๊ะนักแปลได้เลย)' });
  }
  return res.json(await chapterView(started));
});

// เฟส 3.9 A: รวมที่แปลเองกับฉบับ AI ที่มีอยู่ (0 คำขอ) / ย้อนการรวม
for (const [path, action] of [['merge', chapterRepo.mergeWithAi], ['unmerge', chapterRepo.unmerge]]) {
  router.post(`/chapters/:id/${path}`, async (req, res) => {
    const id = toId(req.params.id);
    if (!id || !await chapterRepo.getChapterRow(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
    const result = await action(id);
    if (result.error) return res.status(409).json({ error: result.error });
    return res.json(await chapterView(result.chapter));
  });
}

router.delete('/chapters/:id/translation', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await chapterRepo.getChapterRow(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  return res.json(await chapterView(await chapterRepo.saveEdited(id, null)));
});

// แก้ทีละย่อหน้า body: { text } หรือ { revert: true } (ย้อนย่อหน้านี้เป็นฉบับ AI)
// index = ลำดับย่อหน้า (นับเฉพาะบรรทัดที่มีเนื้อหา เริ่ม 0) ของฉบับที่แสดงอยู่
router.put('/chapters/:id/paragraphs/:index', txRoute((req, res) => editParagraph(req, res)));
async function editParagraph(req, res) {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const current = chapter.editedTranslation ?? chapter.aiTranslation;
  if (!current) return res.status(409).json({ error: 'ตอนนี้ยังไม่มีคำแปล' });
  const paragraphs = splitParagraphs(current);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index >= paragraphs.length) {
    return res.status(400).json({ error: 'ไม่พบย่อหน้านี้' });
  }

  let next;
  if (req.body?.revert && chapter.manual) {
    // เฟส 3.8 B แปลเอง: ย้อน = ล้างย่อหน้านี้กลับเป็นต้นฉบับ (นับเป็น "ยังไม่แปล" อีกครั้ง)
    const source = splitParagraphs(chapter.sourceText);
    if (!source[index]) return res.status(409).json({ error: 'ย้อนย่อหน้านี้ไม่ได้' });
    next = source[index].text.trim();
  } else if (req.body?.revert) {
    // หาบรรทัดคู่ในฉบับ AI (ทนการแทรก/ลบบรรทัดตอนซ่อมย่อหน้า) · ไม่มีคู่ = ย้อนไม่ได้ (ไม่เดา)
    const ai = paragraphTexts(chapter.aiTranslation);
    const match = mapLines(ai, paragraphs.map((p) => p.text.trim()))[index];
    if (!match || match.ai === null) return res.status(409).json({ error: 'ย้อนย่อหน้านี้ไม่ได้ เพราะไม่มีบรรทัดคู่ในฉบับ AI (เป็นบรรทัดที่เติมเอง)' });
    next = ai[match.ai];
  } else {
    const text = req.body?.text;
    if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'ย่อหน้าห้ามว่าง' });
    if (/[\r\n]/.test(text.trim())) return res.status(400).json({ error: 'หนึ่งย่อหน้าต้องเป็นบรรทัดเดียว' });
    next = text.trim();
  }

  const lines = current.split(/\r?\n/);
  lines[paragraphs[index].index] = next;
  const saved = await chapterRepo.saveEdited(id, lines.join('\n'));
  if (!req.body?.revert) await flagRepo.resolveParagraph(id, index); // แก้ย่อหน้าแล้ว = จัดการเรื่องที่แจ้งไว้แล้ว
  return res.json(await chapterView(saved));
}

// แก้หลายย่อหน้าในครั้งเดียว (เปลี่ยนคำทั้งบท / ย้อนกลับ) body: { items: [{ index, before, text }] }
// before = ข้อความที่หน้าเว็บเห็นอยู่ · ย่อหน้าใดไม่ตรงแล้ว = ไม่แก้เลยสักย่อหน้า · เรื่องที่แจ้งไว้ไม่ถูกปิด (ผู้ใช้ไม่ได้ดูทีละย่อหน้า)
router.put('/chapters/:id/paragraphs', txRoute((req, res) => editParagraphs(req, res)));
async function editParagraphs(req, res) {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const items = req.body?.items;
  const valid = (x) => Number.isInteger(x?.index) && typeof x.before === 'string' && typeof x.text === 'string' && x.text.trim() && !/[\r\n]/.test(x.text.trim());
  if (!Array.isArray(items) || !items.length || !items.every(valid) || new Set(items.map((x) => x.index)).size !== items.length) {
    return res.status(400).json({ error: 'รายการย่อหน้าไม่ถูกต้อง' });
  }
  const current = chapter.editedTranslation ?? chapter.aiTranslation;
  if (!current) return res.status(409).json({ error: 'ตอนนี้ยังไม่มีคำแปล' });
  const paragraphs = splitParagraphs(current);
  if (items.some((x) => !paragraphs[x.index])) return res.status(400).json({ error: 'ไม่พบย่อหน้านี้' });
  if (items.some((x) => paragraphs[x.index].text.trim() !== x.before.trim())) {
    return res.status(409).json({ error: 'คำแปลเปลี่ยนไปแล้ว ยังไม่ได้แก้อะไร โหลดหน้านี้ใหม่แล้วลองอีกครั้ง' });
  }
  const lines = current.split(/\r?\n/);
  for (const x of items) lines[paragraphs[x.index].index] = x.text.trim();
  return res.json(await chapterView(await chapterRepo.saveEdited(id, lines.join('\n'))));
}

// ---------- ซ่อมย่อหน้าที่ไม่ตรงต้นฉบับ เฉพาะจุด (2 ธ.ค. 2026) ----------
// แทรกคำแปลของย่อหน้าที่ AI ตกหล่น: body { before (ใส่ก่อนบรรทัดคำแปลที่ before · = จำนวนบรรทัด คือต่อท้าย), text }
// ลบบรรทัดที่ AI เติมเอง: DELETE /chapters/:id/paragraphs/:index · ทั้งสองแบบเก็บเป็นฉบับแก้ ฉบับ AI เดิมไม่แตะ
router.post('/chapters/:id/paragraphs/insert', txRoute((req, res) => insertParagraph(req, res)));
async function insertParagraph(req, res) {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const current = chapter.editedTranslation ?? chapter.aiTranslation;
  if (!current) return res.status(409).json({ error: 'ตอนนี้ยังไม่มีคำแปล' });
  const paragraphs = splitParagraphs(current);
  const before = Number(req.body?.before);
  if (!Number.isInteger(before) || before < 0 || before > paragraphs.length) return res.status(400).json({ error: 'ตำแหน่งที่จะใส่ไม่ถูกต้อง' });
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: 'ย่อหน้าห้ามว่าง' });
  if (/[\r\n]/.test(text)) return res.status(400).json({ error: 'หนึ่งย่อหน้าต้องเป็นบรรทัดเดียว' });
  const lines = current.split(/\r?\n/);
  // ใส่เป็นย่อหน้าใหม่ คั่นด้วยบรรทัดว่างแบบเดียวกับย่อหน้าอื่น
  if (before < paragraphs.length) lines.splice(paragraphs[before].index, 0, text, '');
  else lines.push('', text);
  await flagRepo.shiftParagraphs(id, before, +1);
  const saved = await chapterRepo.saveEdited(id, lines.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  return res.json(await chapterView(saved));
}

router.delete('/chapters/:id/paragraphs/:index', txRoute((req, res) => removeParagraph(req, res)));
async function removeParagraph(req, res) {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const current = chapter.editedTranslation ?? chapter.aiTranslation;
  if (!current) return res.status(409).json({ error: 'ตอนนี้ยังไม่มีคำแปล' });
  const paragraphs = splitParagraphs(current);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index >= paragraphs.length) return res.status(400).json({ error: 'ไม่พบย่อหน้านี้' });
  if (paragraphs.length === 1) return res.status(409).json({ error: 'ลบย่อหน้าสุดท้ายของตอนไม่ได้' });
  const lines = current.split(/\r?\n/);
  lines.splice(paragraphs[index].index, 1);
  await flagRepo.shiftParagraphs(id, index, -1);
  const saved = await chapterRepo.saveEdited(id, lines.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  return res.json(await chapterView(saved));
}

// ---------- แจ้งว่าแปลแปลก ----------
// body: { paragraphIndex, reason (name|confusing|leftover|meaning|other), note? }
router.post('/chapters/:id/flags', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const text = chapter.editedTranslation ?? chapter.aiTranslation ?? '';
  const paragraphs = splitParagraphs(text);
  const index = Number(req.body?.paragraphIndex);
  if (!Number.isInteger(index) || index < 0 || index >= paragraphs.length) return res.status(400).json({ error: 'ไม่พบย่อหน้านี้' });
  const reason = req.body?.reason;
  if (!flagRepo.REASONS.includes(reason)) return res.status(400).json({ error: 'เหตุผลไม่ถูกต้อง' });
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  const flag = await flagRepo.addFlag({ chapterId: id, paragraphIndex: index, reason, note, excerpt: paragraphs[index].text.trim().slice(0, 300) });
  return res.status(201).json(flag);
});

router.get('/series/:id/flags', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await flagRepo.listOpenForSeries(id));
});

router.post('/flags/:id/resolve', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await flagRepo.resolveFlag(id)) return res.status(404).json({ error: 'ไม่พบเรื่องที่แจ้ง หรือจัดการไปแล้ว' });
  return res.json({ ok: true });
});

// ---------- ค้น-แทนที่ทุกตอน (เช่น แก้ศัพท์แล้วอยากเปลี่ยนในตอนที่แปลไปแล้ว) ----------
// body: { from, to, dryRun? } · dryRun = นับให้ดูก่อน (จำนวนจุด/ตอน + ตัวอย่าง) ยังไม่บันทึก
// บันทึกเป็นฉบับแก้ของแต่ละตอน (ฉบับ AI ไม่ถูกแตะ ย้อนได้) · คำที่เป็นส่วนของศัพท์ที่ยาวกว่าจะไม่ถูกแตะ
const replaceInTx = txRoute((req, res) => replaceAll(req, res));
router.post('/series/:id/replace', (req, res) => (req.body?.dryRun ? replaceAll(req, res) : replaceInTx(req, res)));
async function replaceAll(req, res) {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const from = typeof req.body?.from === 'string' ? req.body.from.trim() : '';
  const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
  if (!from || !to) return res.status(400).json({ error: 'กรุณาใส่ทั้งคำเดิมและคำใหม่' });
  if (from === to) return res.status(400).json({ error: 'คำเดิมกับคำใหม่เหมือนกัน' });
  if ([from, to].some((s) => /[\r\n]/.test(s) || PRIVATE_USE.test(s) || s.length > 100)) {
    return res.status(400).json({ error: 'คำต้องเป็นบรรทัดเดียว ยาวไม่เกิน 100 ตัว' });
  }

  const guard = protectedTerms(from, [...(await seriesRepo.listEntries(id)).map((e) => e.target), to]);
  const chapters = [];
  let total = 0;
  for (const chapter of await chapterRepo.listTexts(id)) {
    if (!chapter.text) continue;
    const result = replaceInText(chapter.text, from, to, guard);
    if (!result.count) continue;
    total += result.count;
    chapters.push({ id: chapter.id, title: chapter.titleTh ?? chapter.title, count: result.count, examples: result.examples, text: result.text });
  }
  // ชื่อเดิมที่อยู่นอกคำแปล: สรุปตอน (ส่งให้ AI ตอนแปลบทถัดไป) ชื่อตอนที่ตั้งเอง โน้ตศัพท์ ข้อมูลตัวละคร (บทบาท/พูดกับใคร)
  const extras = { summaries: 0, titles: 0, notes: 0, profiles: 0 };
  const writes = [];
  const change = (kind, text, write) => {
    const result = text ? replaceInText(text, from, to, guard) : null;
    if (!result?.count) return;
    extras[kind] += result.count;
    writes.push(() => write(result.text));
  };
  for (const row of await chapterRepo.listExtras(id)) {
    change('summaries', row.summary, (text) => chapterRepo.setSummary(row.id, text));
    change('titles', row.customTitle, (text) => chapterRepo.setCustomTitle(row.id, text));
  }
  for (const entry of await seriesRepo.listEntries(id)) {
    change('notes', entry.note, (text) => seriesRepo.setNote(entry.id, text));
    if (!entry.profile) continue;
    const fields = [entry.profile.role, ...entry.profile.special.map((s) => s.to)];
    const count = fields.reduce((n, text) => n + (text ? replaceInText(text, from, to, guard).count : 0), 0);
    if (!count) continue;
    extras.profiles += count;
    const swap = (text) => replaceInText(text, from, to, guard).text;
    writes.push(() =>
      seriesRepo.setProfile(entry.id, { ...entry.profile, role: swap(entry.profile.role), special: entry.profile.special.map((s) => ({ ...s, to: swap(s.to) })) })
    );
  }
  if (!req.body?.dryRun) {
    await chapterRepo.inTransaction(async () => {
      for (const chapter of chapters) await chapterRepo.saveEdited(chapter.id, chapter.text);
      for (const write of writes) await write();
    });
  }
  return res.json({
    from,
    to,
    total,
    extras,
    applied: !req.body?.dryRun,
    protectedTerms: guard.filter((term) => term !== to),
    chapters: chapters.map(({ text, ...rest }) => rest),
  });
}

// ---------- ส่งออกรวมเล่ม ----------
// เนื้อหาสำหรับดาวน์โหลด (เฟส 4.2) หน้าเว็บเอาไปทำ Word/TXT · PDF ทำที่นี่ · เฉพาะตอนที่แปลแล้ว ฉบับแก้ก่อนฉบับ AI เรียงตามลำดับตอน
// ?from=<id>&to=<id> = ช่วงตอน (ตอนเดียวใส่ id เดียวกัน) ไม่ใส่ = ทั้งเรื่อง
// คืน book หรือส่งข้อผิดพลาดแล้วคืน null
async function loadBook(req, res) {
  const fail = (status, error) => {
    res.status(status).json({ error });
    return null;
  };
  const id = toId(req.params.id);
  const series = id ? await seriesRepo.getSeries(id) : null;
  if (!series) return fail(404, 'ไม่พบเรื่องนี้');
  let rows = await chapterRepo.listBook(id);
  if (req.query.from !== undefined || req.query.to !== undefined) {
    const from = rows.findIndex((c) => c.id === toId(req.query.from));
    const to = rows.findIndex((c) => c.id === toId(req.query.to));
    if (from < 0 || to < 0) return fail(404, 'ไม่พบตอนนี้ในเรื่อง');
    if (from > to) return fail(400, 'ช่วงตอนไม่ถูกต้อง');
    rows = rows.slice(from, to + 1);
  }
  const chapters = rows.filter((c) => c.hasTranslation && c.text?.trim()).map(toBookChapter);
  if (!chapters.length) return fail(409, 'ยังไม่มีตอนที่แปลแล้ว');
  return { series: { name: series.name }, chapters };
}

router.get('/series/:id/book', async (req, res) => {
  const book = await loadBook(req, res);
  if (book) res.json(book);
});

// X-NMT-Unknown = มีอักขระกี่แบบที่ฟอนต์ไม่มี (ในไฟล์เป็น ?)
router.get('/series/:id/book.pdf', async (req, res) => {
  const book = await loadBook(req, res);
  if (!book) return;
  let closed = false;
  res.on('close', () => {
    closed = true;
  });
  try {
    res.set({ 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'X-NMT-Unknown': String(countUnknown(book)) });
    await writeBookPdf(book, { single: req.query.single === '1', stream: res, isCancelled: () => closed });
  } catch (error) {
    console.error(error);
    if (res.headersSent) res.destroy();
    else res.status(500).type('json').json({ error: 'สร้าง PDF ไม่สำเร็จ ลองใหม่หรือใช้ Word แทน' });
  }
});

router.put('/chapters/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await chapterRepo.getChapterRow(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const title = req.body?.title !== undefined ? String(req.body.title).trim() : undefined;
  if (title === '') return res.status(400).json({ error: 'ชื่อตอนห้ามว่าง' });
  if (title?.length > 200) return res.status(400).json({ error: 'ชื่อตอนยาวเกิน 200 ตัว' });
  const position = req.body?.position !== undefined ? Number(req.body.position) : undefined;
  if (position !== undefined && !Number.isInteger(position)) return res.status(400).json({ error: 'ลำดับตอนต้องเป็นจำนวนเต็ม' });
  // เลขบท: จำนวนเต็ม 0–100000 หรือ null (= ตอนนำ ไม่มีเลข)
  let number;
  if (req.body?.number !== undefined) {
    number = req.body.number === null || req.body.number === '' ? null : Number(req.body.number);
    if (number !== null && (!Number.isInteger(number) || number < 0 || number > 100000)) {
      return res.status(400).json({ error: 'เลขบทต้องเป็นจำนวนเต็ม 0 ขึ้นไป (เว้นว่าง = ตอนนำ)' });
    }
  }
  const text = (value, label) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.length > 200) throw Object.assign(new Error(`${label}ต้องเป็นข้อความไม่เกิน 200 ตัว`), { status: 400 });
    return value.trim();
  };
  let name;
  let nameTh;
  try {
    name = text(req.body?.name, 'ชื่อต้นฉบับ');
    nameTh = text(req.body?.nameTh, 'ชื่อไทย');
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  if (name === '' && (number ?? null) === null) return res.status(400).json({ error: 'ตอนนำต้องมีชื่อต้นฉบับ' });
  // สรุปตอน (เฟส 3): แก้ได้ เพราะสรุปผิด = ตอนถัดไปแปลเพี้ยน · '' = ลบ
  if (req.body?.summary !== undefined) {
    if (typeof req.body.summary !== 'string' || req.body.summary.length > 1000) {
      return res.status(400).json({ error: 'สรุปตอนต้องเป็นข้อความไม่เกิน 1,000 ตัว' });
    }
    await chapterRepo.setSummary(id, req.body.summary);
  }
  const touchesTitle = [title, position, number, name, nameTh].some((v) => v !== undefined);
  if (!touchesTitle) return res.json(await chapterRepo.getChapter(id));
  return res.json(await chapterRepo.updateChapter(id, { title, position, number, name: name || undefined, nameTh }));
});

// ลบ = ย้ายไปถังขยะ (กู้คืนได้ใน 30 วัน) · หยุดงาน AI ของตอนนี้ก่อน
router.delete('/chapters/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await chapterRepo.getChapterRow(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  activeJobs.stopChapter(id);
  queueWorker.stopChapter(id);
  await chapterRepo.deleteChapter(id);
  return res.status(204).end();
});

// ---------- ถังขยะ (4.3d) ----------
router.get('/series/:id/trash', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  await chapterRepo.purgeExpired();
  return res.json({ days: chapterRepo.TRASH_DAYS, chapters: await chapterRepo.listTrash(id) });
});

router.post('/chapters/:id/restore', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.restoreChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้ในถังขยะ (อาจกู้คืนหรือลบถาวรไปแล้ว)' });
  return res.json(chapter);
});

// ลบถาวร: เฉพาะตอนที่อยู่ในถังแล้ว (กันลบตอนที่ใช้อยู่ทิ้งทันที)
router.delete('/chapters/:id/permanent', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await chapterRepo.purgeChapter(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้ในถังขยะ' });
  return res.status(204).end();
});

router.delete('/series/:id/trash', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json({ removed: await chapterRepo.emptyTrash(id) });
});

// ตอนถูกลบระหว่างรอ AI = ถือว่ายกเลิก
async function ensureExists(id) {
  if (!await chapterRepo.getChapterRow(id)) throw Object.assign(new Error('ตอนนี้ถูกลบไปแล้ว'), { code: 'ABORTED' });
}

// ย่อหน้าที่ข้ามไปตอนแปลต่อ (แปลไม่ได้ เก็บต้นฉบับไว้) → แจ้งเตือนในตอน ให้ผู้ใช้แก้เอง
async function flagSkipped(chapterId, skipped, translation) {
  const paragraphs = splitParagraphs(translation);
  const saved = await chapterRepo.getChapter(chapterId);
  const current = splitParagraphs(saved?.editedTranslation ?? saved?.aiTranslation ?? '');
  for (const index of skipped ?? []) {
    if (!paragraphs[index]) continue;
    if (saved?.merged && current[index]?.text.trim() !== paragraphs[index].text.trim()) continue; // ผู้ใช้พิมพ์เองไว้แล้ว ไม่ต้องเตือน
    await flagRepo.addFlag({
      chapterId,
      paragraphIndex: index,
      reason: 'other',
      note: 'ย่อหน้านี้ Gemini ไม่ยอมแปล (ระบบกรองของ Google) จึงเก็บต้นฉบับไว้ แก้เป็นภาษาไทยเองได้',
      excerpt: paragraphs[index].text.trim().slice(0, 300),
    });
  }
}

// ทิ้งคำแปลค้าง (จะเริ่มแปลใหม่ทั้งตอน)
router.delete('/chapters/:id/partial', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await chapterRepo.getChapterRow(id)) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  await chapterRepo.clearPartial(id);
  return res.json(await chapterView(await chapterRepo.getChapter(id)));
});

// แปลตอน (stream แบบเดียวกับ /api/translate/stream) · ?force=1 = แปลใหม่ข้ามแคช
// เฟส 3: ?resume=1 = แปลต่อจากคำแปลค้าง (&skip=1 = ข้ามย่อหน้าที่ติดบล็อก เก็บต้นฉบับไว้) · ?model=<id> = ใช้โมเดลนี้ตัวเดียว
//   ไม่ส่ง model = ใช้โมเดลประจำเรื่อง ('' = อัตโนมัติ) · model=auto = อัตโนมัติแม้เรื่องตั้งโมเดลไว้
// event "done" มี chapter (สถานะล่าสุด) ด้วย
router.post('/chapters/:id/translate/stream', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapterRow(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  if (chapter.status === 'translating') return res.status(409).json({ error: 'ตอนนี้กำลังแปลอยู่' });
  const series = await seriesRepo.getSeries(chapter.seriesId);
  const resume = req.query.resume === '1' ? await chapterRepo.getPartial(id) : null;
  if (req.query.resume === '1' && !resume) return res.status(409).json({ error: 'ตอนนี้ไม่มีคำแปลค้าง' });
  const modelId = pickModel(req.query.model, series);
  if (modelId === false) return res.status(400).json({ error: 'ไม่รู้จักโมเดลที่เลือก' });

  // กดแปลเองระหว่างรอคิว = เอาออกจากคิว · กดซ้อน/สองเครื่องพร้อมกัน = ได้คนเดียว
  if (!(await chapterRepo.claimForTranslate(id))) return res.status(409).json({ error: 'ตอนนี้กำลังแปลอยู่' });
  return streamNdjson(res, async (send, signal) => {
    try {
      const result = await translateChapter(
        {
          text: chapter.sourceText,
          profile: 'novel',
          series,
          force: req.query.force === '1',
          previousSummary: await chapterRepo.previousSummaryFor(id),
        chapterNumber: await chapterRepo.numberAt(id),
          resume: resume ? { ...resume, skip: req.query.skip === '1' } : null,
          modelId,
        },
        (text) => send(text === null ? { type: 'restart' } : { type: 'chunk', text }),
        signal,
        send
      );
      await ensureExists(id);
      await chapterRepo.saveTranslation(id, result.translation, result.model?.id);
      await chapterRepo.saveSummary(id, result.summary);
      await flagSkipped(id, result.skipped, result.translation);
      return { ...result, chapter: await chapterRepo.getChapter(id) };
    } catch (err) {
      // เก็บย่อหน้าที่แปลครบแล้วไว้ (แปลต่อได้) · บอกผู้ใช้ในข้อความ error
      if (err.partial) err.partialSaved = !chapter.hasTranslation;
      // ยกเลิก หรือยังไม่มีคีย์/คีย์ใช้ไม่ได้ (ยังไม่ได้แปลเลย) → คืนสถานะเดิม ไม่ติดป้าย "แปลไม่สำเร็จ"
      if (err.code === 'ABORTED' || toErrorResponse(err).needsKey) await chapterRepo.markCancelled(id, err.partial);
      else await chapterRepo.markFailed(id, toErrorResponse(err).error, err.partial);
      throw err;
    }
  }, { seriesId: chapter.seriesId, chapterId: id });
});

// ---------- เกลาบท (เฟส 3 ก้อน B) ----------
// POST /chapters/:id/refine (NDJSON: attempt → done { refine, chapter }) · ?model= แบบเดียวกับแปล · 1 คำขอ
// ข้อเสนอเก็บใน refine_json จนกว่าผู้ใช้กดรับ/ไม่รับ (เกลาใหม่ = ทับข้อเสนอเดิม)
// เฟส 3.8 C: ขอ AI ช่วยย่อหน้านี้ (NDJSON: attempt → done { index, text, model }) · +1 คำขอ · ไม่บันทึก (ผู้ใช้แก้แล้วกดบันทึกเอง)
router.post('/chapters/:id/paragraphs/:index/suggest', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0) return res.status(400).json({ error: 'ไม่พบย่อหน้านี้' });
  const series = await seriesRepo.getSeries(chapter.seriesId);
  const modelId = pickModel(req.query.model, series);
  if (modelId === false) return res.status(400).json({ error: 'ไม่รู้จักโมเดลที่เลือก' });
  const untranslated = chapter.manual ? manualProgress(chapter.sourceText, chapter.editedTranslation).untranslated : [];
  return streamNdjson(res, async (send, signal) =>
    suggestParagraph({ chapter, series, index, untranslated, previousSummary: await chapterRepo.previousSummaryFor(id), chapterNumber: await chapterRepo.numberAt(id), modelId, signal, onEvent: send }),
    { seriesId: chapter.seriesId, chapterId: id }
  );
});

// เฟส 3.10 F: ให้ AI หาตัวละคร/ศัพท์ในบทนี้ (NDJSON: attempt → done { newTerms, suggested, model }) · +1 คำขอ · ไม่แตะคำแปล
router.post('/chapters/:id/terms/find', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const series = await seriesRepo.getSeries(chapter.seriesId);
  const modelId = pickModel(req.query.model, series);
  if (modelId === false) return res.status(400).json({ error: 'ไม่รู้จักโมเดลที่เลือก' });
  const untranslated = chapter.manual ? manualProgress(chapter.sourceText, chapter.editedTranslation).untranslated : [];
  return streamNdjson(res, (send, signal) => findChapterTerms({ chapter, series, untranslated, modelId, signal, onEvent: send }), { seriesId: chapter.seriesId, chapterId: id });
});

// ---------- AI สำรวจตัวละคร (3.11) ----------
router.get('/series/:id/characters/survey', async (req, res) => {
  const id = toId(req.params.id);
  const series = id ? await seriesRepo.getSeries(id) : null;
  if (!series) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json({ people: await surveyCandidates(id), max: MAX_PEOPLE, latest: series.latestTranslated });
});
// body: { ids: [id ตัวละคร] } · 1 คำขอ · ผลเป็นข้อเสนอรอผู้ใช้กดรับ
router.post('/series/:id/characters/survey', async (req, res) => {
  const id = toId(req.params.id);
  const series = id ? await seriesRepo.getSeries(id) : null;
  if (!series) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Number.isInteger) : [];
  if (!ids.length) return res.status(400).json({ error: 'เลือกตัวละครอย่างน้อยหนึ่งคน' });
  const modelId = pickModel(req.query.model, series);
  if (modelId === false) return res.status(400).json({ error: 'ไม่รู้จักโมเดลที่เลือก' });
  return streamNdjson(res, (send, signal) => surveyCharacters({ series, ids, modelId, signal, onEvent: send }), { seriesId: id });
});

const refining = new Set();
router.post('/chapters/:id/refine', async (req, res) => {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  if (!(chapter.editedTranslation ?? chapter.aiTranslation)) return res.status(409).json({ error: 'ตอนนี้ยังไม่มีคำแปลให้เกลา' });
  if (chapter.status === 'translating') return res.status(409).json({ error: 'ตอนนี้กำลังแปลอยู่ รอแปลเสร็จก่อนค่อยเกลา' });
  if (refining.has(id)) return res.status(409).json({ error: 'กำลังเกลาตอนนี้อยู่' });
  const series = await seriesRepo.getSeries(chapter.seriesId);
  const modelId = pickModel(req.query.model, series);
  if (modelId === false) return res.status(400).json({ error: 'ไม่รู้จักโมเดลที่เลือก' });

  refining.add(id);
  return streamNdjson(res, async (send, signal) => {
    try {
      const refine = await refineChapter({
        chapter,
        series,
        previousSummary: await chapterRepo.previousSummaryFor(id),
          chapterNumber: await chapterRepo.numberAt(id),
        modelId,
        signal,
        onEvent: send,
      });
      await ensureExists(id);
      await chapterRepo.saveRefine(id, refine);
      return { refine, chapter: await chapterView(await chapterRepo.getChapter(id)) };
    } finally {
      refining.delete(id);
    }
  }, { seriesId: chapter.seriesId, chapterId: id });
});

// รับ/ไม่รับข้อเสนอเกลา body: { accept: [เลขย่อหน้า], reject: [เลขย่อหน้า] } หรือ { acceptAll: true } / { rejectAll: true }
// รับ = แทนย่อหน้านั้นในฉบับแก้ (ฉบับ AI ยังอยู่) · ย่อหน้าที่ถูกแก้ไปแล้วหลังกดเกลา (ไม่ตรงกับตอนเกลา) ไม่ทับ → คืนใน stale
router.post('/chapters/:id/refine/resolve', txRoute((req, res) => resolveRefine(req, res)));
async function resolveRefine(req, res) {
  const id = toId(req.params.id);
  const chapter = id ? await chapterRepo.getChapter(id) : null;
  if (!chapter) return res.status(404).json({ error: 'ไม่พบตอนนี้' });
  const refine = chapter.refine;
  if (!refine?.items) return res.status(409).json({ error: 'ตอนนี้ไม่มีข้อเสนอเกลา' });
  const all = refine.items.map((item) => item.index);
  const asSet = (list) => new Set(Array.isArray(list) ? list.map(Number).filter(Number.isInteger) : []);
  const accept = req.body?.acceptAll ? new Set(all) : asSet(req.body?.accept);
  const reject = req.body?.rejectAll ? new Set(all) : asSet(req.body?.reject);

  const current = chapter.editedTranslation ?? chapter.aiTranslation ?? '';
  const paragraphs = splitParagraphs(current);
  const lines = current.split(/\r?\n/);
  const applied = [];
  const stale = [];
  for (const item of refine.items) {
    if (!accept.has(item.index)) continue;
    const paragraph = paragraphs[item.index];
    if (paragraph && paragraph.text.trim() === item.original) {
      lines[paragraph.index] = item.text;
      applied.push(item.index);
    } else {
      stale.push(item.index);
    }
  }
  if (applied.length) {
    await chapterRepo.saveEdited(id, lines.join('\n'));
    for (const index of applied) await flagRepo.resolveParagraph(id, index);
  }
  const remaining = refine.items.filter((item) => !accept.has(item.index) && !reject.has(item.index));
  await chapterRepo.saveRefine(id, remaining.length ? { ...refine, items: remaining } : null);
  return res.json({ applied, stale, chapter: await chapterView(await chapterRepo.getChapter(id)) });
}

// ---------- คิวแปล (Q2) ----------
// GET = สถานะคิวของเรื่อง · POST { chapterIds? } = เพิ่มเข้าคิว (ไม่ส่ง = ทุกตอนที่ยังไม่แปล) · DELETE = ยกเลิกคิว
router.get('/series/:id/queue', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await queueWorker.status(id));
});

router.post('/series/:id/queue', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const ids = req.body?.chapterIds;
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every((v) => Number.isInteger(v) && v > 0))) {
    return res.status(400).json({ error: 'chapterIds ต้องเป็นรายการเลขตอน' });
  }
  const added = await queueWorker.enqueue(id, ids ?? null);
  return res.json({ added, ...(await queueWorker.status(id)) });
});

// เฟส 3.9 C: ประมาณจำนวนคำขอของตอนที่เลือก (ไม่เข้าคิว ไม่เรียก Gemini) → { eligible: [id], skipped, requests }
// ตอนที่แปลเองไม่นับเป็น eligible (ต้องสั่งรวมทีละตอน)
router.post('/series/:id/queue/estimate', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const ids = req.body?.chapterIds;
  if (!Array.isArray(ids) || !ids.every((v) => Number.isInteger(v) && v > 0)) {
    return res.status(400).json({ error: 'chapterIds ต้องเป็นรายการเลขตอน' });
  }
  const wanted = new Set(ids);
  const picked = (await chapterRepo.listUntranslated(id)).filter((c) => wanted.has(c.id));
  return res.json({
    eligible: picked.map((c) => c.id),
    skipped: wanted.size - picked.length,
    requests: queueWorker.estimateRequests(picked.map((c) => c.sourceLength)),
  });
});

router.delete('/series/:id/queue', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await seriesRepo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const removed = await queueWorker.cancel(id);
  return res.json({ removed, ...(await queueWorker.status(id)) });
});

module.exports = router;
