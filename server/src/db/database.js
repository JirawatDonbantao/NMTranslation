const Database = require('better-sqlite3');
const path = require('path');

// ตั้ง NMT_DB_PATH เพื่อใช้ไฟล์อื่น (เช่น ':memory:' ตอนรัน unit test หรือไฟล์ชั่วคราวตอนทดสอบ)
const dbPath = process.env.NMT_DB_PATH || path.join(__dirname, '../../translation_memory.db');
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

db.exec(`
  -- ตารางแคชรุ่นแรก (คีย์ = ข้อความ + profile) เก็บไว้เฉยๆ ไม่ลบข้อมูลเดิม แต่ไม่ได้ใช้แล้ว
  -- เพราะไม่รู้ว่าคำแปลแต่ละแถวมาจาก prompt/Glossary ชุดไหน
  CREATE TABLE IF NOT EXISTS translation_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_text TEXT NOT NULL,
    profile TEXT NOT NULL,
    translated_text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (source_text, profile)
  );

  -- แคชรุ่นสอง: context_hash = hash ของ systemInstruction ทั้งก้อน (กฎ + Glossary ที่ใช้)
  -- แก้ prompt หรือแก้ศัพท์ใน Glossary แล้ว hash เปลี่ยน → แปลใหม่อัตโนมัติ ไม่ได้คำแปลเก่าค้าง
  CREATE TABLE IF NOT EXISTS translation_cache (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_text TEXT NOT NULL,
    profile TEXT NOT NULL,
    context_hash TEXT NOT NULL,
    translated_text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (source_text, profile, context_hash)
  );

  -- เรื่อง (นิยายหนึ่งเรื่อง) พร้อมโน้ตสไตล์ประจำเรื่อง
  CREATE TABLE IF NOT EXISTS series (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    style_note TEXT NOT NULL DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- ศัพท์ประจำเรื่อง: source (ต้นฉบับ) ต้องแปลเป็น target เสมอ
  CREATE TABLE IF NOT EXISTS glossary_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    target TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'term',
    note TEXT NOT NULL DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (series_id, source)
  );
`);

// migration แบบเพิ่มคอลัมน์ (ไม่ลบ/ไม่แก้ข้อมูลเดิม): origin = 'manual' (ผู้ใช้ใส่เอง) | 'auto' (ระบบจดจากการแปล)
// ศัพท์ที่มีอยู่ก่อนหน้านี้ถือว่าเป็น manual ทั้งหมด
const glossaryColumns = db.prepare('PRAGMA table_info(glossary_entries)').all().map((c) => c.name);
if (!glossaryColumns.includes('origin')) {
  db.exec("ALTER TABLE glossary_entries ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual'");
}
// status = 'trial' (ระบบจดแล้วแต่ยังไม่พิสูจน์) | 'confirmed' (เจอซ้ำในตอนอื่นแล้วใช้ตรง หรือผู้ใช้ยืนยัน/ใส่เอง)
// คำต้องห้ามต่อศัพท์ (เฟส 3) เช่น caravan → ห้ามใช้ "คาราวาน" · คั่นด้วยจุลภาค
if (!glossaryColumns.includes('avoid')) {
  db.exec("ALTER TABLE glossary_entries ADD COLUMN avoid TEXT NOT NULL DEFAULT ''");
}
// เฟส 3.8 A: ข้อมูลตัวละครแบบมีช่อง (JSON, services/characterProfile.js) · '' = ไม่มี
if (!glossaryColumns.includes('profile')) db.exec("ALTER TABLE glossary_entries ADD COLUMN profile TEXT NOT NULL DEFAULT ''");
if (!glossaryColumns.includes('status')) {
  db.exec("ALTER TABLE glossary_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed'");
  db.exec("UPDATE glossary_entries SET status = 'trial' WHERE origin = 'auto'");
}

// สมุดบันทึกคำขอ Gemini (ทุกครั้งที่ยิง รวมที่ error) + สถานะโควตาของแต่ละโมเดล
// quota_day = วันตามเวลาแปซิฟิก (รอบรีเซ็ตโควตาของ Google) · created_at = เวลาแบบ ms
db.exec(`
  CREATE TABLE IF NOT EXISTS api_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    model TEXT NOT NULL,
    quota_day TEXT NOT NULL,
    ok INTEGER NOT NULL,
    status TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    duration_ms INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_api_usage_model_day ON api_usage (model, quota_day);
  CREATE TABLE IF NOT EXISTS model_state (
    model TEXT PRIMARY KEY,
    exhausted_until INTEGER
  );
`);

// แคชเก็บชื่อโมเดลที่แปลด้วย (แคชเดิมไม่มี = ไม่รู้)
const cacheColumns = db.prepare('PRAGMA table_info(translation_cache)').all().map((c) => c.name);
if (!cacheColumns.includes('model')) {
  db.exec('ALTER TABLE translation_cache ADD COLUMN model TEXT');
}

