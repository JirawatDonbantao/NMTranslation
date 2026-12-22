// เลขรุ่นโครงตาราง (เฟส 4.3b) · ตาราง schema_migrations จำว่ารันรุ่นไหนไปแล้ว รันครั้งเดียวต่อรุ่น เรียงตามเลข
// รุ่น 1 = โครงตารางทั้งหมดก่อน 4.3b
//   SQLite: database.js สร้าง/เติมคอลัมน์แบบเดิมอยู่แล้ว (ไฟล์ในเครื่องมีข้อมูลจริง ห้ามสร้างใหม่) → แค่จดว่ารุ่น 1 แล้ว
//   Postgres: สร้างตารางทั้งหมดใหม่ (ฐานว่าง)
// เพิ่มรุ่นใหม่: ต่อท้าย MIGRATIONS ด้วยเลขถัดไป ใส่ทั้ง sqlite และ postgres · ห้ามแก้รุ่นที่ปล่อยไปแล้ว
// เวลาทั้งหมดเป็น ms (BIGINT ใน Postgres เพราะเกิน int 32 บิต)

const POSTGRES_BASELINE = `
CREATE TABLE IF NOT EXISTS series (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  style_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  genres TEXT NOT NULL DEFAULT '[]',
  last_read_chapter_id INTEGER,
  last_read_at BIGINT,
  last_read_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  synopsis TEXT NOT NULL DEFAULT '',
  cover BYTEA,
  cover_type TEXT,
  cover_updated_at BIGINT,
  style_suggestion TEXT,
  pronoun_rule TEXT NOT NULL DEFAULT '',
  style_rules TEXT NOT NULL DEFAULT '',
  style_suggested INTEGER NOT NULL DEFAULT 0,
  model_pref TEXT NOT NULL DEFAULT '',
  rights TEXT NOT NULL DEFAULT 'private'
);

-- คีย์ไม่ซ้ำของแคชใช้ md5 ของต้นฉบับ (ต้นฉบับยาวหลายแสนตัว ใส่ดัชนีตรงๆ ไม่ได้)
CREATE TABLE IF NOT EXISTS translation_cache (
  id SERIAL PRIMARY KEY,
  source_text TEXT NOT NULL,
  profile TEXT NOT NULL,
  context_hash TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  model TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_translation_cache_key ON translation_cache (md5(source_text), profile, context_hash);

CREATE TABLE IF NOT EXISTS glossary_entries (
  id SERIAL PRIMARY KEY,
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  target TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'term',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  origin TEXT NOT NULL DEFAULT 'manual',
  avoid TEXT NOT NULL DEFAULT '',
  profile TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'confirmed',
  UNIQUE (series_id, source)
);

CREATE TABLE IF NOT EXISTS api_usage (
  id SERIAL PRIMARY KEY,
  model TEXT NOT NULL,
  quota_day TEXT NOT NULL,
  ok INTEGER NOT NULL,
  status TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  duration_ms INTEGER,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_usage_model_day ON api_usage (model, quota_day);

CREATE TABLE IF NOT EXISTS model_state (
  model TEXT PRIMARY KEY,
  exhausted_until BIGINT
);

CREATE TABLE IF NOT EXISTS character_images (
  entry_id INTEGER PRIMARY KEY REFERENCES glossary_entries(id) ON DELETE CASCADE,
  data BYTEA NOT NULL,
  type TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS glossary_rejections (
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  source_lower TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (series_id, source_lower)
);

CREATE TABLE IF NOT EXISTS chapters (
  id SERIAL PRIMARY KEY,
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
  translated_at BIGINT,
  read_at BIGINT,
  created_at BIGINT NOT NULL,
  title_th TEXT,
  queued_at BIGINT,
  number INTEGER,
  title_custom INTEGER NOT NULL DEFAULT 0,
  partial_translation TEXT,
  partial_count INTEGER,
  partial_skipped TEXT NOT NULL DEFAULT '[]',
  refine_json TEXT,
  manual INTEGER NOT NULL DEFAULT 0,
  UNIQUE (series_id, source_hash)
);
CREATE INDEX IF NOT EXISTS idx_chapters_series_position ON chapters (series_id, position);
CREATE INDEX IF NOT EXISTS idx_chapters_queued ON chapters (status, queued_at);

CREATE TABLE IF NOT EXISTS chapter_flags (
  id SERIAL PRIMARY KEY,
  chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  paragraph_index INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  resolved_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_chapter_flags_chapter ON chapter_flags (chapter_id, resolved_at);
CREATE INDEX IF NOT EXISTS idx_glossary_series ON glossary_entries (series_id);

-- Supabase เปิด API อ่านตารางตรงจากหน้าเว็บได้ถ้าไม่ปิด: เปิด RLS ทุกตารางโดยไม่ให้สิทธิ์ใคร (server ต่อด้วยเจ้าของตาราง จึงไม่ติด)
ALTER TABLE series ENABLE ROW LEVEL SECURITY;
ALTER TABLE translation_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE glossary_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE character_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE glossary_rejections ENABLE ROW LEVEL SECURITY;
ALTER TABLE chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE chapter_flags ENABLE ROW LEVEL SECURITY;
`;

