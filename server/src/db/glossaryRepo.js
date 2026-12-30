const db = require('./client');
const rowCache = require('./rowCache');
const { currentOwner } = require('../services/owner');
const { parseProfile, serializeProfile } = require('../services/characterProfile');
const { parseRules, serializeRules } = require('../services/styleRules');
const { parseRule, serializeRule } = require('../services/pronounRule');

// ---------- เรื่อง (series) ----------
const parseGenres = (raw) => {
  try {
    const value = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? value.filter((g) => typeof g === 'string') : [];
  } catch {
    return [];
  }
};

// แถวจาก DB → object ที่ส่งให้หน้าเว็บ
function toSeries(row) {
  if (!row) return null;
  const { genresRaw, styleSuggestedRaw, pronounRuleRaw, styleRulesRaw, lastReadChapterId, lastReadPercent, lastReadTitle, lastReadPosition, lastReadAt, ...rest } =
    row;
  return {
    ...rest,
    styleSuggested: Boolean(styleSuggestedRaw),
    genres: parseGenres(genresRaw),
    pronounRule: parseRule(pronounRuleRaw),
    styleRules: parseRules(styleRulesRaw),
    lastRead: lastReadChapterId
      ? { chapterId: lastReadChapterId, percent: lastReadPercent, title: lastReadTitle, position: lastReadPosition, at: lastReadAt }
      : null,
  };
}

// ตัวนับต่อเรื่อง: จำนวนศัพท์, ตอนทั้งหมด, แปลแล้ว, แปลแล้วยังไม่อ่าน, ล้ม, ศัพท์ทดลอง
const SERIES_SELECT = `
  SELECT s.id, s.name, s.style_note AS styleNote, s.synopsis, s.genres AS genresRaw,
    s.style_suggestion AS styleSuggestion, s.style_suggested AS styleSuggestedRaw, s.model_pref AS modelPref, s.rights, s.pronoun_rule AS pronounRuleRaw, s.style_rules AS styleRulesRaw,
    s.suspended_at AS suspendedAt, s.suspend_reason AS suspendReason,
    CASE WHEN s.cover IS NULL THEN NULL ELSE s.cover_updated_at END AS coverVersion,
    s.last_read_chapter_id AS lastReadChapterId, s.last_read_percent AS lastReadPercent, s.last_read_at AS lastReadAt,
    COALESCE(lc.title_th, lc.title) AS lastReadTitle, lc.position AS lastReadPosition,
    (SELECT COUNT(*) FROM glossary_entries g WHERE g.series_id = s.id) AS entryCount,
    (SELECT COUNT(*) FROM glossary_entries g WHERE g.series_id = s.id AND g.status = 'trial') AS trialCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL) AS chapterCount,
    COALESCE((SELECT MAX(c.number) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL AND COALESCE(c.edited_translation, c.ai_translation) IS NOT NULL), 0) AS latestTranslated,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL AND (c.ai_translation IS NOT NULL OR c.manual = 1)) AS doneCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL AND (c.ai_translation IS NOT NULL OR c.manual = 1) AND c.read_at IS NULL) AS unreadCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL AND c.status = 'failed') AS failedCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL AND c.queued_at IS NOT NULL) AS queuedCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.deleted_at IS NULL AND c.status = 'done' AND (c.error LIKE 'ย่อหน้าหาย%' OR c.error LIKE 'ย่อหน้าเกิน%' OR c.error LIKE 'ย่อหน้าเลื่อน%')) AS warnCount,
    (SELECT COUNT(*) FROM chapter_flags f JOIN chapters c ON c.id = f.chapter_id
      WHERE c.series_id = s.id AND c.deleted_at IS NULL AND f.resolved_at IS NULL) AS flagCount
  FROM series s LEFT JOIN chapters lc ON lc.id = s.last_read_chapter_id`;

async function listSeries() {
  // ห้องสมุด: เฉพาะเรื่องของเจ้าของ (กันข้ามบัญชีครบทุกเส้นทางใน 4.6)
  return (await db.all(`${SERIES_SELECT} WHERE s.owner_id = ? ORDER BY LOWER(s.name)`, [currentOwner()])).map(toSeries);
}

