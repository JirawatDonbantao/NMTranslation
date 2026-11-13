const db = require('./database');

// ---------- เรื่อง (series) ----------
function listSeries() {
  return db
    .prepare(
      `SELECT s.id, s.name, s.style_note AS styleNote, COUNT(g.id) AS entryCount
       FROM series s LEFT JOIN glossary_entries g ON g.series_id = s.id
       GROUP BY s.id ORDER BY s.name COLLATE NOCASE`
    )
    .all();
}

function getSeries(id) {
  return db.prepare('SELECT id, name, style_note AS styleNote FROM series WHERE id = ?').get(id) || null;
}

function createSeries(name, styleNote = '') {
  const info = db.prepare('INSERT INTO series (name, style_note) VALUES (?, ?)').run(name, styleNote);
  return getSeries(info.lastInsertRowid);
}

function updateSeries(id, { name, styleNote }) {
  db.prepare('UPDATE series SET name = COALESCE(?, name), style_note = COALESCE(?, style_note) WHERE id = ?').run(
    name ?? null,
    styleNote ?? null,
    id
  );
  return getSeries(id);
}

// ลบเรื่อง = ลบศัพท์ทั้งหมดของเรื่องนั้นด้วย (ON DELETE CASCADE)
function deleteSeries(id) {
  return db.prepare('DELETE FROM series WHERE id = ?').run(id).changes > 0;
}

// ---------- ศัพท์ (glossary entries) ----------
const ENTRY_COLUMNS = 'id, series_id AS seriesId, source, target, kind, note, origin';

function listEntries(seriesId) {
  return db
    .prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? ORDER BY source COLLATE NOCASE`)
    .all(seriesId);
}

function getEntry(id) {
  return db.prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE id = ?`).get(id) || null;
}

// เพิ่มศัพท์ที่ผู้ใช้ใส่เอง ถ้าคำต้นฉบับนี้มีอยู่แล้วในเรื่องเดียวกัน ให้แทนที่คำแปล/ประเภท/โน้ต (upsert)
// และนับเป็น manual (ถ้าผู้ใช้แก้คำที่ระบบจดไว้ คำนั้นจะกลายเป็นของผู้ใช้)
const upsertStatement = db.prepare(
  `INSERT INTO glossary_entries (series_id, source, target, kind, note, origin)
   VALUES (@seriesId, @source, @target, @kind, @note, 'manual')
   ON CONFLICT (series_id, source) DO UPDATE SET
     target = excluded.target, kind = excluded.kind, note = excluded.note, origin = 'manual'`
);

// ศัพท์ที่ระบบจดจากการแปล: เพิ่มเฉพาะคำใหม่ ไม่เขียนทับคำที่มีอยู่แล้วเด็ดขาด
const insertAutoStatement = db.prepare(
  `INSERT OR IGNORE INTO glossary_entries (series_id, source, target, kind, note, origin)
   VALUES (@seriesId, @source, @target, @kind, @note, 'auto')`
);
const insertAutoMany = db.transaction((seriesId, entries) => {
  const saved = [];
  for (const entry of entries) {
    const info = insertAutoStatement.run({ seriesId, ...entry });
    if (info.changes > 0) saved.push(getEntry(info.lastInsertRowid));
  }
  return saved;
});

// คืนรายการที่บันทึกจริง (คำที่ซ้ำของเดิมถูกข้าม)
function addAutoEntries(seriesId, entries) {
  return insertAutoMany(seriesId, entries);
}

function upsertEntry(seriesId, { source, target, kind = 'term', note = '' }) {
  upsertStatement.run({ seriesId, source, target, kind, note });
  return db
    .prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? AND source = ?`)
    .get(seriesId, source);
}

// นำเข้าทีละหลายคำในธุรกรรมเดียว (ทั้งหมดสำเร็จ หรือไม่บันทึกเลย)
const upsertMany = db.transaction((seriesId, entries) => {
  for (const entry of entries) upsertStatement.run({ seriesId, note: '', kind: 'term', ...entry });
  return entries.length;
});

function importEntries(seriesId, entries) {
  return upsertMany(seriesId, entries);
}

function updateEntry(id, { source, target, kind, note }) {
  db.prepare(
    `UPDATE glossary_entries SET source = COALESCE(?, source), target = COALESCE(?, target),
     kind = COALESCE(?, kind), note = COALESCE(?, note), origin = 'manual' WHERE id = ?`
  ).run(source ?? null, target ?? null, kind ?? null, note ?? null, id);
  return getEntry(id);
}

function deleteEntry(id) {
  return db.prepare('DELETE FROM glossary_entries WHERE id = ?').run(id).changes > 0;
}

module.exports = {
  listSeries,
  getSeries,
  createSeries,
  updateSeries,
  deleteSeries,
  listEntries,
  getEntry,
  upsertEntry,
  importEntries,
  addAutoEntries,
  updateEntry,
  deleteEntry,
};
