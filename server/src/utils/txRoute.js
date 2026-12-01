// route ที่อ่าน → แก้ → เขียน ใน tx เดียว · ตอบกลับหลัง COMMIT เท่านั้น
// เจอใน CI บน Postgres จริง (1 ธ.ค. 2026): ตอบ "บันทึกแล้ว" ก่อน commit → คำขอถัดไปอ่านได้ของเก่าแล้วเขียนทับ
// (SQLite/PGlite มีการเชื่อมต่อเดียว คำขอถัดไปต้องรอ tx อยู่แล้ว จึงไม่เห็นบัคนี้)
const db = require('../db/client');

function txRoute(handler) {
  return async (req, res) => {
    let pending = null;
    const deferred = new Proxy(res, {
      get(target, prop) {
        if (prop === 'status') {
          return (code) => {
            pending = { ...pending, status: code };
            return deferred;
          };
        }
        if (prop === 'json' || prop === 'send' || prop === 'end') {
          return (...args) => {
            pending = { ...pending, call: [prop, args] };
            return deferred;
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    await db.tx(() => handler(req, deferred));
    if (pending?.status) res.status(pending.status);
    if (pending?.call) res[pending.call[0]](...pending.call[1]);
  };
}

module.exports = { txRoute };