// เจ้าของเรื่อง (งานเบื้องหลังอย่างคิวแปลต้องทำในนามเจ้าของ: แคช/โควตาของคนนั้น) · ไม่พบ = null
async function ownerOfSeries(id) {
  return (await db.get('SELECT owner_id AS owner FROM series WHERE id = ?', [id]))?.owner ?? null;
}

// เฉพาะเรื่องของเจ้าของปัจจุบัน (4.6: เลขเรื่องของคนอื่น = ไม่พบ แม้ส่งมาใน body)
async function getSeries(id) {
  return toSeries(await db.get(`${SERIES_SELECT} WHERE s.id = ? AND s.owner_id = ?`, [id, currentOwner()]));
}

async function createSeries(name, styleNote = '', genres = [], synopsis = '', modelPref = '', rights = 'private', pronounRule = null) {
  const { id } = await db.get('INSERT INTO series (owner_id, name, style_note, genres, synopsis, model_pref, rights, pronoun_rule) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id', [
    currentOwner(),
    name,
    styleNote,
    JSON.stringify(genres),
    synopsis,
    modelPref,
    rights,
    serializeRule(pronounRule),
  ]);
  return getSeries(id);
}

// modelPref: '' = อัตโนมัติ (สลับโมเดลสำรองเอง) · id โมเดล = ใช้ตัวนั้นตัวเดียว (เฟส 3 ก้อน D)
// rights: ดู config/rights.js (เฟส 3.7)
async function updateSeries(id, { name, styleNote, genres, synopsis, modelPref, rights, pronounRule }) {
  await db.run(
    `UPDATE series SET name = COALESCE(?, name), style_note = COALESCE(?, style_note), genres = COALESCE(?, genres),
       synopsis = COALESCE(?, synopsis), model_pref = COALESCE(?, model_pref), rights = COALESCE(?, rights),
       pronoun_rule = COALESCE(?, pronoun_rule) WHERE id = ?`,
    [name ?? null, styleNote ?? null, genres ? JSON.stringify(genres) : null, synopsis ?? null, modelPref ?? null, rights ?? null, pronounRule === undefined ? null : serializeRule(pronounRule), id]
  );
  return getSeries(id);
}

// โน้ตสไตล์ที่ระบบเสนอ (เฟส 3) · บันทึกครั้งเดียวต่อเรื่อง (style_suggested = 1 → ไม่ขอจาก AI ซ้ำ)
async function setStyleSuggestion(id, text) {
  await db.run('UPDATE series SET style_suggestion = ?, style_suggested = 1 WHERE id = ?', [text || null, id]);
  return getSeries(id);
}
// กด "ใช้": ย้ายไปเป็นโน้ตสไตล์จริง · กด "ทิ้ง": ลบข้อเสนอ (ไม่ขอใหม่)
async function acceptStyleSuggestion(id) {
  await db.run(
    `UPDATE series SET style_note = COALESCE(style_suggestion, style_note), style_suggestion = NULL, style_suggested = 1
     WHERE id = ?`,
    [id]
  );
  return getSeries(id);
}
async function dismissStyleSuggestion(id) {
  await db.run('UPDATE series SET style_suggestion = NULL, style_suggested = 1 WHERE id = ?', [id]);
  return getSeries(id);
}

// สำนวนที่เตือน (เฉพาะที่ต่างจากชุดของระบบ)
async function setStyleRules(id, rules) {
  await db.run('UPDATE series SET style_rules = ? WHERE id = ?', [serializeRules(rules), id]);
  return getSeries(id);
}

// รูปปก: { data: Buffer, type: 'image/webp' } · null = ลบรูป (กลับไปใช้ปกตัวอักษร)
async function setCover(id, cover) {
  await db.run('UPDATE series SET cover = ?, cover_type = ?, cover_updated_at = ? WHERE id = ?', [cover?.data ?? null, cover?.type ?? null, cover ? Date.now() : null, id]);
  return getSeries(id);
}

async function getCover(id) {
  const from = 'FROM series WHERE id = ? AND owner_id = ?';
  const params = [id, currentOwner()];
  if (rowCache.enabled()) return rowCache.one({ key: `cover:${id}:${currentOwner()}`, version: `SELECT md5(cover) AS v ${from}`, row: `SELECT md5(cover) AS v, cover AS data, cover_type AS type ${from}`, params });
  const row = await db.get(`SELECT cover AS data, cover_type AS type ${from}`, params);
  return row?.data ? row : null;
}

