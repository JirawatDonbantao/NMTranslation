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
const ENTRY_COLUMNS = 'id, series_id AS seriesId, source, target, kind, note, origin, status';

function listEntries(seriesId) {
  return db
    .prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? ORDER BY source COLLATE NOCASE`)
    .all(seriesId);
}

function getEntry(id) {
  return db.prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE id = ?`).get(id) || null;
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
  `INSERT INTO glossary_entries (series_id, source, target, kind, note, origin, status)
   VALUES (@seriesId, @source, @target, @kind, @note, 'manual', 'confirmed')
   ON CONFLICT (series_id, source) DO UPDATE SET
     target = excluded.target, kind = excluded.kind, note = excluded.note,
     origin = 'manual', status = 'confirmed'`
);
const upsertOne = (seriesId, entry) => {
  upsertStatement.run({ seriesId, note: '', kind: 'term', ...entry });
  unrejectStatement.run(seriesId, entry.source.toLowerCase());
};

// ศัพท์ที่ระบบจดจากการแปล: เพิ่มเฉพาะคำใหม่ เริ่มเป็น "ทดลอง" ไม่เขียนทับคำที่มีอยู่แล้วเด็ดขาด
const insertAutoStatement = db.prepare(
  `INSERT OR IGNORE INTO glossary_entries (series_id, source, target, kind, note, origin, status)
   VALUES (@seriesId, @source, @target, @kind, @note, 'auto', 'trial')`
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

// ชั้นที่ 2: ศัพท์ "ทดลอง" ที่ถูกใช้ตรงในการแปลตอนอื่น → ยืนยันอัตโนมัติ คืนจำนวนที่ยืนยัน
function confirmEntries(ids) {
  if (!ids.length) return 0;
  const statement = db.prepare("UPDATE glossary_entries SET status = 'confirmed' WHERE id = ? AND status = 'trial'");
  return db.transaction(() => ids.reduce((count, id) => count + statement.run(id).changes, 0))();
}

function upsertEntry(seriesId, entry) {
  db.transaction(() => upsertOne(seriesId, entry))();
  return db
    .prepare(`SELECT ${ENTRY_COLUMNS} FROM glossary_entries WHERE series_id = ? AND source = ?`)
    .get(seriesId, entry.source);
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
function updateEntry(id, { source, target, kind, note }) {
  db.prepare(
    `UPDATE glossary_entries SET source = COALESCE(?, source), target = COALESCE(?, target),
     kind = COALESCE(?, kind), note = COALESCE(?, note), origin = 'manual', status = 'confirmed' WHERE id = ?`
  ).run(source ?? null, target ?? null, kind ?? null, note ?? null, id);
  return getEntry(id);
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
  deleteSeries,
  listEntries,
  getEntry,
  upsertEntry,
  importEntries,
  addAutoEntries,
  confirmEntries,
  listRejected,
  updateEntry,
  deleteEntry,
};