// รูปตัวละคร (24 พ.ย. 2026): แยกตาราง รายการศัพท์จะได้ไม่ต้องโหลดรูป · ลบตัวละคร = รูปหายตาม
db.exec(`
  CREATE TABLE IF NOT EXISTS character_images (
    entry_id INTEGER PRIMARY KEY REFERENCES glossary_entries(id) ON DELETE CASCADE,
    data BLOB NOT NULL,
    type TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )
`);

// คำที่ผู้ใช้ลบทิ้ง → ระบบจะไม่จดคำนี้ให้เรื่องนี้อีก (เก็บเป็นตัวพิมพ์เล็ก)
db.exec(`
  CREATE TABLE IF NOT EXISTS glossary_rejections (
    series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    source_lower TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (series_id, source_lower)
  )
`);

// ---------- เฟส 2: เก็บเป็นตอน + ตำแหน่งที่อ่าน ----------
// เรื่อง: แนวเรื่อง (JSON array ของข้อความ เช่น ["แฟนตาซี","ระบบ/เกม"]) ส่งเข้า prompt
// และตำแหน่งที่อ่านล่าสุด เก็บใน DB (ไม่ใช่เบราว์เซอร์) เพราะอ่านสลับมือถือ/คอม
const seriesColumns = db.prepare('PRAGMA table_info(series)').all().map((c) => c.name);
if (!seriesColumns.includes('genres')) db.exec("ALTER TABLE series ADD COLUMN genres TEXT NOT NULL DEFAULT '[]'");
if (!seriesColumns.includes('last_read_chapter_id')) db.exec('ALTER TABLE series ADD COLUMN last_read_chapter_id INTEGER');
if (!seriesColumns.includes('last_read_at')) db.exec('ALTER TABLE series ADD COLUMN last_read_at INTEGER');
if (!seriesColumns.includes('last_read_percent')) db.exec('ALTER TABLE series ADD COLUMN last_read_percent REAL NOT NULL DEFAULT 0');
// เรื่องย่อ + รูปปก (2c) · รูปปกเก็บเป็นไฟล์รูปในคอลัมน์ BLOB (ย่อในเบราว์เซอร์มาแล้ว ~300×400) ใช้ได้กับ Postgres (bytea) ตอน deploy
if (!seriesColumns.includes('synopsis')) db.exec("ALTER TABLE series ADD COLUMN synopsis TEXT NOT NULL DEFAULT ''");
if (!seriesColumns.includes('cover')) db.exec('ALTER TABLE series ADD COLUMN cover BLOB');
if (!seriesColumns.includes('cover_type')) db.exec('ALTER TABLE series ADD COLUMN cover_type TEXT');
if (!seriesColumns.includes('cover_updated_at')) db.exec('ALTER TABLE series ADD COLUMN cover_updated_at INTEGER');
// โน้ตสไตล์ที่ระบบเสนอ (เฟส 3): ขอจาก AI ครั้งเดียวตอนแปลบทแรกของเรื่องที่ยังไม่มีโน้ต · style_suggested = ขอไปแล้ว ไม่ขอซ้ำ
if (!seriesColumns.includes('style_suggestion')) db.exec('ALTER TABLE series ADD COLUMN style_suggestion TEXT');
// กฎสรรพนามของเรื่อง (3.11) JSON · '' = AI เลือกเอง
if (!seriesColumns.includes('pronoun_rule')) db.exec("ALTER TABLE series ADD COLUMN pronoun_rule TEXT NOT NULL DEFAULT ''");
// สำนวนที่เตือนของเรื่อง (25 พ.ย. 2026) JSON เฉพาะที่ต่างจากชุดของระบบ · '' = ใช้ชุดของระบบ
if (!seriesColumns.includes('style_rules')) db.exec("ALTER TABLE series ADD COLUMN style_rules TEXT NOT NULL DEFAULT ''");
if (!seriesColumns.includes('style_suggested')) {
  db.exec('ALTER TABLE series ADD COLUMN style_suggested INTEGER NOT NULL DEFAULT 0');
}

// ตอน: เก็บทั้งต้นฉบับ คำแปลของ AI และคำแปลที่ผู้ใช้แก้ (แยกกัน ย้อนกลับได้)
// status: draft (ยังไม่แปล) | translating | done | failed · เวลาทั้งหมดเป็น ms
// source_hash = hash ของต้นฉบับ ใช้กันเพิ่มตอนซ้ำในเรื่องเดียวกัน
// (SQL ในส่วนนี้เขียนให้ใช้ได้ทั้ง SQLite และ Postgres ตามกติกาเฟส 4)
db.exec(`
  CREATE TABLE IF NOT EXISTS chapters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    source_text TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    error TEXT,
    ai_translation TEXT,
    edited_translation TEXT,
    summary TEXT,
    model TEXT,
    translated_at INTEGER,
    read_at INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE (series_id, source_hash)
  );
  CREATE INDEX IF NOT EXISTS idx_chapters_series_position ON chapters (series_id, position);
`);

