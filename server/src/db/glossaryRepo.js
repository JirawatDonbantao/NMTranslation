const db = require('./database');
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
    CASE WHEN s.cover IS NULL THEN NULL ELSE s.cover_updated_at END AS coverVersion,
    s.last_read_chapter_id AS lastReadChapterId, s.last_read_percent AS lastReadPercent, s.last_read_at AS lastReadAt,
    COALESCE(lc.title_th, lc.title) AS lastReadTitle, lc.position AS lastReadPosition,
    (SELECT COUNT(*) FROM glossary_entries g WHERE g.series_id = s.id) AS entryCount,
    (SELECT COUNT(*) FROM glossary_entries g WHERE g.series_id = s.id AND g.status = 'trial') AS trialCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id) AS chapterCount,
    COALESCE((SELECT MAX(c.number) FROM chapters c WHERE c.series_id = s.id AND COALESCE(c.edited_translation, c.ai_translation) IS NOT NULL), 0) AS latestTranslated,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND (c.ai_translation IS NOT NULL OR c.manual = 1)) AS doneCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND (c.ai_translation IS NOT NULL OR c.manual = 1) AND c.read_at IS NULL) AS unreadCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.status = 'failed') AS failedCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.queued_at IS NOT NULL) AS queuedCount,
    (SELECT COUNT(*) FROM chapters c WHERE c.series_id = s.id AND c.status = 'done' AND (c.error LIKE 'ย่อหน้าหาย%' OR c.error LIKE 'ย่อหน้าเกิน%')) AS warnCount,
    (SELECT COUNT(*) FROM chapter_flags f JOIN chapters c ON c.id = f.chapter_id
      WHERE c.series_id = s.id AND f.resolved_at IS NULL) AS flagCount
  FROM series s LEFT JOIN chapters lc ON lc.id = s.last_read_chapter_id`;

function listSeries() {
  return db.prepare(`${SERIES_SELECT} ORDER BY LOWER(s.name)`).all().map(toSeries);
}

function getSeries(id) {
  return toSeries(db.prepare(`${SERIES_SELECT} WHERE s.id = ?`).get(id));
}

function createSeries(name, styleNote = '', genres = [], synopsis = '', modelPref = '', rights = 'private', pronounRule = null) {
  const info = db
    .prepare('INSERT INTO series (name, style_note, genres, synopsis, model_pref, rights, pronoun_rule) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, styleNote, JSON.stringify(genres), synopsis, modelPref, rights, serializeRule(pronounRule));
  return getSeries(info.lastInsertRowid);
}

// modelPref: '' = อัตโนมัติ (สลับโมเดลสำรองเอง) · id โมเดล = ใช้ตัวนั้นตัวเดียว (เฟส 3 ก้อน D)
// rights: ดู config/rights.js (เฟส 3.7)
function updateSeries(id, { name, styleNote, genres, synopsis, modelPref, rights, pronounRule }) {
  db.prepare(
    `UPDATE series SET name = COALESCE(?, name), style_note = COALESCE(?, style_note), genres = COALESCE(?, genres),
       synopsis = COALESCE(?, synopsis), model_pref = COALESCE(?, model_pref), rights = COALESCE(?, rights),
       pronoun_rule = COALESCE(?, pronoun_rule) WHERE id = ?`
  ).run(name ?? null, styleNote ?? null, genres ? JSON.stringify(genres) : null, synopsis ?? null, modelPref ?? null, rights ?? null, pronounRule === undefined ? null : serializeRule(pronounRule), id);
  return getSeries(id);
}

// โน้ตสไตล์ที่ระบบเสนอ (เฟส 3) · บันทึกครั้งเดียวต่อเรื่อง (style_suggested = 1 → ไม่ขอจาก AI ซ้ำ)
function setStyleSuggestion(id, text) {
  db.prepare('UPDATE series SET style_suggestion = ?, style_suggested = 1 WHERE id = ?').run(text || null, id);
  return getSeries(id);
}
// กด "ใช้": ย้ายไปเป็นโน้ตสไตล์จริง · กด "ทิ้ง": ลบข้อเสนอ (ไม่ขอใหม่)
function acceptStyleSuggestion(id) {
  db.prepare(
    `UPDATE series SET style_note = COALESCE(style_suggestion, style_note), style_suggestion = NULL, style_suggested = 1
     WHERE id = ?`
  ).run(id);
  return getSeries(id);
}
function dismissStyleSuggestion(id) {
  db.prepare('UPDATE series SET style_suggestion = NULL, style_suggested = 1 WHERE id = ?').run(id);
  return getSeries(id);
}

// สำนวนที่เตือน (เฉพาะที่ต่างจากชุดของระบบ)
function setStyleRules(id, rules) {
  db.prepare('UPDATE series SET style_rules = ? WHERE id = ?').run(serializeRules(rules), id);
  return getSeries(id);
}

// รูปปก: { data: Buffer, type: 'image/webp' } · null = ลบรูป (กลับไปใช้ปกตัวอักษร)
function setCover(id, cover) {
  db.prepare('UPDATE series SET cover = ?, cover_type = ?, cover_updated_at = ? WHERE id = ?').run(
    cover?.data ?? null,
    cover?.type ?? null,
    cover ? Date.now() : null,
    id
  );
  return getSeries(id);
}

function getCover(id) {
  const row = db.prepare('SELECT cover AS data, cover_type AS type FROM series WHERE id = ?').get(id);
  return row?.data ? row : null;
}

// จำตำแหน่งที่อ่านล่าสุดของเรื่อง (percent 0–1)
function setLastRead(id, chapterId, percent) {
  db.prepare('UPDATE series SET last_read_chapter_id = ?, last_read_percent = ?, last_read_at = ? WHERE id = ?').run(
    chapterId,
    percent,
    Date.now(),
    id
  );
}

// ลบเรื่อง = ลบศัพท์ทั้งหมดของเรื่องนั้นด้วย (ON DELETE CASCADE)
function deleteSeries(id) {
  return db.prepare('DELETE FROM series WHERE id = ?').run(id).changes > 0;
}

// ---------- ศัพท์ (glossary entries) ----------
const ENTRY_COLUMNS = 'id, series_id AS seriesId, source, target, kind, note, avoid, origin, status, profile AS profileRaw, (SELECT updated_at FROM character_images i WHERE i.entry_id = glossary_entries.id) AS imageVersion';
// แถว DB → object (profile เป็น object หรือ null · เฟส 3.8 A)
const toEntry = (row) => {
  if (!row) return null;
  const { profileRaw, ...rest } = row;
  return { ...rest, profile: parseProfile(profileRaw) };
};

function listEntries(seriesId) {
  return db
    .prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? ORDER BY source COLLATE NOCASE`)
    .all(seriesId)
    .map(toEntry);
}

