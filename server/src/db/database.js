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
if (!glossaryColumns.includes('status')) {
  db.exec("ALTER TABLE glossary_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed'");
  db.exec("UPDATE glossary_entries SET status = 'trial' WHERE origin = 'auto'");
}

// คำที่ผู้ใช้ลบทิ้ง → ระบบจะไม่จดคำนี้ให้เรื่องนี้อีก (เก็บเป็นตัวพิมพ์เล็ก)
db.exec(`
  CREATE TABLE IF NOT EXISTS glossary_rejections (
    series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    source_lower TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (series_id, source_lower)
  )
`);

module.exports = db;
