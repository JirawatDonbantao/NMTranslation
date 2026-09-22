const db = require('./database');

function getCached(text) {
  const row = db.prepare('SELECT translated_text FROM translation_memory WHERE source_text = ?').get(text);
  return row ? row.translated_text : null;
}

function saveTranslation(text, translation) {
  db.prepare('INSERT OR IGNORE INTO translation_memory (source_text, translated_text) VALUES (?, ?)').run(text, translation);
}

module.exports = { getCached, saveTranslation };