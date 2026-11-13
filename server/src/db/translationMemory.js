const db = require('./database');

// แคชคำแปล คีย์ = (ข้อความต้นฉบับ, profile, context_hash)
// context_hash มาจาก systemInstruction ที่ใช้จริง ดู buildSystemInstruction ใน geminiTranslate.js
function getCached(text, profile, contextHash) {
  const row = db
    .prepare(
      'SELECT translated_text FROM translation_cache WHERE source_text = ? AND profile = ? AND context_hash = ?'
    )
    .get(text, profile, contextHash);
  return row ? row.translated_text : null;
}

function saveTranslation(text, profile, contextHash, translation) {
  db.prepare(
    'INSERT OR IGNORE INTO translation_cache (source_text, profile, context_hash, translated_text) VALUES (?, ?, ?, ?)'
  ).run(text, profile, contextHash, translation);
}

module.exports = { getCached, saveTranslation };
