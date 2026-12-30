// ตอนของแต่ละเรื่อง (ตาราง chapters)
const db = require('./client');
const rowCache = require('./rowCache');
const { currentOwner } = require('../services/owner');
const { translatedTitleOf, normalizeTranslatedHeading } = require('../utils/chapters');
const { parseHeading, formatSourceTitle, formatThaiTitle } = require('../utils/chapterTitle');
const { splitParagraphs } = require('../utils/paragraphs');
const { alignChapter, describeProblems } = require('../utils/paragraphAlign');

// คอลัมน์สำหรับรายการตอน (ไม่ดึงข้อความยาว)
const LIST_COLUMNS = `id, series_id AS seriesId, position, number, title, title_th AS titleTh, title_custom AS titleCustom, status, error, model,
  translated_at AS translatedAt, read_at AS readAt, created_at AS createdAt,
  (ai_translation IS NOT NULL OR (manual = 1 AND edited_translation IS NOT NULL)) AS hasTranslation, (edited_translation IS NOT NULL) AS hasEdit,
  manual, LENGTH(source_text) AS sourceLength, partial_count AS partialCount,
  (SELECT COUNT(*) FROM chapter_flags f WHERE f.chapter_id = chapters.id AND f.resolved_at IS NULL) AS flagCount`;

// ---------- อ่านซ้ำไม่ดึงซ้ำ (Postgres เท่านั้น · ดู rowCache.js) ----------
// แยกเป็น 3 ชุดเพราะเปลี่ยนไม่พร้อมกัน: รายการตอน (เล็ก เปลี่ยนบ่อย) · คำแปลที่แสดง · ต้นฉบับ (ใหญ่ ไม่เปลี่ยนหลังเพิ่มตอน)
const VERSION = rowCache.rowVersion('chapters');
const LIST_VERSION = `${VERSION} || '/' || (SELECT COUNT(*) FROM chapter_flags f WHERE f.chapter_id = chapters.id AND f.resolved_at IS NULL)::text`;
const SHOWN = 'COALESCE(edited_translation, ai_translation)';
const TRANSLATED = `AND ${SHOWN} IS NOT NULL`; // ข้อความยาวดึงเฉพาะตอนที่แปลแล้ว (ไม่มีหน้าไหนใช้ของตอนที่ยังไม่แปล)
const storyRows = (kind, seriesId, version, columns, only = '') =>
  rowCache.many({
    key: `${kind}:${seriesId}`,
    versions: `SELECT id, ${version} AS v, ROW_NUMBER() OVER (ORDER BY position, id) AS n FROM chapters WHERE series_id = ? AND deleted_at IS NULL ${only}`,
    params: [seriesId],
    rows: `SELECT ${columns}, ${version} AS v FROM chapters`,
  });