function getEntry(id) {
  return toEntry(db.prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE id = ?`).get(id));
}

// ---------- คำที่ผู้ใช้ปฏิเสธ (ลบทิ้ง) ----------
const rejectStatement = db.prepare(
  'INSERT OR IGNORE INTO glossary_rejections (series_id, source_lower) VALUES (?, ?)'
);
const unrejectStatement = db.prepare('DELETE FROM glossary_rejections WHERE series_id = ? AND source_lower = ?');

function listRejected(seriesId) {
  return db
    .prepare('SELECT source_lower FROM glossary_rejections WHERE series_id = ?')
    .all(seriesId)
    .map((r) => r.source_lower);
}

// เพิ่มศัพท์ที่ผู้ใช้ใส่เอง ถ้าคำต้นฉบับนี้มีอยู่แล้วในเรื่องเดียวกัน ให้แทนที่คำแปล/ประเภท/โน้ต (upsert)
// คำของผู้ใช้ = manual + confirmed เสมอ และถ้าเคยปฏิเสธคำนี้ไว้ ให้ยกเลิกการปฏิเสธ
const upsertStatement = db.prepare(
  `INSERT INTO glossary_entries (series_id, source, target, kind, note, avoid, origin, status)
   VALUES (@seriesId, @source, @target, @kind, @note, COALESCE(@avoid, ''), 'manual', 'confirmed')
   ON CONFLICT (series_id, source) DO UPDATE SET
     target = excluded.target, kind = excluded.kind, note = excluded.note,
     avoid = CASE WHEN @avoid IS NULL THEN glossary_entries.avoid ELSE @avoid END,
     origin = 'manual', status = 'confirmed'`
);
// avoid ไม่ส่งมา (null) = คงคำต้องห้ามเดิมไว้ (นำเข้าซ้ำไม่ลบของเดิม)
const upsertOne = (seriesId, entry) => {
  upsertStatement.run({ seriesId, note: '', kind: 'term', ...entry, avoid: entry.avoid ?? null });
  unrejectStatement.run(seriesId, entry.source.toLowerCase());
};

// ศัพท์ที่ระบบจดจากการแปล: เพิ่มเฉพาะคำใหม่ เริ่มเป็น "ทดลอง" ไม่เขียนทับคำที่มีอยู่แล้วเด็ดขาด
const insertAutoStatement = db.prepare(
  `INSERT OR IGNORE INTO glossary_entries (series_id, source, target, kind, note, profile, origin, status)
   VALUES (@seriesId, @source, @target, @kind, @note, @profile, 'auto', 'trial')`
);
const insertAutoMany = db.transaction((seriesId, entries) => {
  const saved = [];
  for (const entry of entries) {
    const info = insertAutoStatement.run({ seriesId, profile: '', ...entry });
    if (info.changes > 0) saved.push(getEntry(info.lastInsertRowid));
  }
  return saved;
});

// คืนรายการที่บันทึกจริง (คำที่ซ้ำของเดิมถูกข้าม)
function addAutoEntries(seriesId, entries) {
  return insertAutoMany(seriesId, entries);
}

// ชั้นที่ 2: ศัพท์ "ทดลอง" ที่ถูกใช้ตรงในการแปลตอนอื่น → ยืนยันอัตโนมัติ คืนจำนวนที่ยืนยัน
function confirmEntries(ids) {
  if (!ids.length) return 0;
  const statement = db.prepare("UPDATE glossary_entries SET status = 'confirmed' WHERE id = ? AND status = 'trial'");
  return db.transaction(() => ids.reduce((count, id) => count + statement.run(id).changes, 0))();
}

function upsertEntry(seriesId, entry) {
  db.transaction(() => upsertOne(seriesId, entry))();
  return toEntry(
    db.prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? AND source = ?`).get(seriesId, entry.source)
  );
}