// จำตำแหน่งที่อ่านล่าสุดของเรื่อง (percent 0–1)
async function setLastRead(id, chapterId, percent) {
  await db.run('UPDATE series SET last_read_chapter_id = ?, last_read_percent = ?, last_read_at = ? WHERE id = ?', [chapterId, percent, Date.now(), id]);
}

// ลบเรื่อง = ลบศัพท์ทั้งหมดของเรื่องนั้นด้วย (ON DELETE CASCADE)
async function deleteSeries(id) {
  rowCache.clear();
  return (await db.run('DELETE FROM series WHERE id = ?', [id])).changes > 0;
}

// ---------- ศัพท์ (glossary entries) ----------
const ENTRY_COLUMNS = 'id, series_id AS seriesId, source, target, kind, note, avoid, origin, status, profile AS profileRaw, (SELECT updated_at FROM character_images i WHERE i.entry_id = glossary_entries.id) AS imageVersion';
// แถว DB → object (profile เป็น object หรือ null · เฟส 3.8 A)
const toEntry = (row) => {
  if (!row) return null;
  const { profileRaw, ...rest } = row;
  return { ...rest, profile: parseProfile(profileRaw) };
};

// เรียงไม่สนตัวพิมพ์ (เดิม COLLATE NOCASE ของ SQLite) · เท่ากันแล้วเรียงตามตัวจริง ให้ผลเหมือนกันทั้งสองฐาน
// Postgres: จำไว้ ดึงเฉพาะคำที่เปลี่ยน (ใช้ทุกครั้งที่เปิดตอน/แปล · rowCache.js) · toEntry คัดลอกแถวให้แล้ว
const ENTRY_VERSION = `${rowCache.rowVersion('glossary_entries')} || '/' || COALESCE((SELECT updated_at FROM character_images i WHERE i.entry_id = glossary_entries.id)::text, '')`;
async function listEntries(seriesId) {
  if (rowCache.enabled()) {
    const rows = await rowCache.many({
      key: `glossary:${seriesId}`,
      versions: `SELECT id, ${ENTRY_VERSION} AS v, ROW_NUMBER() OVER (ORDER BY LOWER(source), source) AS n FROM glossary_entries WHERE series_id = ?`,
      params: [seriesId],
      rows: `SELECT ${ENTRY_COLUMNS}, ${ENTRY_VERSION} AS v FROM glossary_entries`,
    });
    return rows.map(({ v: _v, ...row }) => toEntry(row));
  }
  return (await db.all(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? ORDER BY LOWER(source), source`, [seriesId])).map(toEntry);
}

async function getEntry(id) {
  return toEntry(
    await db.get(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE id = ? AND series_id IN (SELECT id FROM series WHERE owner_id = ?)`, [id, currentOwner()])
  );
}

// ---------- คำที่ผู้ใช้ปฏิเสธ (ลบทิ้ง) ----------
const rejectSource = (seriesId, source) =>
  db.run('INSERT INTO glossary_rejections (series_id, source_lower) VALUES (?, ?) ON CONFLICT DO NOTHING', [seriesId, source.toLowerCase()]);
const unrejectSource = (seriesId, source) => db.run('DELETE FROM glossary_rejections WHERE series_id = ? AND source_lower = ?', [seriesId, source.toLowerCase()]);

async function listRejected(seriesId) {
  return (await db.all('SELECT source_lower FROM glossary_rejections WHERE series_id = ?', [seriesId])).map((r) => r.source_lower);
}

