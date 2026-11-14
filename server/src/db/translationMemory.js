const db = require('./database');

// แคชคำแปล คีย์ = (ข้อความต้นฉบับ, profile, context_hash)
// context_hash มาจาก systemInstruction ที่ใช้จริง ดู contextHashFor ใน geminiTranslate.js
// ส่งได้หลาย hash (คีย์ปัจจุบันก่อน แล้วคีย์แบบเก่า) จะคืนอันแรกที่เจอ → { text, model } หรือ null
function getCached(text, profile, contextHashes) {
  const hashes = Array.isArray(contextHashes) ? contextHashes : [contextHashes];
  const statement = db.prepare(
    'SELECT translated_text, model FROM translation_cache WHERE source_text = ? AND profile = ? AND context_hash = ?'
  );
  for (const hash of hashes) {
    const row = statement.get(text, profile, hash);
    if (row) return { text: row.translated_text, model: row.model };
  }
  return null;
}

function saveTranslation(text, profile, contextHash, translation, model = null) {
  db.prepare(
    `INSERT OR IGNORE INTO translation_cache (source_text, profile, context_hash, translated_text, model)
     VALUES (?, ?, ?, ?, ?)`
  ).run(text, profile, contextHash, translation, model);
}

module.exports = { getCached, saveTranslation };
