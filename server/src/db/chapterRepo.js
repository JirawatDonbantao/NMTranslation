// ตอนของแต่ละเรื่อง (ตาราง chapters)
const db = require('./database');
const { translatedTitleOf, normalizeTranslatedHeading } = require('../utils/chapters');
const { parseHeading, formatSourceTitle, formatThaiTitle } = require('../utils/chapterTitle');
const { splitParagraphs } = require('../utils/paragraphs');

// คอลัมน์สำหรับรายการตอน (ไม่ดึงข้อความยาว)
const LIST_COLUMNS = `id, series_id AS seriesId, position, number, title, title_th AS titleTh, title_custom AS titleCustom, status, error, model,
  translated_at AS translatedAt, read_at AS readAt, created_at AS createdAt,
  (ai_translation IS NOT NULL OR (manual = 1 AND edited_translation IS NOT NULL)) AS hasTranslation, (edited_translation IS NOT NULL) AS hasEdit,
  manual, LENGTH(source_text) AS sourceLength, partial_count AS partialCount,
  (SELECT COUNT(*) FROM chapter_flags f WHERE f.chapter_id = chapters.id AND f.resolved_at IS NULL) AS flagCount`;

// name / nameTh = ชื่อตอนแบบไม่มี "Chapter N:" / "บทที่ N:" นำหน้า (ใช้ในช่องแก้ชื่อ)
const nameOf = (title) => (title ? (parseHeading(title)?.name ?? title) : '');
const toListItem = (row) =>
  row && {
    ...row,
    partialCount: row.partialCount ?? null, // เฟส 3 ก้อน C: แปลค้างไว้กี่ย่อหน้า (null = ไม่มีคำแปลค้าง)
    hasTranslation: Boolean(row.hasTranslation),
    hasEdit: Boolean(row.hasEdit),
    manual: row.manual === 1, // เฟส 3.8 B: แปลเอง
    merged: row.manual === 2, // เฟส 3.9 A: แปลเองแล้วรวมกับฉบับ AI (แยกกลับได้)
    titleCustom: Boolean(row.titleCustom),
    name: nameOf(row.title),
    nameTh: nameOf(row.titleTh),
  };

// เฟส 3.8 B: ตอนที่แปลเอง แปลไปกี่ย่อหน้า (ย่อหน้าที่ยังเหมือนต้นฉบับ = ยังไม่แปล) → { done, total }
function manualCounts(id) {
  const row = db.prepare('SELECT source_text AS source, edited_translation AS edited FROM chapters WHERE id = ?').get(id);
  const source = splitParagraphs(row?.source ?? '');
  const edited = splitParagraphs(row?.edited ?? '');
  const done = source.filter((p, i) => edited[i] && edited[i].text.trim() !== p.text.trim()).length;
  return { done, total: source.length };
}

// เฟส 3.9 A: รวมย่อหน้าที่พิมพ์เองเข้ากับฉบับ AI · ย่อหน้าที่ยังเหมือนต้นฉบับ = ยังไม่แปล → ใช้ของ AI
// จำนวนย่อหน้าไม่ตรงกันทั้งสามฉบับ = รวมไม่ได้ (คืน null ห้ามเดา)
function mergeManual(sourceText, typedText, aiText) {
  const source = splitParagraphs(sourceText);
  const typed = splitParagraphs(typedText);
  const ai = splitParagraphs(aiText);
  if (!source.length || source.length !== typed.length || source.length !== ai.length) return null;
  const lines = aiText.split(/\r?\n/);
  source.forEach((p, i) => {
    if (typed[i].text.trim() !== p.text.trim()) lines[ai[i].index] = typed[i].text.trim();
  });
  return lines.join('\n');
}

// ย้อนการรวม: ย่อหน้าที่ต่างจาก AI (พิมพ์เอง/แก้หลังรวม) คงไว้ ที่เหลือกลับเป็นต้นฉบับ (= ยังไม่แปล) · จำนวนไม่ตรง = null
function splitMerged(sourceText, editedText, aiText) {
  const source = splitParagraphs(sourceText);
  const edited = splitParagraphs(editedText);
  const ai = splitParagraphs(aiText);
  if (!source.length || source.length !== edited.length || source.length !== ai.length) return null;
  const lines = sourceText.split(/\r?\n/);
  source.forEach((p, i) => {
    if (edited[i].text.trim() !== ai[i].text.trim()) lines[p.index] = edited[i].text.trim();
  });
  return lines.join('\n');
}

