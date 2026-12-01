const db = require('./client');

// แคชคำแปล คีย์ = (ข้อความต้นฉบับ, profile, context_hash)
// context_hash มาจาก systemInstruction ที่ใช้จริง ดู contextHashFor ใน geminiTranslate.js
// ส่งได้หลาย hash (คีย์ปัจจุบันก่อน แล้วคีย์แบบเก่า) จะคืนอันแรกที่เจอ → { text, model } หรือ null
async function getCached(text, profile, contextHashes) {
  const hashes = Array.isArray(contextHashes) ? contextHashes : [contextHashes];
  for (const hash of hashes) {
    const row = await db.get('SELECT translated_text, model FROM translation_cache WHERE source_text = ? AND profile = ? AND context_hash = ?', [text, profile, hash]);
    if (row) return { text: row.translated_text, model: row.model };
  }
  return null;
}

async function saveTranslation(text, profile, contextHash, translation, model = null) {
  await db.run(
    `INSERT INTO translation_cache (source_text, profile, context_hash, translated_text, model)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    [text, profile, contextHash, translation, model]
  );
}

module.exports = { getCached, saveTranslation };
