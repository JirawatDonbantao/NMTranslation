// เปลี่ยนกุญแจเข้ารหัสคีย์ของผู้ใช้ (เฟส 4.5a)
// 1) สร้างกุญแจใหม่: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
// 2) ตั้ง NMT_KEY_SECRET = กุญแจใหม่ และ NMT_KEY_SECRET_PREVIOUS = กุญแจเก่า (ระหว่างนี้ server ยังอ่านคีย์เดิมได้)
// 3) รันสคริปต์นี้ (ใช้ฐานข้อมูลเดียวกับ server: DATABASE_URL / NMT_DB_PATH) → เข้ารหัสใหม่ทุกแถว
// 4) ลบ NMT_KEY_SECRET_PREVIOUS ออก
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const db = require('../src/db/client');
const userKeys = require('../src/services/userKeys');

(async () => {
  if (!process.env.NMT_KEY_SECRET) throw new Error('ยังไม่ได้ตั้ง NMT_KEY_SECRET (กุญแจใหม่)');
  const { updated, failed } = await userKeys.reencryptAll();
  console.log(`เข้ารหัสใหม่แล้ว ${updated} คีย์`);
  if (failed.length) {
    console.log(`ถอดไม่ได้ ${failed.length} คีย์ (ผู้ใช้ต้องใส่คีย์ใหม่): ${failed.join(', ')}`);
    process.exitCode = 1;
  }
  await db.close();
})().catch((error) => {
  console.error(`ไม่สำเร็จ: ${error.message}`);
  process.exit(1);
});