const MERGE_FAILED = 'รวมกับที่แปลเองไม่ได้';
function mergeWarning(sourceText, typedText, aiText) {
  const count = (text) => splitParagraphs(text).length;
  return `${MERGE_FAILED}: จำนวนย่อหน้าไม่ตรงกัน (ต้นฉบับ ${count(sourceText)} · แปลเอง ${count(typedText)} · AI ${count(aiText)}) ระบบเก็บที่พิมพ์เองไว้ครบ`;
}

function listChapters(seriesId) {
  return db
    .prepare(`SELECT ${LIST_COLUMNS} FROM chapters WHERE series_id = ? ORDER BY position, id`)
    .all(seriesId)
    .map(toListItem)
    .map((c) => (c.manual && c.hasEdit ? { ...c, manualCounts: manualCounts(c.id) } : c));
}

const parseJson = (text, fallback) => {
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

// ตอนเต็ม (มีข้อความ) + id ตอนก่อน/ถัดไปที่แปลแล้ว (สำหรับปุ่มในห้องอ่าน)
function getChapter(id) {
  const row = db
    .prepare(
      `SELECT ${LIST_COLUMNS}, source_text AS sourceText, ai_translation AS aiTranslation,
        edited_translation AS editedTranslation, summary,
        partial_translation AS partialTranslation, partial_skipped AS partialSkippedJson, refine_json AS refineJson
       FROM chapters WHERE id = ?`
    )
    .get(id);
  if (!row) return null;
  const neighbour = (op, order) =>
    db
      .prepare(
        `SELECT id FROM chapters WHERE series_id = ? AND (position ${op} ? OR (position = ? AND id ${op} ?))
         ORDER BY position ${order}, id ${order} LIMIT 1`
      )
      .get(row.seriesId, row.position, row.position, row.id)?.id ?? null;
  const { partialSkippedJson, refineJson, ...rest } = row;
  return {
    ...toListItem(rest),
    partialSkipped: parseJson(partialSkippedJson, []),
    refine: parseJson(refineJson, null),
    prevId: neighbour('<', 'DESC'),
    nextId: neighbour('>', 'ASC'),
  };
}

// ข้อความทุกตอนของเรื่อง (ค้น-แทนที่ / ส่งออก) เรียงตามลำดับตอน · text = ฉบับที่ใช้แสดง (แก้ ?? AI)
function listTexts(seriesId) {
  return db
    .prepare(
      `SELECT id, position, title, title_th AS titleTh, source_text AS sourceText,
         COALESCE(edited_translation, ai_translation) AS text, (edited_translation IS NOT NULL) AS hasEdit
       FROM chapters WHERE series_id = ? ORDER BY position, id`
    )
    .all(seriesId)
    .map((row) => ({ ...row, hasEdit: Boolean(row.hasEdit) }));
}

// ดาวน์โหลด (เฟส 4.2): ข้อความที่แสดง + ชื่อตอน · เงื่อนไข hasTranslation ต้องตรงกับ LIST_COLUMNS
function listBook(seriesId) {
  return db
    .prepare(
      `SELECT id, title, title_th AS titleTh, title_custom AS titleCustom, COALESCE(edited_translation, ai_translation) AS text,
         (ai_translation IS NOT NULL OR (manual = 1 AND edited_translation IS NOT NULL)) AS hasTranslation
       FROM chapters WHERE series_id = ? ORDER BY position, id`
    )
    .all(seriesId);
}

// สรุปตอน + ชื่อตอนที่ผู้ใช้ตั้งเอง (ค้น-แทนที่ชื่อ: สองที่นี้ไม่อยู่ในคำแปล)
function listExtras(seriesId) {
  return db
    .prepare('SELECT id, summary, CASE WHEN title_custom = 1 THEN title_th END AS customTitle FROM chapters WHERE series_id = ? ORDER BY position, id')
    .all(seriesId);
}
function setCustomTitle(id, titleTh) {
  db.prepare('UPDATE chapters SET title_th = ? WHERE id = ? AND title_custom = 1').run(titleTh, id);
}
// ทำหลายอย่างให้สำเร็จทั้งหมดหรือไม่เปลี่ยนเลย
const inTransaction = (fn) => db.transaction(fn)();

// กันสปอยล์: ต้นฉบับเฉพาะตอนที่มีคำแปลแล้ว (นับว่าตัวละคร/ศัพท์เจอในบทไหน)
function listTranslatedSources(seriesId) {
  return db
    .prepare(
      `SELECT id, number, source_text AS sourceText FROM chapters
       WHERE series_id = ? AND COALESCE(edited_translation, ai_translation) IS NOT NULL ORDER BY position, id`
    )
    .all(seriesId);
}
// บทที่ตอนนี้อยู่ (กันสปอยล์): เลขบทของตัวเอง · ตอนไม่มีเลข = บทก่อนหน้าที่มีเลข · ตอนนำ = 0
function numberAt(id) {
  const row = db.prepare('SELECT series_id AS seriesId, position, number FROM chapters WHERE id = ?').get(id);
  if (!row) return null;
  if (row.number !== null) return row.number;
  return (
    db
      .prepare('SELECT number FROM chapters WHERE series_id = ? AND number IS NOT NULL AND (position < ? OR (position = ? AND id < ?)) ORDER BY position DESC, id DESC LIMIT 1')
      .get(row.seriesId, row.position, row.position, id)?.number ?? 0
  );
}
// บทล่าสุดที่แปลแล้ว (0 = ยังไม่มี)
function latestTranslated(seriesId) {
  return (
    db
      .prepare('SELECT MAX(number) AS n FROM chapters WHERE series_id = ? AND COALESCE(edited_translation, ai_translation) IS NOT NULL')
      .get(seriesId)?.n ?? 0
  );
}
function listTranslatedIds(seriesId) {
  return db
    .prepare(`SELECT id FROM chapters WHERE series_id = ? AND COALESCE(edited_translation, ai_translation) IS NOT NULL ORDER BY position, id`)
    .all(seriesId)
    .map((row) => row.id);
}

// ต้นฉบับทุกตอน
function listSources(seriesId) {
  return db.prepare('SELECT id, number, source_text AS sourceText FROM chapters WHERE series_id = ? ORDER BY position, id').all(seriesId);
}

// ตอนเดียวสำหรับใช้ภายใน server (มีต้นฉบับ)
function getChapterRow(id) {
  const row = db
    .prepare(
      `SELECT id, series_id AS seriesId, source_text AS sourceText, status, (ai_translation IS NOT NULL) AS hasTranslation
       FROM chapters WHERE id = ?`
    )
    .get(id);
  return row ? { ...row, hasTranslation: Boolean(row.hasTranslation) } : null;
}

// ---------- สรุปตอน (เฟส 3) ----------
// สรุปที่ AI เขียนท้ายคำแปล ใช้เป็นบริบทตอนแปลตอนถัดไป · ว่าง = ไม่แตะของเดิม (เช่น ดึงจากแคช)
const MAX_SUMMARY = 1000;
function saveSummary(id, summary) {
  const text = typeof summary === 'string' ? summary.trim().slice(0, MAX_SUMMARY) : '';
  if (text) db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(text, id);
}

// ผู้ใช้แก้สรุปเอง ('' = ลบสรุป)
function setSummary(id, summary) {
  const text = typeof summary === 'string' ? summary.trim().slice(0, MAX_SUMMARY) : '';
  db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(text || null, id);
}

// สรุปของตอนก่อนหน้า (ตามลำดับตอน) · ตอนก่อนหน้าไม่มีสรุป = '' (ไม่ข้ามไปใช้สรุปที่เก่ากว่า เพราะเนื้อเรื่องอาจไม่ต่อกัน)
function previousSummaryFor(id) {
  const row = db.prepare('SELECT series_id AS seriesId, position FROM chapters WHERE id = ?').get(id);
  if (!row) return '';
  const prev = db
    .prepare(
      `SELECT summary FROM chapters WHERE series_id = ? AND (position < ? OR (position = ? AND id < ?))
       ORDER BY position DESC, id DESC LIMIT 1`
    )
    .get(row.seriesId, row.position, row.position, id);
  return prev?.summary ?? '';
}

// hash ต้นฉบับของทุกตอนในเรื่อง (ใช้บอกว่าตอนไหนซ้ำก่อนบันทึก)
function listHashes(seriesId) {
  return db.prepare('SELECT source_hash AS hash FROM chapters WHERE series_id = ?').all(seriesId).map((r) => r.hash);
}

// เลขบทที่มีอยู่แล้วในเรื่อง (ไม่นับตอนนำ number = null)
function listNumbers(seriesId) {
  return db
    .prepare('SELECT number FROM chapters WHERE series_id = ? AND number IS NOT NULL')
    .all(seriesId)
    .map((r) => r.number);
}

const findByHash = (seriesId, hash) =>
  db.prepare('SELECT id, title FROM chapters WHERE series_id = ? AND source_hash = ?').get(seriesId, hash) || null;

const nextPosition = (seriesId) =>
  (db.prepare('SELECT MAX(position) AS max FROM chapters WHERE series_id = ?').get(seriesId).max ?? 0) + 1;

const insertStatement = db.prepare(
  `INSERT INTO chapters (series_id, position, number, title, source_text, source_hash, status, created_at)
   VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`
);

// เพิ่มหลายตอนต่อท้ายเรื่อง ตอนที่ต้นฉบับซ้ำของเดิมจะถูกข้าม
// คืน { added: [ตอน], duplicates: [{ title, existingId }] }
const addChaptersTx = db.transaction((seriesId, chapters) => {
  const added = [];
  const duplicates = [];
  const seen = new Set();
  let position = nextPosition(seriesId);
  for (const chapter of chapters) {
    const existing = findByHash(seriesId, chapter.hash);
    if (existing || seen.has(chapter.hash)) {
      duplicates.push({ title: chapter.title, existingId: existing?.id ?? null });
      continue;
    }
    seen.add(chapter.hash);
    const info = insertStatement.run(seriesId, position, chapter.number ?? null, chapter.title, chapter.text, chapter.hash, Date.now());
    position += 1;
    added.push(info.lastInsertRowid);
  }
  if (added.length) sortByNumber(seriesId);
  const rows = added.map((id) => toListItem(db.prepare(`SELECT ${LIST_COLUMNS} FROM chapters WHERE id = ?`).get(id)));
  return { added: rows, duplicates };
});

// เรียงตอนตามเลขบท (เพิ่มบท 62 ก่อนแล้วค่อยเพิ่มบท 17 → 17 ขึ้นก่อน)
// ตอนที่ไม่มีเลขบทอยู่ต่อจากตอนที่มีเลขที่อยู่ก่อนหน้ามันเดิม · เรียงแบบคงลำดับเดิมเมื่อเลขเท่ากัน
function sortByNumber(seriesId) {
  const rows = db.prepare('SELECT id, position, number FROM chapters WHERE series_id = ? ORDER BY position, id').all(seriesId);
  let lastKey = -Infinity;
  const keyed = rows.map((row, index) => {
    if (row.number != null) lastKey = row.number;
    return { ...row, key: row.number ?? lastKey, index };
  });
  keyed.sort((a, b) => a.key - b.key || a.index - b.index);
  const update = db.prepare('UPDATE chapters SET position = ? WHERE id = ?');
  let changed = 0;
  keyed.forEach((row, i) => {
    if (row.position !== i + 1) {
      update.run(i + 1, row.id);
      changed += 1;
    }
  });
  return changed;
}

function addChapters(seriesId, chapters) {
  return addChaptersTx(seriesId, chapters);
}

// มีตอนนี้อยู่แล้ว (เช่นแปลจากหน้าแปลด่วนซ้ำ) → คืนตอนเดิม ไม่งั้นเพิ่มใหม่
function ensureChapter(seriesId, chapter) {
  const existing = findByHash(seriesId, chapter.hash);
  if (existing) return existing.id;
  return addChapters(seriesId, [chapter]).added[0]?.id ?? null;
}

// แก้ข้อมูลตอน · ส่งเฉพาะช่องที่จะแก้
//   title: ชื่อต้นฉบับเต็ม (แบบเดิม) · position: ลำดับ
//   number (จำนวนเต็ม ≥ 0 หรือ null = ตอนนำ), name (ชื่ออังกฤษไม่มี "Chapter N:"), nameTh (ชื่อไทยไม่มี "บทที่ N:")
//   → ระบบประกอบเป็น "Chapter N: name" / "บทที่ N: nameTh" ให้ · nameTh = '' คือเลิกตั้งเอง กลับไปใช้ชื่อจากคำแปล
function updateChapter(id, { title, position, number, name, nameTh }) {
  const row = db
    .prepare(
      `SELECT number, title, title_th AS titleTh, title_custom AS custom, source_text AS source,
         COALESCE(edited_translation, ai_translation) AS shown FROM chapters WHERE id = ?`
    )
    .get(id);
  if (!row) return null;
  const nextNumber = number !== undefined ? number : row.number;
  let nextTitle = title ?? row.title;
  if (name !== undefined || number !== undefined) nextTitle = formatSourceTitle(nextNumber, name ?? nameOf(row.title)) || row.title;
  let nextTh = row.titleTh;
  let custom = row.custom;
  if (nameTh !== undefined && nameTh.trim()) {
    nextTh = formatThaiTitle(nextNumber, nameTh);
    custom = 1;
  } else if (nameTh !== undefined) {
    custom = 0;
    nextTh = row.shown ? translatedTitleOf(row.source, row.shown, nextNumber) : null;
  } else if (number !== undefined && row.titleTh) {
    nextTh = formatThaiTitle(nextNumber, nameOf(row.titleTh));
  }
  db.prepare(
    'UPDATE chapters SET title = ?, number = ?, title_th = ?, title_custom = ?, position = COALESCE(?, position) WHERE id = ?'
  ).run(nextTitle, nextNumber ?? null, nextTh ?? null, custom, position ?? null, id);
  return getChapter(id);
}

function setStatus(id, status, error = null) {
  db.prepare('UPDATE chapters SET status = ?, error = ? WHERE id = ?').run(status, error, id);
}

// แปลเสร็จ: เก็บคำแปลของ AI (ไม่แตะฉบับที่ผู้ใช้แก้) + ชื่อตอนภาษาไทยจากบรรทัดแรก
// คำเตือนเมื่อ AI ตกย่อหน้า (แปลสำเร็จแต่ไม่ครบ) เก็บในช่อง error ของตอนที่ status = 'done' · ครบ = null
function paragraphWarning(source, translation) {
  const sourceCount = splitParagraphs(source).length;
  const translationCount = splitParagraphs(translation).length;
  if (translationCount === sourceCount) return null;
  if (translationCount > sourceCount) return `ย่อหน้าเกิน ${translationCount - sourceCount} ย่อหน้า (ต้นฉบับ ${sourceCount} → คำแปล ${translationCount}) เทียบต้นฉบับรายย่อหน้าไม่ได้ ควรกดแปลใหม่`;
  return `ย่อหน้าหาย ${sourceCount - translationCount} ย่อหน้า (ต้นฉบับ ${sourceCount} → คำแปล ${translationCount}) ควรกดแปลใหม่`;
}

// บรรทัดหัวตอนของคำแปลถูกจัดเป็น "บทที่ N: ชื่อ" ก่อนเก็บ · ชื่อไทยที่ผู้ใช้ตั้งเอง (title_custom) ไม่ถูกทับ
function saveTranslation(id, raw, model) {
  const row = db
    .prepare(
      `SELECT source_text AS text, number, title_th AS titleTh, title_custom AS custom, manual,
         edited_translation AS edited, ai_translation AS previousAi FROM chapters WHERE id = ?`
    )
    .get(id);
  const source = row?.text ?? '';
  const translation = normalizeTranslatedHeading(source, raw, row?.number ?? null);
  // เฟส 3.9 A: ตอนที่แปลเองค้างอยู่ → รวมกัน (อ่านจาก DB ตอนบันทึก จึงรวมย่อหน้าที่พิมพ์ระหว่าง AI ทำงานด้วย)
  // เคยรวมแล้วแปลใหม่ → แยกส่วนที่พิมพ์เองออกมาก่อน แล้วรวมกับฉบับ AI ใหม่ (ไม่งั้นย่อหน้า AI เก่าค้างปนอยู่)
  const typed =
    row?.manual === 1 ? row.edited : row?.manual === 2 && row.edited && row.previousAi ? splitMerged(source, row.edited, row.previousAi) : null;
  const isManual = typed !== null;
  const merged = isManual ? mergeManual(source, typed, translation) : null;
  const mergeFailed = isManual && merged === null;
  if (merged !== null) {
    const same = merged === translation; // ไม่ได้พิมพ์อะไรไว้เลย = ใช้ฉบับ AI ล้วน
    db.prepare('UPDATE chapters SET edited_translation = ?, manual = ? WHERE id = ?').run(same ? null : merged, same ? 0 : 2, id);
  }
  const shown = merged ?? (mergeFailed ? row.edited : translation);
  const titleTh = row?.custom ? row.titleTh : translatedTitleOf(source, shown, row?.number ?? null);
  // รวมไม่ได้ แต่ฉบับ AI เดิมย่อหน้าตรงต้นฉบับ → เก็บฉบับเดิมไว้ ไม่ให้ฉบับที่ย่อหน้าเพี้ยนทับ
  // (ถ้าทับ จะแยกไม่ออกว่าย่อหน้าไหนพิมพ์เอง แปลใหม่ครั้งหน้าย่อหน้า AI เก่าจะค้าง และย้อนการรวมไม่ได้)
  const keepPreviousAi =
    mergeFailed && row.previousAi !== null && splitParagraphs(row.previousAi).length === splitParagraphs(source).length;
  if (keepPreviousAi) {
    db.prepare(
      `UPDATE chapters SET status = 'done', error = ?, queued_at = NULL, partial_translation = NULL, partial_count = NULL,
         partial_skipped = '[]' WHERE id = ?`
    ).run(`${mergeWarning(source, typed, translation)} และใช้ฉบับ AI เดิมต่อ`, id);
    return;
  }
  const warning = mergeFailed ? mergeWarning(source, row.edited, translation) : paragraphWarning(source, translation);
  db.prepare(
    `UPDATE chapters SET status = 'done', error = ?, ai_translation = ?, model = ?, translated_at = ?,
       title_th = ?, queued_at = NULL, partial_translation = NULL, partial_count = NULL, partial_skipped = '[]',
       refine_json = NULL WHERE id = ?`
  ).run(warning, translation, model ?? null, Date.now(), titleTh, id);
}

// ฉบับที่ผู้ใช้แก้ (null = ทิ้งฉบับแก้ กลับไปใช้ฉบับ AI) · ฉบับ AI ไม่ถูกแตะ
// ชื่อตอนภาษาไทยคิดใหม่จากฉบับที่ใช้แสดง · ถ้าฉบับแก้เหมือนฉบับ AI ทุกตัวอักษร เก็บเป็น null (ไม่นับว่าแก้)
function saveEdited(id, text) {
  const row = db
    .prepare(
      `SELECT source_text AS source, ai_translation AS ai, status, error, number, title_th AS titleTh,
         title_custom AS custom FROM chapters WHERE id = ?`
    )
    .get(id);
  if (!row) return null;
  const edited = text === null || text === row.ai ? null : text;
  // ทิ้งฉบับแก้ของตอนที่แปลเอง = เลิกโหมดแปลเอง (กลับเป็นยังไม่แปล)
  if (edited === null) db.prepare('UPDATE chapters SET manual = 0 WHERE id = ?').run(id);
  const shown = edited ?? row.ai ?? '';
  // คำเตือน "ย่อหน้าหาย" คิดจากฉบับที่ใช้แสดง (แก้ครบแล้ว = หายเตือน, ทิ้งฉบับแก้ = เตือนตามฉบับ AI) · ข้อความ error แบบอื่นไม่แตะ
  const isWarning =
    row.error === null || /^ย่อหน้า(?:หาย|เกิน)/.test(row.error) || (edited === null && row.error.startsWith(MERGE_FAILED));
  const error = row.status === 'done' && isWarning && shown ? paragraphWarning(row.source, shown) : row.error;
  db.prepare('UPDATE chapters SET edited_translation = ?, title_th = ?, error = ? WHERE id = ?').run(
    edited,
    row.custom ? row.titleTh : shown ? translatedTitleOf(row.source, shown, row.number ?? null) : null,
    error,
    id
  );
  return getChapter(id);
}

// เฟส 3.8 B: เริ่มแปลเอง · ใช้ได้เฉพาะตอนที่ยังไม่มีคำแปลเลย · ฉบับแก้ = สำเนาต้นฉบับ (ย่อหน้าตรงกันทุกย่อหน้า) แล้วผู้ใช้แทนทีละย่อหน้า
function startManual(id) {
  const info = db
    .prepare(
      `UPDATE chapters SET manual = 1, edited_translation = source_text, partial_translation = NULL, partial_count = NULL, partial_skipped = '[]'
       WHERE id = ? AND ai_translation IS NULL AND edited_translation IS NULL AND status NOT IN ('queued', 'translating')`
    )
    .run(id);
  return info.changes > 0 ? getChapter(id) : null;
}

// เฟส 3.9 A: รวมตอนที่แปลเองกับฉบับ AI ที่มีอยู่แล้ว (0 คำขอ) · คืน { chapter } | { error }
function mergeWithAi(id) {
  const row = db
    .prepare('SELECT source_text AS source, edited_translation AS edited, ai_translation AS ai, manual, status, error FROM chapters WHERE id = ?')
    .get(id);
  if (!row || row.manual !== 1 || row.edited === null || row.ai === null) return { error: 'ตอนนี้ไม่มีทั้งฉบับแปลเองและฉบับ AI ให้รวม' };
  const merged = mergeManual(row.source, row.edited, row.ai);
  if (merged === null) return { error: mergeWarning(row.source, row.edited, row.ai) };
  db.prepare('UPDATE chapters SET manual = 2, error = ? WHERE id = ?').run(
    row.error?.startsWith(MERGE_FAILED) ? null : row.error,
    id
  );
  return { chapter: saveEdited(id, merged) };
}

// เฟส 3.9 A: ย้อนการรวม → กลับเป็นแปลเอง · ย่อหน้าที่ต่างจาก AI (พิมพ์เอง/แก้หลังรวม) คงไว้ ที่เหลือกลับเป็นยังไม่แปล · ฉบับ AI ยังเก็บอยู่
function unmerge(id) {
  const row = db
    .prepare('SELECT source_text AS source, edited_translation AS edited, ai_translation AS ai, manual FROM chapters WHERE id = ?')
    .get(id);
  if (!row || row.manual !== 2 || row.edited === null || row.ai === null) return { error: 'ตอนนี้ไม่ได้รวมกับฉบับ AI ไว้' };
  const typed = splitMerged(row.source, row.edited, row.ai);
  if (typed === null) return { error: 'ย้อนการรวมไม่ได้ เพราะจำนวนย่อหน้าไม่ตรงกัน' };
  db.prepare('UPDATE chapters SET manual = 1 WHERE id = ?').run(id);
  return { chapter: saveEdited(id, typed) };
}

// เฟส 3 ก้อน C: เก็บคำแปลค้าง { text, count, skipped } · เก็บเฉพาะตอนที่ยังไม่มีคำแปล AI (แปลใหม่ทับของเดิมแล้วล้ม = ของเดิมยังอยู่ ไม่ต้องเก็บ)
// ได้น้อยกว่าที่ค้างไว้เดิม (เช่น แปลต่อแล้วล้มทันที) → ไม่ทับของเดิม
function savePartial(id, partial) {
  if (!partial?.text || !(partial.count > 0)) return;
  db.prepare(
    `UPDATE chapters SET partial_translation = ?, partial_count = ?, partial_skipped = ?
     WHERE id = ? AND ai_translation IS NULL AND (partial_count IS NULL OR partial_count <= ?)`
  ).run(partial.text, partial.count, JSON.stringify(partial.skipped ?? []), id, partial.count);
}

// ทิ้งคำแปลค้าง (ผู้ใช้กด "เริ่มแปลใหม่ทั้งตอน")
function clearPartial(id) {
  // ทิ้งคำแปลค้าง + ล้างข้อความ error เดิม (ที่บอกให้กด "แปลต่อ") ของตอนที่ยังไม่เคยแปลสำเร็จ
  db.prepare(
    `UPDATE chapters SET partial_translation = NULL, partial_count = NULL, partial_skipped = '[]',
       error = CASE WHEN status = 'failed' AND ai_translation IS NULL THEN NULL ELSE error END,
       status = CASE WHEN status = 'failed' AND ai_translation IS NULL THEN 'draft' ELSE status END
     WHERE id = ?`
  ).run(id);
}

// คำแปลค้างของตอน (สำหรับแปลต่อ) หรือ null
function getPartial(id) {
  const row = db
    .prepare('SELECT partial_translation AS text, partial_count AS count, partial_skipped AS skipped FROM chapters WHERE id = ?')
    .get(id);
  if (!row?.text || !(row.count > 0)) return null;
  return { text: row.text, count: row.count, skipped: parseJson(row.skipped, []) };
}

// ล้ม/ยกเลิก: ถ้าเคยแปลสำเร็จแล้ว ให้กลับเป็น done (คำแปลเดิมยังอยู่) ไม่งั้น failed/draft · partial = คำแปลค้าง (ถ้ามี)
function markFailed(id, error, partial = null) {
  // ตอนที่แปลเองอยู่: AI ล้มไม่ใช่ความล้มเหลวของตอน (ที่พิมพ์ไว้ยังใช้ได้) → ไม่ติดป้าย "แปลไม่สำเร็จ" ค้าง (หน้าเว็บแจ้งเหตุตอนนั้นแล้ว)
  db.prepare(
    `UPDATE chapters SET status = CASE WHEN ai_translation IS NOT NULL THEN 'done' WHEN manual = 1 THEN 'draft' ELSE 'failed' END,
       error = CASE WHEN manual = 1 AND ai_translation IS NULL THEN NULL ELSE ? END, queued_at = NULL WHERE id = ?`
  ).run(error, id);
  savePartial(id, partial);
}

function markCancelled(id, partial = null) {
  db.prepare(
    "UPDATE chapters SET status = CASE WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END, queued_at = NULL WHERE id = ?"
  ).run(id);
  savePartial(id, partial);
}

// ---------- ข้อเสนอเกลา (เฟส 3 ก้อน B) ----------
// { createdAt, model, basis (ข้อความที่ใช้ตอนเกลา), items: [{ index, original, text, reason }] } · null = ล้าง
function saveRefine(id, refine) {
  db.prepare('UPDATE chapters SET refine_json = ? WHERE id = ?').run(refine ? JSON.stringify(refine) : null, id);
}

// ---------- คิวแปล (Q2) ----------
// เข้าคิวได้เฉพาะตอนที่ยังไม่มีคำแปล AI และไม่ได้กำลังแปล/อยู่ในคิวแล้ว · ids = null → ทุกตอนที่เข้าเงื่อนไข
// ตอนที่แปลเองอยู่เข้าคิวเฉพาะเมื่อเลือกมาเอง (เฟส 3.9 A: ห้ามให้ AI แตะโดยผู้ใช้ไม่ได้สั่ง)
// คืนจำนวนตอนที่เพิ่งเข้าคิว
function enqueue(seriesId, ids = null) {
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT id, manual FROM chapters WHERE series_id = ? AND ai_translation IS NULL AND status IN ('draft', 'failed')
       ORDER BY position, id`
    )
    .all(seriesId)
    .filter((row) => (ids ? ids.includes(row.id) : row.manual !== 1));
  const update = db.prepare("UPDATE chapters SET status = 'queued', queued_at = ?, error = NULL WHERE id = ?");
  db.transaction(() => rows.forEach((row) => update.run(now, row.id)))();
  return rows.length;
}

// เอาออกจากคิวทั้งหมด (ตอนที่กำลังแปลอยู่ไม่แตะ — ตัวทำงานคิวจัดการเองตอนยกเลิก)
function dequeueAll(seriesId) {
  return db
    .prepare(
      `UPDATE chapters SET status = CASE WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END, queued_at = NULL
       WHERE series_id = ? AND status = 'queued'`
    )
    .run(seriesId).changes;
}

// เอาตอนเดียวออกจากคิว (เช่น ผู้ใช้กดแปลตอนนี้เองระหว่างที่รอคิว)
function dequeueOne(id) {
  db.prepare('UPDATE chapters SET queued_at = NULL WHERE id = ?').run(id);
}

// เรื่องที่ต้องทำต่อ = เรื่องที่มีตอนเข้าคิวก่อนสุด · คืนตอนในคิวของเรื่องนั้นเรียงตามลำดับตอน (มีต้นฉบับ)
function nextQueuedSeries() {
  return db.prepare("SELECT series_id AS seriesId FROM chapters WHERE status = 'queued' ORDER BY queued_at, position, id LIMIT 1").get()?.seriesId ?? null;
}

function listQueued(seriesId) {
  return db
    .prepare(
      `SELECT id, position, title, source_text AS sourceText, (partial_translation IS NOT NULL) AS hasPartial FROM chapters
       WHERE series_id = ? AND status = 'queued' ORDER BY position, id`
    )
    .all(seriesId)
    .map((row) => ({ ...row, hasPartial: Boolean(row.hasPartial) }));
}

// ตอนที่กำลังแปลแบบคิวแล้วต้องกลับเข้าคิว (เช่น โควตาหมด รอรีเซ็ต)
function requeue(id) {
  db.prepare("UPDATE chapters SET status = 'queued' WHERE id = ? AND queued_at IS NOT NULL").run(id);
}

// สรุปคิวของเรื่อง: { queued, translating }
function queueCounts(seriesId) {
  const rows = db
    .prepare('SELECT status, COUNT(*) AS n FROM chapters WHERE series_id = ? AND queued_at IS NOT NULL GROUP BY status')
    .all(seriesId);
  const count = (status) => rows.find((r) => r.status === status)?.n ?? 0;
  return { queued: count('queued'), translating: count('translating') };
}

// ตอนที่ยังไม่แปลและเข้าคิวได้ (ใช้บอกล่วงหน้าว่าต้องใช้กี่คำขอ)
function listUntranslated(seriesId) {
  return db
    .prepare(
      `SELECT id, LENGTH(source_text) AS sourceLength FROM chapters
       WHERE series_id = ? AND ai_translation IS NULL AND manual <> 1 AND status IN ('draft', 'failed') ORDER BY position, id`
    )
    .all(seriesId);
}

function markRead(id) {
  db.prepare('UPDATE chapters SET read_at = COALESCE(read_at, ?) WHERE id = ?').run(Date.now(), id);
}

// ลบตอน + ล้างตำแหน่งที่อ่านล่าสุดถ้าชี้มาที่ตอนนี้
const deleteTx = db.transaction((id) => {
  db.prepare('UPDATE series SET last_read_chapter_id = NULL, last_read_percent = 0 WHERE last_read_chapter_id = ?').run(id);
  return db.prepare('DELETE FROM chapters WHERE id = ?').run(id).changes > 0;
});

function deleteChapter(id) {
  return deleteTx(id);
}

module.exports = {
  listChapters,
  saveSummary,
  setSummary,
  previousSummaryFor,
  getChapter,
  getChapterRow,
  listTexts,
  listBook,
  listSources,
  listTranslatedSources,
  listTranslatedIds,
  numberAt,
  latestTranslated,
  listExtras,
  setCustomTitle,
  inTransaction,
  listHashes,
  listNumbers,
  startManual,
  mergeWithAi,
  unmerge,
  addChapters,
  sortByNumber,
  ensureChapter,
  updateChapter,
  setStatus,
  saveTranslation,
  saveEdited,
  markFailed,
  markCancelled,
  savePartial,
  clearPartial,
  getPartial,
  saveRefine,
  markRead,
  deleteChapter,
  enqueue,
  dequeueAll,
  dequeueOne,
  nextQueuedSeries,
  listQueued,
  requeue,
  queueCounts,
  listUntranslated,
};