// ชื่อตอนภาษาไทย (บรรทัดแรกของคำแปล) ไว้แสดงให้นักอ่าน
const chapterColumns = db.prepare('PRAGMA table_info(chapters)').all().map((c) => c.name);
if (!chapterColumns.includes('title_th')) db.exec('ALTER TABLE chapters ADD COLUMN title_th TEXT');

// แจ้งว่าแปลแปลก (เฟส 2b): นักอ่านแตะย่อหน้าแล้วเลือกเหตุผล → ขึ้นที่โต๊ะนักแปลจนกว่าจะกด "แก้แล้ว"
// excerpt = คำแปลของย่อหน้านั้นตอนที่แจ้ง (เผื่อย่อหน้าเลื่อนภายหลัง) · resolved_at = null คือยังค้าง
db.exec(`
  CREATE TABLE IF NOT EXISTS chapter_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    paragraph_index INTEGER NOT NULL,
    reason TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    resolved_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_chapter_flags_chapter ON chapter_flags (chapter_id, resolved_at);
`);

// คิวแปล (Q2): queued_at ไม่เป็น null = อยู่ในคิว (status = 'queued' หรือ 'translating' ตอนที่คิวกำลังแปล)
// เก็บใน DB → ปิดเปิด server แล้วคิวยังอยู่ ทำต่อเอง
if (!chapterColumns.includes('queued_at')) db.exec('ALTER TABLE chapters ADD COLUMN queued_at INTEGER');

// เลขบท (2c): null/0 = ตอนนำ ไม่นับเป็นบท · title_custom = 1 คือผู้ใช้ตั้งชื่อไทยเอง (แปลใหม่/แก้คำแปลแล้วไม่ทับ)
// ตอนเดิมที่ยังไม่มีเลข เติมจากหัวตอนในชื่อ ("Chapter 1: …", "บท 2: …")
if (!chapterColumns.includes('number')) {
  const { parseHeading } = require('../utils/chapterTitle');
  db.exec('ALTER TABLE chapters ADD COLUMN number INTEGER');
  const setNumber = db.prepare('UPDATE chapters SET number = ? WHERE id = ?');
  for (const row of db.prepare('SELECT id, title FROM chapters').all()) {
    const parsed = parseHeading(row.title);
    if (parsed) setNumber.run(parsed.number, row.id);
  }
}
if (!chapterColumns.includes('title_custom')) {
  db.exec('ALTER TABLE chapters ADD COLUMN title_custom INTEGER NOT NULL DEFAULT 0');
}

// เฟส 3 ก้อน C: คำแปลค้าง (ถูกบล็อก/ขาดกลางทาง/กดหยุด) เก็บย่อหน้าที่ครบไว้ แปลต่อได้โดยไม่ต้องเริ่มใหม่
//   partial_translation = ข้อความ · partial_count = จำนวนย่อหน้าต้นฉบับที่แปลแล้ว · partial_skipped = JSON เลขย่อหน้าที่ข้าม (เก็บต้นฉบับไว้)
if (!chapterColumns.includes('partial_translation')) db.exec('ALTER TABLE chapters ADD COLUMN partial_translation TEXT');
if (!chapterColumns.includes('partial_count')) db.exec('ALTER TABLE chapters ADD COLUMN partial_count INTEGER');
if (!chapterColumns.includes('partial_skipped')) db.exec("ALTER TABLE chapters ADD COLUMN partial_skipped TEXT NOT NULL DEFAULT '[]'");
// เฟส 3 ก้อน B: ข้อเสนอเกลาที่ยังไม่ได้ตัดสิน (JSON) เก็บไว้ ปิดหน้าแล้วกลับมาดูได้ ไม่ต้องเสียคำขอซ้ำ
if (!chapterColumns.includes('refine_json')) db.exec('ALTER TABLE chapters ADD COLUMN refine_json TEXT');
// เฟส 3 ก้อน D: โมเดลประจำเรื่อง ('' = อัตโนมัติ)
if (!seriesColumns.includes('model_pref')) db.exec("ALTER TABLE series ADD COLUMN model_pref TEXT NOT NULL DEFAULT ''");
// เฟส 3.8 B: ตอนที่ผู้ใช้แปลเอง (ไม่ใช้ AI) · ฉบับแก้เริ่มจากสำเนาต้นฉบับ แล้วแทนทีละย่อหน้า
if (!chapterColumns.includes('manual')) db.exec('ALTER TABLE chapters ADD COLUMN manual INTEGER NOT NULL DEFAULT 0');
// เฟส 3.7: สิทธิ์ของเรื่อง (config/rights.js) · เรื่องเดิมทั้งหมด = ส่วนตัว
if (!seriesColumns.includes('rights')) db.exec("ALTER TABLE series ADD COLUMN rights TEXT NOT NULL DEFAULT 'private'");

// server ปิดกลางทางระหว่างแปล → ตอนที่ค้าง "กำลังแปล" กลับไปสถานะก่อนหน้า (ตอนที่อยู่ในคิว = กลับเข้าคิว)
db.exec(`
  UPDATE chapters SET status = CASE
      WHEN queued_at IS NOT NULL THEN 'queued'
      WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END
  WHERE status = 'translating'
`);

module.exports = db;