// ---------- รุ่น 2 (4.3c): ผู้ใช้ บัตรเชิญ คีย์ แจ้งปัญหา + เจ้าของข้อมูล ----------
// owner_id = users.id (ข้อความ: ในเครื่อง = 'local', บนเว็บ = id จาก Supabase Auth) · ไม่ผูก FK เพื่อให้สองฐานเหมือนกัน (SQLite เพิ่มคอลัมน์ที่มี FK ไม่ได้)
// ชื่อเรื่องห้ามซ้ำเฉพาะในบัญชีเดียวกัน · แคชคำแปล / บันทึกคำขอ / สถานะโควตา แยกตามเจ้าของ (แต่ละคนใช้คีย์ของตัวเอง)
const NEW_TABLES = (pk, time) => `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  terms_accepted_at ${time},
  created_at ${time} NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  id ${pk},
  code_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  expires_at ${time} NOT NULL,
  used_by TEXT REFERENCES users(id),
  used_at ${time},
  revoked_at ${time},
  created_at ${time} NOT NULL
);
CREATE TABLE IF NOT EXISTS user_keys (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'gemini',
  encrypted TEXT NOT NULL,
  last4 TEXT NOT NULL DEFAULT '',
  key_version INTEGER NOT NULL DEFAULT 1,
  updated_at ${time} NOT NULL,
  PRIMARY KEY (user_id, provider)
);
CREATE TABLE IF NOT EXISTS feedback (
  id ${pk},
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'bug',
  message TEXT NOT NULL,
  page TEXT NOT NULL DEFAULT '',
  created_at ${time} NOT NULL,
  resolved_at ${time}
);
`;
const LOCAL_USER = (now) => `INSERT INTO users (id, email, name, role, status, created_at) VALUES ('local', NULL, 'ในเครื่อง', 'admin', 'active', ${now}) ON CONFLICT DO NOTHING`;

// SQLite เปลี่ยน UNIQUE/PRIMARY KEY เดิมไม่ได้ ต้องสร้างตารางใหม่แล้วย้ายข้อมูล (วิธีที่ SQLite แนะนำ: ปิด foreign key ระหว่างทำ)
const SERIES_SQLITE = `CREATE TABLE series_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  style_note TEXT NOT NULL DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  genres TEXT NOT NULL DEFAULT '[]',
  last_read_chapter_id INTEGER,
  last_read_at INTEGER,
  last_read_percent REAL NOT NULL DEFAULT 0,
  synopsis TEXT NOT NULL DEFAULT '',
  cover BLOB,
  cover_type TEXT,
  cover_updated_at INTEGER,
  style_suggestion TEXT,
  pronoun_rule TEXT NOT NULL DEFAULT '',
  style_rules TEXT NOT NULL DEFAULT '',
  style_suggested INTEGER NOT NULL DEFAULT 0,
  model_pref TEXT NOT NULL DEFAULT '',
  rights TEXT NOT NULL DEFAULT 'private',
  owner_id TEXT NOT NULL DEFAULT 'local',
  UNIQUE (owner_id, name)
)`;
const CACHE_SQLITE = `CREATE TABLE translation_cache_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_text TEXT NOT NULL,
  profile TEXT NOT NULL,
  context_hash TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  model TEXT,
  owner_id TEXT NOT NULL DEFAULT 'local',
  UNIQUE (owner_id, source_text, profile, context_hash)
)`;
const MODEL_STATE_SQLITE = `CREATE TABLE model_state_v2 (
  model TEXT NOT NULL,
  exhausted_until INTEGER,
  owner_id TEXT NOT NULL DEFAULT 'local',
  PRIMARY KEY (owner_id, model)
)`;

