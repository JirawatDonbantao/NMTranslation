const db = require('./database');

function getCached(text, profile) {
  const row = db
    .prepare('SELECT translated_text FROM translation_memory WHERE source_text = ? AND profile = ?')
    .get(text, profile);
  return row ? row.translated_text : null;
}

function saveTranslation(text, profile, translation) {
  db.prepare('INSERT OR IGNORE INTO translation_memory (source_text, profile, translated_text) VALUES (?, ?, ?)')
    .run(text, profile, translation);
}

module.exports = { getCached, saveTranslation };