// เพิ่มศัพท์ที่ผู้ใช้ใส่เอง ถ้าคำต้นฉบับนี้มีอยู่แล้วในเรื่องเดียวกัน ให้แทนที่คำแปล/ประเภท/โน้ต (upsert)
// คำของผู้ใช้ = manual + confirmed เสมอ และถ้าเคยปฏิเสธคำนี้ไว้ ให้ยกเลิกการปฏิเสธ
// avoid ไม่ส่งมา (null) = คงคำต้องห้ามเดิมไว้ (นำเข้าซ้ำไม่ลบของเดิม)
const upsertOne = async (seriesId, entry) => {
  const e = { note: '', kind: 'term', ...entry, avoid: entry.avoid ?? null };
  await db.run(
    `INSERT INTO glossary_entries (series_id, source, target, kind, note, avoid, origin, status)
     VALUES (?, ?, ?, ?, ?, COALESCE(?, ''), 'manual', 'confirmed')
     ON CONFLICT (series_id, source) DO UPDATE SET
       target = excluded.target, kind = excluded.kind, note = excluded.note,
       avoid = CASE WHEN CAST(? AS TEXT) IS NULL THEN glossary_entries.avoid ELSE excluded.avoid END,
       origin = 'manual', status = 'confirmed'`,
    [seriesId, e.source, e.target, e.kind, e.note, e.avoid, e.avoid]
  );
  await unrejectSource(seriesId, e.source);
};

// ศัพท์ที่ระบบจดจากการแปล: เพิ่มเฉพาะคำใหม่ เริ่มเป็น "ทดลอง" ไม่เขียนทับคำที่มีอยู่แล้วเด็ดขาด
// คืนรายการที่บันทึกจริง (คำที่ซ้ำของเดิมถูกข้าม)
function addAutoEntries(seriesId, entries) {
  return db.tx(async () => {
    const saved = [];
    for (const entry of entries) {
      const e = { profile: '', note: '', kind: 'term', ...entry };
      const row = await db.get(
        `INSERT INTO glossary_entries (series_id, source, target, kind, note, profile, origin, status)
         VALUES (?, ?, ?, ?, ?, ?, 'auto', 'trial') ON CONFLICT DO NOTHING RETURNING id`,
        [seriesId, e.source, e.target, e.kind, e.note, e.profile]
      );
      if (row) saved.push(await getEntry(row.id));
    }
    return saved;
  });
}

