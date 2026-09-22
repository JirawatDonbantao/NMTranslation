const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '../../translation_memory.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS translation_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_text TEXT NOT NULL UNIQUE,
    translated_text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

module.exports = db;