// นำเข้าทีละหลายคำในธุรกรรมเดียว (ทั้งหมดสำเร็จ หรือไม่บันทึกเลย)
const upsertMany = db.transaction((seriesId, entries) => {
  for (const entry of entries) upsertOne(seriesId, entry);
  return entries.length;
});

function importEntries(seriesId, entries) {
  return upsertMany(seriesId, entries);
}

// ผู้ใช้แก้หรือกดยืนยัน → กลายเป็นคำของผู้ใช้ (manual + confirmed) ระบบไม่แตะอีก
// profile: undefined = ไม่แก้ · '' = ลบ · ข้อความ JSON = แทนที่ (validateEntry แปลงมาแล้ว)
function updateEntry(id, { source, target, kind, note, avoid, profile }) {
  db.prepare(
    `UPDATE glossary_entries SET source = COALESCE(?, source), target = COALESCE(?, target),
     kind = COALESCE(?, kind), note = COALESCE(?, note), avoid = COALESCE(?, avoid), profile = COALESCE(?, profile),
     origin = 'manual', status = 'confirmed' WHERE id = ?`
  ).run(source ?? null, target ?? null, kind ?? null, note ?? null, avoid ?? null, profile ?? null, id);
  return getEntry(id);
}

// เฟส 3.10 E: ตั้งข้อมูลตัวละครอย่างเดียว ไม่เปลี่ยนสถานะ/ที่มาของศัพท์ (ข้อเสนอจาก AI และการกดใช้/ทิ้งข้อเสนอ)
function setProfile(id, profile) {
  db.prepare('UPDATE glossary_entries SET profile = ? WHERE id = ?').run(serializeProfile(profile), id);
  return getEntry(id);
}