async function ownersSqlite({ exec, query }) {
  for (const statement of splitSql(NEW_TABLES('INTEGER PRIMARY KEY AUTOINCREMENT', 'INTEGER'))) await exec(statement);
  await exec(LOCAL_USER(Date.now()));
  const rebuild = async (table, ddl) => {
    const old = (await query(`PRAGMA table_info(${table})`)).map((c) => c.name);
    await exec(ddl);
    const cols = old.join(', ');
    await exec(`INSERT INTO ${table}_v2 (${cols}) SELECT ${cols} FROM ${table}`);
    await exec(`DROP TABLE ${table}`);
    await exec(`ALTER TABLE ${table}_v2 RENAME TO ${table}`);
  };
  await rebuild('series', SERIES_SQLITE);
  await rebuild('translation_cache', CACHE_SQLITE);
  await rebuild('model_state', MODEL_STATE_SQLITE);
  await exec("ALTER TABLE api_usage ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'local'");
  await exec('CREATE INDEX IF NOT EXISTS idx_api_usage_owner_model_day ON api_usage (owner_id, model, quota_day)');
  const broken = await query('PRAGMA foreign_key_check');
  if (broken.length) throw new Error(`ย้ายตารางแล้วความสัมพันธ์เสีย ${JSON.stringify(broken.slice(0, 3))}`);
}

const OWNERS_POSTGRES = () => `${NEW_TABLES('SERIAL PRIMARY KEY', 'BIGINT')}
${LOCAL_USER(Date.now())};
ALTER TABLE series ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'local';
ALTER TABLE series DROP CONSTRAINT series_name_key;
ALTER TABLE series ADD CONSTRAINT series_owner_name_key UNIQUE (owner_id, name);
ALTER TABLE translation_cache ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'local';
DROP INDEX IF EXISTS idx_translation_cache_key;
CREATE UNIQUE INDEX idx_translation_cache_key ON translation_cache (owner_id, md5(source_text), profile, context_hash);
ALTER TABLE api_usage ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'local';
CREATE INDEX IF NOT EXISTS idx_api_usage_owner_model_day ON api_usage (owner_id, model, quota_day);
ALTER TABLE model_state ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'local';
ALTER TABLE model_state DROP CONSTRAINT model_state_pkey;
ALTER TABLE model_state ADD PRIMARY KEY (owner_id, model);
-- บนเว็บ: ทุกแถวต้องบอกเจ้าของเอง ลืมใส่ = error (ไม่ตกเป็นของ 'local' เงียบๆ)
ALTER TABLE series ALTER COLUMN owner_id DROP DEFAULT;
ALTER TABLE translation_cache ALTER COLUMN owner_id DROP DEFAULT;
ALTER TABLE api_usage ALTER COLUMN owner_id DROP DEFAULT;
ALTER TABLE model_state ALTER COLUMN owner_id DROP DEFAULT;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback ENABLE ROW LEVEL SECURITY;
`;

