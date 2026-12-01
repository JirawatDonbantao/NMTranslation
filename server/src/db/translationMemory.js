const db = require('./client');
const { currentOwner } = require('../services/owner');
// แยกตามเจ้าของ (4.3c): แคชของคนหนึ่งไม่ถูกใช้ตอบอีกคน

// แคชคำแปล คีย์ = (ข้อความต้นฉบับ, profile, context_hash)
// context_hash มาจาก systemInstruction ที่ใช้จริง ดู contextHashFor ใน geminiTranslate.js
// ส่งได้หลาย hash (คีย์ปัจจุบันก่อน แล้วคีย์แบบเก่า) จะคืนอันแรกที่เจอ → { text, model } หรือ null
async function getCached(text, profile, contextHashes) {
  const hashes = Array.isArray(contextHashes) ? contextHashes : [contextHashes];
  for (const hash of hashes) {
    const row = await db.get('SELECT translated_text, model FROM translation_cache WHERE owner_id = ? AND source_text = ? AND profile = ? AND context_hash = ?', [currentOwner(), text, profile, hash]);
    if (row) return { text: row.translated_text, model: row.model };
  }
  return null;
}

async function saveTranslation(text, profile, contextHash, translation, model = null) {
  await db.run(
    `INSERT INTO translation_cache (owner_id, source_text, profile, context_hash, translated_text, model)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    [currentOwner(), text, profile, contextHash, translation, model]
  );
}

module.exports = { getCached, saveTranslation };