const listRows = (seriesId) => storyRows('list', seriesId, LIST_VERSION, `${LIST_COLUMNS}, (${SHOWN} IS NOT NULL) AS hasText`);
const textById = async (seriesId) => new Map((await storyRows('text', seriesId, VERSION, `id, ${SHOWN} AS text`, TRANSLATED)).map((r) => [r.id, r.text]));
const sourceById = async (seriesId) => new Map((await storyRows('source', seriesId, 'source_hash', 'id, source_text AS source', TRANSLATED)).map((r) => [r.id, r.source]));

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
async function manualCounts(id) {
  const row = await db.get('SELECT source_text AS source, edited_translation AS edited FROM chapters WHERE id = ?', [id]);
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

// จำผลนับไว้ตามรุ่นของแถว (ต้องอ่านข้อความเต็มสองฉบับต่อตอน)
const countsSeen = new Map(); // id → { v, counts }
async function countsOf(row) {
  const seen = countsSeen.get(row.id);
  if (seen?.v === row.v) return seen.counts;
  const counts = await manualCounts(row.id);
  if (countsSeen.size > 2000) countsSeen.clear();
  countsSeen.set(row.id, { v: row.v, counts });
  return counts;
}

async function listChapters(seriesId) {
  if (rowCache.enabled()) {
    const out = [];
    for (const row of await listRows(seriesId)) {
      const { v: _v, hasText: _hasText, ...columns } = row;
      const c = toListItem(columns);
      out.push(c.manual && c.hasEdit ? { ...c, manualCounts: { ...(await countsOf(row)) } } : c);
    }
    return out;
  }
  const rows = (await db.all(`SELECT ${LIST_COLUMNS} FROM chapters WHERE series_id = ? AND deleted_at IS NULL ORDER BY position, id`, [seriesId])).map(toListItem);
  const out = [];
  for (const c of rows) out.push(c.manual && c.hasEdit ? { ...c, manualCounts: await manualCounts(c.id) } : c);
  return out;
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
async function getChapter(id) {
  const row = await db.get(
    `SELECT ${LIST_COLUMNS}, source_text AS sourceText, ai_translation AS aiTranslation,
      edited_translation AS editedTranslation, summary,
      partial_translation AS partialTranslation, partial_skipped AS partialSkippedJson, refine_json AS refineJson
     FROM chapters WHERE id = ? AND deleted_at IS NULL AND series_id IN (SELECT id FROM series WHERE owner_id = ?)`,
    [id, currentOwner()]
  );
  if (!row) return null;
  const neighbour = async (op, order) =>
    (
      await db.get(
        `SELECT id FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND (position ${op} ? OR (position = ? AND id ${op} ?))
         ORDER BY position ${order}, id ${order} LIMIT 1`,
        [row.seriesId, row.position, row.position, row.id]
      )
    )?.id ?? null;
  const { partialSkippedJson, refineJson, ...rest } = row;
  return {
    ...toListItem(rest),
    partialSkipped: parseJson(partialSkippedJson, []),
    refine: parseJson(refineJson, null),
    prevId: await neighbour('<', 'DESC'),
    nextId: await neighbour('>', 'ASC'),
  };
}

// ข้อความทุกตอนที่แปลแล้วของเรื่อง (ค้น-แทนที่ / สำนวน / สำรวจตัวละคร) เรียงตามลำดับตอน · text = ฉบับที่ใช้แสดง (แก้ ?? AI)
async function listTexts(seriesId) {
  if (rowCache.enabled()) {
    const rows = await listRows(seriesId);
    const sources = await sourceById(seriesId);
    const texts = await textById(seriesId);
    return rows
      .filter((r) => sources.has(r.id) && texts.has(r.id))
      .map((r) => ({ id: r.id, position: r.position, title: r.title, titleTh: r.titleTh, sourceText: sources.get(r.id), text: texts.get(r.id), hasEdit: Boolean(r.hasEdit) }));
  }
  const rows = await db.all(
    `SELECT id, position, title, title_th AS titleTh, source_text AS sourceText,
       COALESCE(edited_translation, ai_translation) AS text, (edited_translation IS NOT NULL) AS hasEdit
     FROM chapters WHERE series_id = ? AND deleted_at IS NULL ${TRANSLATED} ORDER BY position, id`,
    [seriesId]
  );
  return rows.map((row) => ({ ...row, hasEdit: Boolean(row.hasEdit) }));
}

// ดาวน์โหลด (เฟส 4.2): ข้อความที่แสดง + ชื่อตอน · เงื่อนไข hasTranslation ต้องตรงกับ LIST_COLUMNS
async function listBook(seriesId) {
  if (rowCache.enabled()) {
    const rows = await listRows(seriesId);
    const texts = await textById(seriesId);
    return rows
      .map((r) => ({ id: r.id, title: r.title, titleTh: r.titleTh, titleCustom: r.titleCustom, text: texts.get(r.id) ?? null, hasTranslation: Boolean(r.hasTranslation) }));
  }
  const rows = await db.all(
    `SELECT id, title, title_th AS titleTh, title_custom AS titleCustom, COALESCE(edited_translation, ai_translation) AS text,
       (ai_translation IS NOT NULL OR (manual = 1 AND edited_translation IS NOT NULL)) AS hasTranslation
     FROM chapters WHERE series_id = ? AND deleted_at IS NULL ORDER BY position, id`,
    [seriesId]
  );
  return rows.map((row) => ({ ...row, hasTranslation: Boolean(row.hasTranslation) }));
}

// สรุปตอน + ชื่อตอนที่ผู้ใช้ตั้งเอง (ค้น-แทนที่ชื่อ: สองที่นี้ไม่อยู่ในคำแปล)
function listExtras(seriesId) {
  return db.all('SELECT id, summary, CASE WHEN title_custom = 1 THEN title_th END AS customTitle FROM chapters WHERE series_id = ? AND deleted_at IS NULL ORDER BY position, id', [seriesId]);
}
async function setCustomTitle(id, titleTh) {
  await db.run('UPDATE chapters SET title_th = ? WHERE id = ? AND title_custom = 1', [titleTh, id]);
}
// ทำหลายอย่างให้สำเร็จทั้งหมดหรือไม่เปลี่ยนเลย · fn เป็น async ได้ (ห้ามรอเน็ตข้างใน)
const inTransaction = (fn) => db.tx(fn);

// กันสปอยล์: ต้นฉบับเฉพาะตอนที่มีคำแปลแล้ว (นับว่าตัวละคร/ศัพท์เจอในบทไหน)
async function listTranslatedSources(seriesId) {
  if (rowCache.enabled()) {
    const rows = await listRows(seriesId);
    const sources = await sourceById(seriesId);
    return rows.filter((r) => r.hasText && sources.has(r.id)).map((r) => ({ id: r.id, number: r.number, sourceText: sources.get(r.id) }));
  }
  return db.all(
    `SELECT id, number, source_text AS sourceText FROM chapters
     WHERE series_id = ? AND deleted_at IS NULL AND COALESCE(edited_translation, ai_translation) IS NOT NULL ORDER BY position, id`,
    [seriesId]
  );
}
// บทที่ตอนนี้อยู่ (กันสปอยล์): เลขบทของตัวเอง · ตอนไม่มีเลข = บทก่อนหน้าที่มีเลข · ตอนนำ = 0
async function numberAt(id) {
  const row = await db.get('SELECT series_id AS seriesId, position, number FROM chapters WHERE id = ?', [id]);
  if (!row) return null;
  if (row.number !== null) return row.number;
  return (
    (
      await db.get(
        'SELECT number FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND number IS NOT NULL AND (position < ? OR (position = ? AND id < ?)) ORDER BY position DESC, id DESC LIMIT 1',
        [row.seriesId, row.position, row.position, id]
      )
    )?.number ?? 0
  );
}
// บทล่าสุดที่แปลแล้ว (0 = ยังไม่มี)
async function latestTranslated(seriesId) {
  return (await db.get('SELECT MAX(number) AS n FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND COALESCE(edited_translation, ai_translation) IS NOT NULL', [seriesId]))?.n ?? 0;
}

// ต้นฉบับทุกตอน
function listSources(seriesId) {
  return db.all('SELECT id, number, source_text AS sourceText FROM chapters WHERE series_id = ? AND deleted_at IS NULL ORDER BY position, id', [seriesId]);
}

// ตอนเดียวสำหรับใช้ภายใน server (มีต้นฉบับ)
async function getChapterRow(id) {
  const row = await db.get(
    `SELECT id, series_id AS seriesId, source_text AS sourceText, status, (ai_translation IS NOT NULL) AS hasTranslation
     FROM chapters WHERE id = ? AND deleted_at IS NULL AND series_id IN (SELECT id FROM series WHERE owner_id = ?)`,
    [id, currentOwner()]
  );
  return row ? { ...row, hasTranslation: Boolean(row.hasTranslation) } : null;
}

// ---------- สรุปตอน (เฟส 3) ----------
// สรุปที่ AI เขียนท้ายคำแปล ใช้เป็นบริบทตอนแปลตอนถัดไป · ว่าง = ไม่แตะของเดิม (เช่น ดึงจากแคช)
const MAX_SUMMARY = 1000;
async function saveSummary(id, summary) {
  const text = typeof summary === 'string' ? summary.trim().slice(0, MAX_SUMMARY) : '';
  if (text) await db.run('UPDATE chapters SET summary = ? WHERE id = ?', [text, id]);
}

// ผู้ใช้แก้สรุปเอง ('' = ลบสรุป)
async function setSummary(id, summary) {
  const text = typeof summary === 'string' ? summary.trim().slice(0, MAX_SUMMARY) : '';
  await db.run('UPDATE chapters SET summary = ? WHERE id = ?', [text || null, id]);
}

// สรุปของตอนก่อนหน้า (ตามลำดับตอน) · ตอนก่อนหน้าไม่มีสรุป = '' (ไม่ข้ามไปใช้สรุปที่เก่ากว่า เพราะเนื้อเรื่องอาจไม่ต่อกัน)
async function previousSummaryFor(id) {
  const row = await db.get('SELECT series_id AS seriesId, position FROM chapters WHERE id = ?', [id]);
  if (!row) return '';
  const prev = await db.get(
    `SELECT summary FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND (position < ? OR (position = ? AND id < ?))
     ORDER BY position DESC, id DESC LIMIT 1`,
    [row.seriesId, row.position, row.position, id]
  );
  return prev?.summary ?? '';
}

// hash ต้นฉบับของทุกตอนในเรื่อง (ใช้บอกว่าตอนไหนซ้ำก่อนบันทึก)
async function listHashes(seriesId) {
  return (await db.all('SELECT source_hash AS hash FROM chapters WHERE series_id = ?', [seriesId])).map((r) => r.hash);
}

// ลายนิ้วมือของ "ตอนไหนแปลแล้ว ต้นฉบับอะไร เลขบทอะไร" · เปลี่ยน = ต้องคิดสถิติตัวละครใหม่ (Postgres คืนแค่ค่าเดียว ไม่ส่งทั้งรายการ)
async function translatedStamp(seriesId) {
  const where = `WHERE series_id = ? AND deleted_at IS NULL AND ${SHOWN} IS NOT NULL`;
  if (rowCache.enabled()) {
    const row = await db.get(`SELECT md5(string_agg(id::text || ':' || COALESCE(number::text, '') || ':' || source_hash, ',' ORDER BY position, id)) AS stamp FROM chapters ${where}`, [seriesId]);
    return row.stamp ?? '';
  }
  return JSON.stringify(await db.all(`SELECT id, number, source_hash AS hash FROM chapters ${where} ORDER BY position, id`, [seriesId]));
}

// hash ของตอนในถังขยะ (ดูก่อนเพิ่มตอน: บอกว่าตอนนี้อยู่ในถัง กู้คืนแทนการเพิ่มใหม่)
async function listTrashHashes(seriesId) {
  return (await db.all('SELECT source_hash AS hash FROM chapters WHERE series_id = ? AND deleted_at IS NOT NULL', [seriesId])).map((r) => r.hash);
}

// เลขบทที่มีอยู่แล้วในเรื่อง (ไม่นับตอนนำ number = null)
async function listNumbers(seriesId) {
  return (await db.all('SELECT number FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND number IS NOT NULL', [seriesId])).map((r) => r.number);
}

const findByHash = async (seriesId, hash) => (await db.get('SELECT id, title, deleted_at AS deletedAt FROM chapters WHERE series_id = ? AND source_hash = ?', [seriesId, hash])) || null;

const nextPosition = async (seriesId) => ((await db.get('SELECT MAX(position) AS max FROM chapters WHERE series_id = ?', [seriesId])).max ?? 0) + 1;

// เพิ่มหลายตอนต่อท้ายเรื่อง ตอนที่ต้นฉบับซ้ำของเดิมจะถูกข้าม
// คืน { added: [ตอน], duplicates: [{ title, existingId }] }
const addChaptersTx = (seriesId, chapters) =>
  db.tx(async () => {
    const added = [];
    const duplicates = [];
    const seen = new Set();
    let position = await nextPosition(seriesId);
    for (const chapter of chapters) {
      const existing = await findByHash(seriesId, chapter.hash);
      if (existing || seen.has(chapter.hash)) {
        duplicates.push({ title: chapter.title, existingId: existing?.id ?? null, ...(existing?.deletedAt ? { inTrash: true } : {}) });
        continue;
      }
      seen.add(chapter.hash);
      const { id } = await db.get(
        `INSERT INTO chapters (series_id, position, number, title, source_text, source_hash, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', ?) RETURNING id`,
        [seriesId, position, chapter.number ?? null, chapter.title, chapter.text, chapter.hash, Date.now()]
      );
      position += 1;
      added.push(id);
    }
    if (added.length) await sortByNumber(seriesId);
    const rows = [];
    for (const id of added) rows.push(toListItem(await db.get(`SELECT ${LIST_COLUMNS} FROM chapters WHERE id = ?`, [id])));
    return { added: rows, duplicates };
  });

// เรียงตอนตามเลขบท (เพิ่มบท 62 ก่อนแล้วค่อยเพิ่มบท 17 → 17 ขึ้นก่อน)
// ตอนที่ไม่มีเลขบทอยู่ต่อจากตอนที่มีเลขที่อยู่ก่อนหน้ามันเดิม · เรียงแบบคงลำดับเดิมเมื่อเลขเท่ากัน
function sortByNumber(seriesId) {
  return db.tx(async () => {
  const rows = await db.all('SELECT id, position, number FROM chapters WHERE series_id = ? AND deleted_at IS NULL ORDER BY position, id', [seriesId]);
  let lastKey = -Infinity;
  const keyed = rows.map((row, index) => {
    if (row.number != null) lastKey = row.number;
    return { ...row, key: row.number ?? lastKey, index };
  });
  keyed.sort((a, b) => a.key - b.key || a.index - b.index);
  let changed = 0;
  for (const [i, row] of keyed.entries()) {
    if (row.position !== i + 1) {
      await db.run('UPDATE chapters SET position = ? WHERE id = ?', [i + 1, row.id]);
      changed += 1;
    }
  }
  return changed;
  });
}

function addChapters(seriesId, chapters) {
  return addChaptersTx(seriesId, chapters);
}

// มีตอนนี้อยู่แล้ว (เช่นแปลจากหน้าแปลด่วนซ้ำ) → คืนตอนเดิม ไม่งั้นเพิ่มใหม่
async function ensureChapter(seriesId, chapter) {
  const existing = await findByHash(seriesId, chapter.hash);
  if (existing?.deletedAt) await restoreChapter(existing.id);
  if (existing) return existing.id;
  return (await addChapters(seriesId, [chapter])).added[0]?.id ?? null;
}

// แก้ข้อมูลตอน · ส่งเฉพาะช่องที่จะแก้
//   title: ชื่อต้นฉบับเต็ม (แบบเดิม) · position: ลำดับ
//   number (จำนวนเต็ม ≥ 0 หรือ null = ตอนนำ), name (ชื่ออังกฤษไม่มี "Chapter N:"), nameTh (ชื่อไทยไม่มี "บทที่ N:")
//   → ระบบประกอบเป็น "Chapter N: name" / "บทที่ N: nameTh" ให้ · nameTh = '' คือเลิกตั้งเอง กลับไปใช้ชื่อจากคำแปล
function updateChapter(id, fields) {
  return db.tx(() => updateChapterTx(id, fields));
}
async function updateChapterTx(id, { title, position, number, name, nameTh }) {
  const row = await db.get(
    `SELECT number, title, title_th AS titleTh, title_custom AS custom, source_text AS source,
       COALESCE(edited_translation, ai_translation) AS shown FROM chapters WHERE id = ?`,
    [id]
  );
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
  await db.run('UPDATE chapters SET title = ?, number = ?, title_th = ?, title_custom = ?, position = COALESCE(?, position) WHERE id = ?', [
    nextTitle,
    nextNumber ?? null,
    nextTh ?? null,
    custom,
    position ?? null,
    id,
  ]);
  return getChapter(id);
}

async function setStatus(id, status, error = null) {
  await db.run('UPDATE chapters SET status = ?, error = ? WHERE id = ?', [status, error, id]);
}

// แปลเสร็จ: เก็บคำแปลของ AI (ไม่แตะฉบับที่ผู้ใช้แก้) + ชื่อตอนภาษาไทยจากบรรทัดแรก
// คำเตือนเมื่อ AI ตกย่อหน้า (แปลสำเร็จแต่ไม่ครบ) เก็บในช่อง error ของตอนที่ status = 'done' · ครบ = null
// 2 ธ.ค. 2026: บอกตำแหน่งด้วย (ตัวจับคู่ utils/paragraphAlign) + จับ "จำนวนเท่ากันแต่คู่เลื่อน" ที่นับอย่างเดียวมองไม่เห็น
// ตำแหน่งเป็นการเดา จึงใช้คำว่า "น่าจะ" · ซ่อมเฉพาะจุดได้ในโต๊ะนักแปล ไม่ต้องแปลใหม่ทั้งบท
function paragraphWarning(source, translation) {
  const { problems, sourceCount, translationCount } = alignChapter(source, translation);
  if (translationCount === sourceCount && !problems.length) return null;
  const where = describeProblems(problems);
  const hint = where ? ` · น่าจะเป็น: ${where} (ซ่อมเฉพาะจุดได้ในโต๊ะนักแปล)` : ' ควรกดแปลใหม่';
  if (translationCount > sourceCount) return `ย่อหน้าเกิน ${translationCount - sourceCount} ย่อหน้า (ต้นฉบับ ${sourceCount} → คำแปล ${translationCount})${hint}`;
  if (translationCount < sourceCount) return `ย่อหน้าหาย ${sourceCount - translationCount} ย่อหน้า (ต้นฉบับ ${sourceCount} → คำแปล ${translationCount})${hint}`;
  return `ย่อหน้าเลื่อน (จำนวนเท่ากันแต่คู่ไม่ตรง)${hint}`;
}
const WARNING_PREFIX = /^ย่อหน้า(?:หาย|เกิน|เลื่อน)/;

// บรรทัดหัวตอนของคำแปลถูกจัดเป็น "บทที่ N: ชื่อ" ก่อนเก็บ · ชื่อไทยที่ผู้ใช้ตั้งเอง (title_custom) ไม่ถูกทับ
function saveTranslation(id, raw, model) {
  return db.tx(() => saveTranslationTx(id, raw, model));
}
async function saveTranslationTx(id, raw, model) {
  const row = await db.get(
    `SELECT source_text AS text, number, title_th AS titleTh, title_custom AS custom, manual,
       edited_translation AS edited, ai_translation AS previousAi FROM chapters WHERE id = ?`,
    [id]
  );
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
    await db.run('UPDATE chapters SET edited_translation = ?, manual = ? WHERE id = ?', [same ? null : merged, same ? 0 : 2, id]);
  }
  const shown = merged ?? (mergeFailed ? row.edited : translation);
  const titleTh = row?.custom ? row.titleTh : translatedTitleOf(source, shown, row?.number ?? null);
  // รวมไม่ได้ แต่ฉบับ AI เดิมย่อหน้าตรงต้นฉบับ → เก็บฉบับเดิมไว้ ไม่ให้ฉบับที่ย่อหน้าเพี้ยนทับ
  // (ถ้าทับ จะแยกไม่ออกว่าย่อหน้าไหนพิมพ์เอง แปลใหม่ครั้งหน้าย่อหน้า AI เก่าจะค้าง และย้อนการรวมไม่ได้)
  const keepPreviousAi =
    mergeFailed && row.previousAi !== null && splitParagraphs(row.previousAi).length === splitParagraphs(source).length;
  if (keepPreviousAi) {
    await db.run(
      `UPDATE chapters SET status = 'done', error = ?, queued_at = NULL, partial_translation = NULL, partial_count = NULL,
         partial_skipped = '[]' WHERE id = ?`,
      [`${mergeWarning(source, typed, translation)} และใช้ฉบับ AI เดิมต่อ`, id]
    );
    return;
  }
  const warning = mergeFailed ? mergeWarning(source, row.edited, translation) : paragraphWarning(source, translation);
  // จดทุกครั้งที่ย่อหน้าไม่ตรง (ดูย้อนหลังได้ใน log ของ server ว่าผิดแบบไหน บทไหน โมเดลไหน)
  if (warning && !mergeFailed) console.log(`📐 ย่อหน้าไม่ตรง ตอน ${id} (บท ${row.number ?? '-'}, ${model ?? 'ไม่ทราบโมเดล'}): ${warning}`);
  await db.run(
    `UPDATE chapters SET status = 'done', error = ?, ai_translation = ?, model = ?, translated_at = ?,
       title_th = ?, queued_at = NULL, partial_translation = NULL, partial_count = NULL, partial_skipped = '[]',
       refine_json = NULL WHERE id = ?`,
    [warning, translation, model ?? null, Date.now(), titleTh, id]
  );
}

// ฉบับที่ผู้ใช้แก้ (null = ทิ้งฉบับแก้ กลับไปใช้ฉบับ AI) · ฉบับ AI ไม่ถูกแตะ
// ชื่อตอนภาษาไทยคิดใหม่จากฉบับที่ใช้แสดง · ถ้าฉบับแก้เหมือนฉบับ AI ทุกตัวอักษร เก็บเป็น null (ไม่นับว่าแก้)
function saveEdited(id, text) {
  return db.tx(() => saveEditedTx(id, text));
}
async function saveEditedTx(id, text) {
  const row = await db.get(
    `SELECT source_text AS source, ai_translation AS ai, status, error, number, title_th AS titleTh,
       title_custom AS custom FROM chapters WHERE id = ?`,
    [id]
  );
  if (!row) return null;
  const edited = text === null || text === row.ai ? null : text;
  // ทิ้งฉบับแก้ของตอนที่แปลเอง = เลิกโหมดแปลเอง (กลับเป็นยังไม่แปล)
  if (edited === null) await db.run('UPDATE chapters SET manual = 0 WHERE id = ?', [id]);
  const shown = edited ?? row.ai ?? '';
  // คำเตือน "ย่อหน้าหาย" คิดจากฉบับที่ใช้แสดง (แก้ครบแล้ว = หายเตือน, ทิ้งฉบับแก้ = เตือนตามฉบับ AI) · ข้อความ error แบบอื่นไม่แตะ
  const isWarning =
    row.error === null || WARNING_PREFIX.test(row.error) || (edited === null && row.error.startsWith(MERGE_FAILED));
  const error = row.status === 'done' && isWarning && shown ? paragraphWarning(row.source, shown) : row.error;
  await db.run('UPDATE chapters SET edited_translation = ?, title_th = ?, error = ? WHERE id = ?', [
    edited,
    row.custom ? row.titleTh : shown ? translatedTitleOf(row.source, shown, row.number ?? null) : null,
    error,
    id,
  ]);
  return getChapter(id);
}

// เฟส 3.8 B: เริ่มแปลเอง · ใช้ได้เฉพาะตอนที่ยังไม่มีคำแปลเลย · ฉบับแก้ = สำเนาต้นฉบับ (ย่อหน้าตรงกันทุกย่อหน้า) แล้วผู้ใช้แทนทีละย่อหน้า
async function startManual(id) {
  // ตอนที่ AI เคยแปลล้ม: เริ่มแปลเองแล้วไม่ใช่ตอนที่ล้มอีกต่อไป → ล้างสถานะ failed + ข้อความ error เดิม (เหมือน markFailed ของตอนแปลเอง)
  const info = await db.run(
    `UPDATE chapters SET manual = 1, edited_translation = source_text, partial_translation = NULL, partial_count = NULL, partial_skipped = '[]',
       status = 'draft', error = NULL
     WHERE id = ? AND ai_translation IS NULL AND edited_translation IS NULL AND status NOT IN ('queued', 'translating')`,
    [id]
  );
  return info.changes > 0 ? getChapter(id) : null;
}

// เฟส 3.9 A: รวมตอนที่แปลเองกับฉบับ AI ที่มีอยู่แล้ว (0 คำขอ) · คืน { chapter } | { error }
function mergeWithAi(id) {
  return db.tx(async () => {
  const row = await db.get('SELECT source_text AS source, edited_translation AS edited, ai_translation AS ai, manual, status, error FROM chapters WHERE id = ?', [id]);
  if (!row || row.manual !== 1 || row.edited === null || row.ai === null) return { error: 'ตอนนี้ไม่มีทั้งฉบับแปลเองและฉบับ AI ให้รวม' };
  const merged = mergeManual(row.source, row.edited, row.ai);
  if (merged === null) return { error: mergeWarning(row.source, row.edited, row.ai) };
  await db.run('UPDATE chapters SET manual = 2, error = ? WHERE id = ?', [row.error?.startsWith(MERGE_FAILED) ? null : row.error, id]);
  return { chapter: await saveEdited(id, merged) };
  });
}

// เฟส 3.9 A: ย้อนการรวม → กลับเป็นแปลเอง · ย่อหน้าที่ต่างจาก AI (พิมพ์เอง/แก้หลังรวม) คงไว้ ที่เหลือกลับเป็นยังไม่แปล · ฉบับ AI ยังเก็บอยู่
function unmerge(id) {
  return db.tx(async () => {
  const row = await db.get('SELECT source_text AS source, edited_translation AS edited, ai_translation AS ai, manual FROM chapters WHERE id = ?', [id]);
  if (!row || row.manual !== 2 || row.edited === null || row.ai === null) return { error: 'ตอนนี้ไม่ได้รวมกับฉบับ AI ไว้' };
  const typed = splitMerged(row.source, row.edited, row.ai);
  if (typed === null) return { error: 'ย้อนการรวมไม่ได้ เพราะจำนวนย่อหน้าไม่ตรงกัน' };
  await db.run('UPDATE chapters SET manual = 1 WHERE id = ?', [id]);
  return { chapter: await saveEdited(id, typed) };
  });
}

// เฟส 3 ก้อน C: เก็บคำแปลค้าง { text, count, skipped } · เก็บเฉพาะตอนที่ยังไม่มีคำแปล AI (แปลใหม่ทับของเดิมแล้วล้ม = ของเดิมยังอยู่ ไม่ต้องเก็บ)
// ได้น้อยกว่าที่ค้างไว้เดิม (เช่น แปลต่อแล้วล้มทันที) → ไม่ทับของเดิม
async function savePartial(id, partial) {
  if (!partial?.text || !(partial.count > 0)) return;
  await db.run(
    `UPDATE chapters SET partial_translation = ?, partial_count = ?, partial_skipped = ?
     WHERE id = ? AND ai_translation IS NULL AND (partial_count IS NULL OR partial_count <= ?)`,
    [partial.text, partial.count, JSON.stringify(partial.skipped ?? []), id, partial.count]
  );
}

// ทิ้งคำแปลค้าง (ผู้ใช้กด "เริ่มแปลใหม่ทั้งตอน")
async function clearPartial(id) {
  // ทิ้งคำแปลค้าง + ล้างข้อความ error เดิม (ที่บอกให้กด "แปลต่อ") ของตอนที่ยังไม่เคยแปลสำเร็จ
  await db.run(
    `UPDATE chapters SET partial_translation = NULL, partial_count = NULL, partial_skipped = '[]',
       error = CASE WHEN status = 'failed' AND ai_translation IS NULL THEN NULL ELSE error END,
       status = CASE WHEN status = 'failed' AND ai_translation IS NULL THEN 'draft' ELSE status END
     WHERE id = ?`,
    [id]
  );
}

// คำแปลค้างของตอน (สำหรับแปลต่อ) หรือ null
async function getPartial(id) {
  const row = await db.get('SELECT partial_translation AS text, partial_count AS count, partial_skipped AS skipped FROM chapters WHERE id = ?', [id]);
  if (!row?.text || !(row.count > 0)) return null;
  return { text: row.text, count: row.count, skipped: parseJson(row.skipped, []) };
}

// ล้ม/ยกเลิก: ถ้าเคยแปลสำเร็จแล้ว ให้กลับเป็น done (คำแปลเดิมยังอยู่) ไม่งั้น failed/draft · partial = คำแปลค้าง (ถ้ามี)
function markFailed(id, error, partial = null) {
  // ตอนที่แปลเองอยู่: AI ล้มไม่ใช่ความล้มเหลวของตอน (ที่พิมพ์ไว้ยังใช้ได้) → ไม่ติดป้าย "แปลไม่สำเร็จ" ค้าง (หน้าเว็บแจ้งเหตุตอนนั้นแล้ว)
  return db.tx(async () => {
    await db.run(
      `UPDATE chapters SET status = CASE WHEN ai_translation IS NOT NULL THEN 'done' WHEN manual = 1 THEN 'draft' ELSE 'failed' END,
         error = CASE WHEN manual = 1 AND ai_translation IS NULL THEN NULL ELSE ? END, queued_at = NULL WHERE id = ?`,
      [error, id]
    );
    await savePartial(id, partial);
  });
}

function markCancelled(id, partial = null) {
  return db.tx(async () => {
    await db.run("UPDATE chapters SET status = CASE WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END, queued_at = NULL WHERE id = ?", [id]);
    await savePartial(id, partial);
  });
}

// ---------- ข้อเสนอเกลา (เฟส 3 ก้อน B) ----------
// { createdAt, model, basis (ข้อความที่ใช้ตอนเกลา), items: [{ index, original, text, reason }] } · null = ล้าง
async function saveRefine(id, refine) {
  await db.run('UPDATE chapters SET refine_json = ? WHERE id = ?', [refine ? JSON.stringify(refine) : null, id]);
}

// ---------- คิวแปล (Q2) ----------
// เข้าคิวได้เฉพาะตอนที่ยังไม่มีคำแปล AI และไม่ได้กำลังแปล/อยู่ในคิวแล้ว · ids = null → ทุกตอนที่เข้าเงื่อนไข
// ตอนที่แปลเองอยู่เข้าคิวเฉพาะเมื่อเลือกมาเอง (เฟส 3.9 A: ห้ามให้ AI แตะโดยผู้ใช้ไม่ได้สั่ง)
// คืนจำนวนตอนที่เพิ่งเข้าคิว
function enqueue(seriesId, ids = null) {
  const now = Date.now();
  return db.tx(async () => {
    const rows = (
      await db.all(
        `SELECT id, manual FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND ai_translation IS NULL AND status IN ('draft', 'failed')
         ORDER BY position, id`,
        [seriesId]
      )
    ).filter((row) => (ids ? ids.includes(row.id) : row.manual !== 1));
    let count = 0;
    // เงื่อนไขซ้ำใน UPDATE: ตอนที่ถูกสั่งแปลไประหว่างนั้นไม่ถูกดึงเข้าคิว
    for (const row of rows) {
      count += (await db.run("UPDATE chapters SET status = 'queued', queued_at = ?, error = NULL WHERE id = ? AND ai_translation IS NULL AND status IN ('draft', 'failed')", [now, row.id])).changes;
    }
    return count;
  });
}

// เอาออกจากคิวทั้งหมด · คืนจำนวนตอนที่รออยู่ที่เอาออก
// ตอนที่คิวกำลังแปลอยู่: ปลดออกจากคิวด้วย (queued_at = NULL) แต่สถานะ "กำลังแปล" ไว้ให้ตัวทำงานคิวคืนเอง
// (ตรวจก่อน 4.8: เดิมไม่แตะ → งานที่ค้างล้มแบบรอแล้วลองใหม่ เรียก requeue แล้วตอนกลับเข้าคิวทั้งที่ผู้ใช้กดหยุด/ถูกระงับไปแล้ว)
// ทำในคำสั่งเดียว (ต11): เดิมแยกสองคำสั่ง requeue แทรกตรงกลางได้บน Postgres → ตอนกลับเป็น 'queued' แล้วไม่มีคำสั่งไหนเก็บ
// คำสั่งเดียว Postgres ล็อกแถวที่ชนกันแล้วตรวจเงื่อนไขใหม่ จึงไม่มีช่องให้แทรก
async function dequeueAll(seriesId) {
  const rows = await db.all(
    `UPDATE chapters SET status = CASE WHEN status = 'queued' THEN (CASE WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END) ELSE status END,
       queued_at = NULL
     WHERE series_id = ? AND queued_at IS NOT NULL AND status IN ('queued', 'translating')
     RETURNING status`,
    [seriesId]
  );
  return rows.filter((r) => r.status !== 'translating').length;
}

// เรื่องที่ต้องทำต่อ = เรื่องที่มีตอนเข้าคิวก่อนสุด · คืนตอนในคิวของเรื่องนั้นเรียงตามลำดับตอน (มีต้นฉบับ)
// เรื่องถัดไปที่มีคิว (owner = เฉพาะเรื่องของบัญชีนั้น · ไม่ระบุ = ทุกบัญชี)
async function nextQueuedSeries(owner) {
  const row = owner
    ? await db.get(
        `SELECT c.series_id AS seriesId FROM chapters c JOIN series s ON s.id = c.series_id
         WHERE c.status = 'queued' AND c.deleted_at IS NULL AND s.suspended_at IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.owner_id AND (u.status <> 'active' OR u.delete_after IS NOT NULL)) AND s.owner_id = ? ORDER BY c.queued_at, c.position, c.id LIMIT 1`,
        [owner]
      )
    : await db.get(
        `SELECT c.series_id AS seriesId FROM chapters c JOIN series s ON s.id = c.series_id
         WHERE c.status = 'queued' AND c.deleted_at IS NULL AND s.suspended_at IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.owner_id AND (u.status <> 'active' OR u.delete_after IS NOT NULL)) ORDER BY c.queued_at, c.position, c.id LIMIT 1`
      );
  return row?.seriesId ?? null;
}

// บัญชีที่มีตอนรอในคิว (เปิด server แล้วทำต่อทุกคน)
// ทั้งสองฟังก์ชันข้ามเรื่องที่ถูกระงับ และบัญชีที่ถูกระงับ/รอลบ (ตอนค้างในคิวจากจังหวะชนกัน ไม่ถูกแปลด้วยคีย์ของเขา)
async function queuedOwners() {
  const rows = await db.all(
    `SELECT s.owner_id AS owner, MIN(c.queued_at) AS first FROM chapters c JOIN series s ON s.id = c.series_id
     WHERE c.status = 'queued' AND c.deleted_at IS NULL AND s.suspended_at IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.owner_id AND (u.status <> 'active' OR u.delete_after IS NOT NULL)) GROUP BY s.owner_id ORDER BY first`
  );
  return rows.map((r) => r.owner);
}

// ตอนที่รอในคิว (ไม่มีต้นฉบับ: ถามสถานะทุก 3 วิ และคิวยาวได้หลายร้อยตอน) · ต้นฉบับของตอนที่จะแปลดึงด้วย sourcesOf
async function listQueued(seriesId) {
  const rows = await db.all(
    `SELECT id, position, title, LENGTH(source_text) AS sourceLength, (partial_translation IS NOT NULL) AS hasPartial FROM chapters
     WHERE series_id = ? AND deleted_at IS NULL AND status = 'queued' ORDER BY position, id`,
    [seriesId]
  );
  return rows.map((row) => ({ ...row, hasPartial: Boolean(row.hasPartial) }));
}

// ต้นฉบับของตอนที่เลือก → Map(id → ข้อความ)
async function sourcesOf(ids) {
  if (!ids.length) return new Map();
  const rows = await db.all(`SELECT id, source_text AS sourceText FROM chapters WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  return new Map(rows.map((r) => [r.id, r.sourceText]));
}

// เริ่มแปลตอนนี้ (กดแปลเอง): เอาออกจากคิว + เป็นกำลังแปล ในคำสั่งเดียว · กำลังแปลอยู่แล้ว = false (กดซ้อน/สองเครื่อง)
async function claimForTranslate(id) {
  return (await db.run("UPDATE chapters SET status = 'translating', queued_at = NULL WHERE id = ? AND status <> 'translating'", [id])).changes > 0;
}

// คิวหยิบตอนไปแปล: เปลี่ยนเป็นกำลังแปลเฉพาะตอนที่ยังรออยู่ในคิว (ผู้ใช้อาจกดแปลเอง/ยกเลิกไประหว่างนั้น) · คืน true = ได้ตอนนี้
async function claimQueued(id) {
  return (await db.run("UPDATE chapters SET status = 'translating' WHERE id = ? AND status = 'queued' AND queued_at IS NOT NULL", [id])).changes > 0;
}

// ตอนที่กำลังแปลแบบคิวแล้วต้องกลับเข้าคิว (เช่น โควตาหมด รอรีเซ็ต)
// ถูกเอาออกจากคิวไประหว่างนั้น (กดหยุดคิว/ระงับ/ลบตอน) = คืนสถานะเดิมแทน ไม่กลับเข้าคิว
async function requeue(id) {
  await db.run(
    `UPDATE chapters SET status = CASE WHEN queued_at IS NOT NULL THEN 'queued' WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END
     WHERE id = ? AND status = 'translating'`,
    [id]
  );
}

// สรุปคิวของเรื่อง: { queued, translating }
async function queueCounts(seriesId) {
  const rows = await db.all('SELECT status, COUNT(*) AS n FROM chapters WHERE series_id = ? AND deleted_at IS NULL AND queued_at IS NOT NULL GROUP BY status', [seriesId]);
  const count = (status) => rows.find((r) => r.status === status)?.n ?? 0;
  return { queued: count('queued'), translating: count('translating') };
}

// ตอนที่ยังไม่แปลและเข้าคิวได้ (ใช้บอกล่วงหน้าว่าต้องใช้กี่คำขอ)
function listUntranslated(seriesId) {
  return db.all(
    `SELECT id, LENGTH(source_text) AS sourceLength FROM chapters
     WHERE series_id = ? AND deleted_at IS NULL AND ai_translation IS NULL AND manual <> 1 AND status IN ('draft', 'failed') ORDER BY position, id`,
    [seriesId]
  );
}

async function markRead(id) {
  await db.run('UPDATE chapters SET read_at = COALESCE(read_at, ?) WHERE id = ?', [Date.now(), id]);
}

// ---------- ถังขยะ (4.3d) ----------
// ลบ = ย้ายไปถังขยะ เก็บ ${TRASH_DAYS} วันแล้วลบจริง · ตอนในถังไม่นับสถิติ ไม่เข้าคิว ไม่ส่งออก ไม่อยู่ในรายการตอน
const TRASH_DAYS = 30;
const DAY = 86_400_000;
// ล้างตำแหน่งที่อ่านล่าสุดถ้าชี้มาที่ตอนนี้ · ออกจากคิว · กำลังแปล = กลับสถานะเดิม (ผู้เรียกหยุดงาน AI เอง)
const deleteTx = (id) =>
  db.tx(async () => {
    await db.run('UPDATE series SET last_read_chapter_id = NULL, last_read_percent = 0 WHERE last_read_chapter_id = ?', [id]);
    return (
      await db.run(
        `UPDATE chapters SET deleted_at = ?, queued_at = NULL,
           status = CASE WHEN status IN ('queued', 'translating') THEN (CASE WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END) ELSE status END
         WHERE id = ? AND deleted_at IS NULL`,
        [Date.now(), id]
      )
    ).changes > 0;
  });

async function listTrash(seriesId) {
  const rows = await db.all(
    `SELECT id, number, title, title_th AS titleTh, deleted_at AS deletedAt,
       (COALESCE(edited_translation, ai_translation) IS NOT NULL) AS hasTranslation
     FROM chapters WHERE series_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC`,
    [seriesId]
  );
  return rows.map((r) => ({ ...r, hasTranslation: Boolean(r.hasTranslation), purgeAt: r.deletedAt + TRASH_DAYS * DAY }));
}
// ตอนในถัง (กู้คืน/ลบถาวร) → { id, seriesId } หรือ null
const getTrashed = async (id) =>
  (await db.get('SELECT id, series_id AS seriesId FROM chapters WHERE id = ? AND deleted_at IS NOT NULL AND series_id IN (SELECT id FROM series WHERE owner_id = ?)', [id, currentOwner()])) ?? null;

// กู้คืน: กลับที่เดิมตามเลขบท
function restoreChapter(id) {
  return db.tx(async () => {
    const row = await getTrashed(id);
    if (!row) return null;
    await db.run('UPDATE chapters SET deleted_at = NULL WHERE id = ?', [id]);
    await sortByNumber(row.seriesId);
    return getChapter(id);
  });
}
// ลบถาวร (เฉพาะตอนที่อยู่ในถังแล้ว)
async function purgeChapter(id) {
  return (await db.run('DELETE FROM chapters WHERE id = ? AND deleted_at IS NOT NULL AND series_id IN (SELECT id FROM series WHERE owner_id = ?)', [id, currentOwner()])).changes > 0;
}
async function emptyTrash(seriesId) {
  return (await db.run('DELETE FROM chapters WHERE series_id = ? AND deleted_at IS NOT NULL', [seriesId])).changes;
}
// ครบกำหนดแล้วลบจริง (ทุกเรื่อง ทุกเจ้าของ) · คืนจำนวนที่ลบ
async function purgeExpired(now = Date.now()) {
  return (await db.run('DELETE FROM chapters WHERE deleted_at IS NOT NULL AND deleted_at < ?', [now - TRASH_DAYS * DAY])).changes;
}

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
  numberAt,
  latestTranslated,
  listExtras,
  setCustomTitle,
  inTransaction,
  listHashes,
  translatedStamp,
  listTrashHashes,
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
  listTrash,
  getTrashed,
  restoreChapter,
  purgeChapter,
  emptyTrash,
  purgeExpired,
  TRASH_DAYS,
  enqueue,
  dequeueAll,
  nextQueuedSeries,
  queuedOwners,
  listQueued,
  sourcesOf,
  claimQueued,
  claimForTranslate,
  requeue,
  queueCounts,
  listUntranslated,
};