const MIGRATIONS = [
  { version: 1, name: 'baseline', sqlite: null, postgres: POSTGRES_BASELINE },
  { version: 2, name: 'owners', sqlite: ownersSqlite, postgres: OWNERS_POSTGRES, foreignKeysOff: true },
  // 4.3d ถังขยะตอน: deleted_at (ms) · null = ไม่ได้ลบ
  {
    version: 3,
    name: 'chapter_trash',
    sqlite: 'ALTER TABLE chapters ADD COLUMN deleted_at INTEGER;\nCREATE INDEX IF NOT EXISTS idx_chapters_series_deleted ON chapters (series_id, deleted_at);',
    postgres: 'ALTER TABLE chapters ADD COLUMN deleted_at BIGINT;\nCREATE INDEX IF NOT EXISTS idx_chapters_series_deleted ON chapters (series_id, deleted_at);',
  },
  // 4.7 ข้อตกลง / ลบบัญชี / ระงับเรื่อง (เพิ่มคอลัมน์อย่างเดียว ข้อมูลเดิมไม่แตะ)
  // users.terms_version = รุ่นข้อตกลงที่ยอมรับ · users.delete_after (ms) = ขอลบบัญชีแล้ว ลบจริงเมื่อถึงเวลานี้ (null = ปกติ)
  // series.suspended_at (ms) + suspend_reason = ผู้ดูแลระงับเรื่อง · feedback.series_id = เรื่องที่ขอทบทวน
  { version: 4, name: 'terms_delete_suspend', sqlite: migration4('INTEGER'), postgres: migration4('BIGINT') },
];

function migration4(time) {
  return `ALTER TABLE users ADD COLUMN terms_version TEXT;
ALTER TABLE users ADD COLUMN delete_after ${time};
ALTER TABLE series ADD COLUMN suspended_at ${time};
ALTER TABLE series ADD COLUMN suspend_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback ADD COLUMN series_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_feedback_open ON feedback (resolved_at, created_at);`;
}

const TABLES = ['series', 'translation_cache', 'glossary_entries', 'api_usage', 'model_state', 'character_images', 'glossary_rejections', 'chapters', 'chapter_flags', 'users', 'invites', 'user_keys', 'feedback'];

const splitSql = (sql) =>
  sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);

// exec(sql) = คำสั่งเดียว (ไม่ผ่านตัวแปลง ?) · tx(fn) · dialect
// คืนรุ่นที่เพิ่งรัน
async function migrate({ dialect, exec, query, tx }) {
  const now = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  await exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at ${now} NOT NULL)`);
  const done = new Set((await query('SELECT version FROM schema_migrations')).map((r) => Number(r.version)));
  const ran = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    // SQLite สร้างตารางใหม่แทนตารางที่ถูกอ้างถึง: ต้องปิด foreign key นอก tx (ในนั้นเปลี่ยนไม่ได้) ไม่งั้น DROP TABLE จะลบข้อมูลลูกตาม
    const fkOff = m.foreignKeysOff && dialect === 'sqlite';
    if (fkOff) await exec('PRAGMA foreign_keys = OFF');
    try {
      await tx(async () => {
        const sql = typeof m[dialect] === 'function' && dialect === 'postgres' ? m[dialect]() : m[dialect];
        if (typeof sql === 'function') await sql({ exec, query });
        else if (sql) for (const statement of splitSql(sql)) await exec(statement);
        await exec(`INSERT INTO schema_migrations (version, name, applied_at) VALUES (${m.version}, '${m.name}', ${Date.now()})`);
      });
    } finally {
      if (fkOff) await exec('PRAGMA foreign_keys = ON');
    }
    ran.push(m.version);
  }
  return ran;
}

// server ปิดกลางทางระหว่างแปล → ตอนที่ค้าง "กำลังแปล" กลับไปสถานะก่อนหน้า (ตอนที่อยู่ในคิว = กลับเข้าคิว) · รันตอนเปิดครั้งแรก
const RESET_TRANSLATING = `UPDATE chapters SET status = CASE
    WHEN queued_at IS NOT NULL THEN 'queued'
    WHEN ai_translation IS NULL THEN 'draft' ELSE 'done' END
  WHERE status = 'translating'`;

module.exports = { MIGRATIONS, TABLES, migrate, splitSql, RESET_TRANSLATING, LATEST: MIGRATIONS.at(-1).version };