// ตั้งข้อมูลตัวละครสองตัวพร้อมกัน (สลับชื่อหลัก / ผูกชื่อ) สำเร็จทั้งคู่หรือไม่เปลี่ยนเลย
// images(fn) = ย้าย/คัดลอกรูปในธุรกรรมเดียวกัน
const setProfiles = db.transaction((pairs, images) => {
  images?.();
  return pairs.map(([id, profile]) => setProfile(id, profile));
});

// เปลี่ยนชื่อต้นฉบับ + รายการที่อ้างชื่อเดิม สำเร็จทั้งหมดหรือไม่เปลี่ยนเลย
const renameEntry = db.transaction((id, fields, pairs) => {
  updateEntry(id, fields);
  for (const [otherId, profile] of pairs) setProfile(otherId, profile);
  return getEntry(id);
});

// ---------- รูปตัวละคร ----------
// updated_at ใช้เป็นเลขรุ่นในลิงก์รูป: ต้องไม่ซ้ำของเดิมแม้เปลี่ยนในมิลลิวินาทีเดียวกัน
const putImage = (entryId, image) => {
  const old = db.prepare('SELECT updated_at AS at FROM character_images WHERE entry_id = ?').get(entryId)?.at ?? 0;
  db.prepare(
    `INSERT INTO character_images (entry_id, data, type, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (entry_id) DO UPDATE SET data = excluded.data, type = excluded.type, updated_at = excluded.updated_at`
  ).run(entryId, image.data, image.type, Math.max(Date.now(), old + 1));
};
const getImage = (entryId) => db.prepare('SELECT data, type FROM character_images WHERE entry_id = ?').get(entryId) ?? null;
function setImage(entryId, image) {
  if (image) putImage(entryId, image);
  else db.prepare('DELETE FROM character_images WHERE entry_id = ?').run(entryId);
  return getEntry(entryId);
}
// รวมชื่อ: ตัวหลักยังไม่มีรูป → ใช้รูปของชื่อที่รวมเข้ามา (ของเดิมยังเก็บไว้ แยกออกแล้วกลับมา)
function copyImageIfMissing(fromId, toId) {
  const image = getImage(fromId);
  if (image && !getImage(toId)) putImage(toId, image);
}
// สลับชื่อหลัก: รูปของคนนี้ย้ายตามไปชื่อใหม่ · ชื่อใหม่มีรูปอยู่แล้ว = สลับกัน ไม่มีรูปไหนหาย
function moveImage(fromId, toId) {
  const [from, to] = [getImage(fromId), getImage(toId)];
  if (!from) return;
  putImage(toId, from);
  setImage(fromId, to);
}

// แก้โน้ตอย่างเดียว ไม่เปลี่ยนสถานะ/ที่มาของศัพท์ (ค้น-แทนที่ชื่อ)
function setNote(id, note) {
  db.prepare('UPDATE glossary_entries SET note = ? WHERE id = ?').run(note, id);
}

// ชั้นที่ 3: ลบ = ปฏิเสธ ระบบจะไม่จดคำนี้ให้เรื่องนี้อีก
const deleteAndReject = db.transaction((entry) => {
  db.prepare('DELETE FROM glossary_entries WHERE id = ?').run(entry.id);
  rejectStatement.run(entry.seriesId, entry.source.toLowerCase());
});

function deleteEntry(id) {
  const entry = getEntry(id);
  if (!entry) return false;
  deleteAndReject(entry);
  return true;
}

module.exports = {
  listSeries,
  getSeries,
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
  confirmEntries,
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