async function upsertEntry(seriesId, entry) {
  await db.tx(() => upsertOne(seriesId, entry));
  return toEntry(await db.get(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? AND source = ?`, [seriesId, entry.source]));
}

// นำเข้าทีละหลายคำในธุรกรรมเดียว (ทั้งหมดสำเร็จ หรือไม่บันทึกเลย)
function importEntries(seriesId, entries) {
  return db.tx(async () => {
    for (const entry of entries) await upsertOne(seriesId, entry);
    return entries.length;
  });
}

// ผู้ใช้แก้หรือกดยืนยัน → กลายเป็นคำของผู้ใช้ (manual + confirmed) ระบบไม่แตะอีก
// profile: undefined = ไม่แก้ · '' = ลบ · ข้อความ JSON = แทนที่ (validateEntry แปลงมาแล้ว)
async function updateEntry(id, { source, target, kind, note, avoid, profile }) {
  await db.run(
    `UPDATE glossary_entries SET source = COALESCE(?, source), target = COALESCE(?, target),
     kind = COALESCE(?, kind), note = COALESCE(?, note), avoid = COALESCE(?, avoid), profile = COALESCE(?, profile),
     origin = 'manual', status = 'confirmed' WHERE id = ?`,
    [source ?? null, target ?? null, kind ?? null, note ?? null, avoid ?? null, profile ?? null, id]
  );
  return getEntry(id);
}

// เฟส 3.10 E: ตั้งข้อมูลตัวละครอย่างเดียว ไม่เปลี่ยนสถานะ/ที่มาของศัพท์ (ข้อเสนอจาก AI และการกดใช้/ทิ้งข้อเสนอ)
async function setProfile(id, profile) {
  await db.run('UPDATE glossary_entries SET profile = ? WHERE id = ?', [serializeProfile(profile), id]);
  return getEntry(id);
}

// ตั้งข้อมูลตัวละครสองตัวพร้อมกัน (สลับชื่อหลัก / ผูกชื่อ) สำเร็จทั้งคู่หรือไม่เปลี่ยนเลย
// images (async fn) = ย้าย/คัดลอกรูปในธุรกรรมเดียวกัน
function setProfiles(pairs, images) {
  return db.tx(async () => {
    await images?.();
    const out = [];
    for (const [id, profile] of pairs) out.push(await setProfile(id, profile));
    return out;
  });
}

// เปลี่ยนชื่อต้นฉบับ + รายการที่อ้างชื่อเดิม สำเร็จทั้งหมดหรือไม่เปลี่ยนเลย
function renameEntry(id, fields, pairs) {
  return db.tx(async () => {
    await updateEntry(id, fields);
    for (const [otherId, profile] of pairs) await setProfile(otherId, profile);
    return getEntry(id);
  });
}

// ---------- รูปตัวละคร ----------
// updated_at ใช้เป็นเลขรุ่นในลิงก์รูป: ต้องไม่ซ้ำของเดิมแม้เปลี่ยนในมิลลิวินาทีเดียวกัน
const putImage = (entryId, image) =>
  db.tx(async () => {
    const old = (await db.get('SELECT updated_at AS at FROM character_images WHERE entry_id = ?', [entryId]))?.at ?? 0;
    await db.run(
      `INSERT INTO character_images (entry_id, data, type, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (entry_id) DO UPDATE SET data = excluded.data, type = excluded.type, updated_at = excluded.updated_at`,
      [entryId, image.data, image.type, Math.max(Date.now(), old + 1)]
    );
  });
async function getImage(entryId) {
  const from = 'FROM character_images i JOIN glossary_entries g ON g.id = i.entry_id JOIN series s ON s.id = g.series_id WHERE i.entry_id = ? AND s.owner_id = ?';
  const params = [entryId, currentOwner()];
  if (rowCache.enabled()) return rowCache.one({ key: `image:${entryId}:${currentOwner()}`, version: `SELECT md5(i.data) AS v ${from}`, row: `SELECT md5(i.data) AS v, i.data, i.type ${from}`, params });
  return (await db.get(`SELECT i.data, i.type ${from}`, params)) ?? null;
}
async function setImage(entryId, image) {
  if (image) await putImage(entryId, image);
  else await db.run('DELETE FROM character_images WHERE entry_id = ?', [entryId]);
  return getEntry(entryId);
}
// รวมชื่อ: ตัวหลักยังไม่มีรูป → ใช้รูปของชื่อที่รวมเข้ามา (ของเดิมยังเก็บไว้ แยกออกแล้วกลับมา)
function copyImageIfMissing(fromId, toId) {
  return db.tx(async () => {
    const image = await getImage(fromId);
    if (image && !(await getImage(toId))) await putImage(toId, image);
  });
}
// สลับชื่อหลัก: รูปของคนนี้ย้ายตามไปชื่อใหม่ · ชื่อใหม่มีรูปอยู่แล้ว = สลับกัน ไม่มีรูปไหนหาย
function moveImage(fromId, toId) {
  return db.tx(async () => {
    const [from, to] = [await getImage(fromId), await getImage(toId)];
    if (!from) return;
    await putImage(toId, from);
    await setImage(fromId, to);
  });
}

// แก้โน้ตอย่างเดียว ไม่เปลี่ยนสถานะ/ที่มาของศัพท์ (ค้น-แทนที่ชื่อ)
async function setNote(id, note) {
  await db.run('UPDATE glossary_entries SET note = ? WHERE id = ?', [note, id]);
}

// ชั้นที่ 3: ลบ = ปฏิเสธ ระบบจะไม่จดคำนี้ให้เรื่องนี้อีก
function deleteEntry(id) {
  return db.tx(async () => {
    const entry = await getEntry(id);
    if (!entry) return false;
    await db.run('DELETE FROM glossary_entries WHERE id = ?', [entry.id]);
    await rejectSource(entry.seriesId, entry.source);
    return true;
  });
}

module.exports = {
  listSeries,
  getSeries,
  ownerOfSeries,
  createSeries,
  updateSeries,
  setCover,
  setStyleRules,
  setStyleSuggestion,
  acceptStyleSuggestion,
  dismissStyleSuggestion,
  getCover,
  setLastRead,
  deleteSeries,
  listEntries,
  getEntry,
  upsertEntry,
  importEntries,
  addAutoEntries,
  listRejected,
  updateEntry,
  renameEntry,
  setNote,
  setProfile,
  setProfiles,
  getImage,
  setImage,
  copyImageIfMissing,
  moveImage,
  deleteEntry,
};
