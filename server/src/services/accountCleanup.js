// งานเบื้องหลังของบัญชี (เฟส 4.7)
// - stopAllWork: หยุดงาน AI + เอาตอนออกจากคิว ทุกเรื่องของบัญชีนั้น (ขอลบบัญชี / ถูกระงับบัญชี)
// - purgeDue: ลบบัญชีที่ครบกำหนดแล้ว (รันตอนเปิด server และทุกวัน คู่กับล้างถังขยะ)
const db = require('../db/client');
const users = require('../db/userRepo');
const activeJobs = require('./activeJobs');
const queueWorker = require('./queueWorker');

async function stopAllWork(userId) {
  const rows = await db.all('SELECT id FROM series WHERE owner_id = ?', [userId]);
  for (const { id } of rows) {
    activeJobs.stopSeries(id);
    await queueWorker.cancel(id);
  }
  return rows.length;
}

async function purgeDue(now = Date.now(), log = console.log) {
  const purged = [];
  for (const id of await users.dueDeletions(now)) {
    await stopAllWork(id); // กันไว้อีกชั้น (ปกติหยุดไปตั้งแต่ตอนขอลบ)
    const who = await users.purgeUser(id, now);
    if (who) {
      purged.push(id);
      log(`🗑️ ลบบัญชีที่ครบ 7 วันแล้ว (${id})`);
    }
  }
  return purged;
}

module.exports = { stopAllWork, purgeDue };
