// SQL ตรงๆ ใน test ผ่านตัวกลาง (ใช้ได้ทั้ง SQLite และ Postgres) · ไม่ใช่ *.test.js จึงไม่รันเอง
const db = require('../src/db/client');

module.exports = {
  run: (sql, params = []) => db.run(sql, params),
  get: (sql, params = []) => db.get(sql, params),
  all: (sql, params = []) => db.all(sql, params),
  // หลายคำสั่งคั่นด้วย ;
  exec: async (sql) => {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await db.run(statement);
  },
  get dialect() {
    return db.dialect;
  },
};
