// ค่าการเชื่อมต่อ Postgres (server บนเว็บ + ตัวย้ายข้อมูล)
// Supabase บังคับ SSL · มีใบรับรอง CA (NMT_DB_SSL_CA = ข้อความ PEM หรือที่อยู่ไฟล์) = ตรวจใบรับรองเต็ม
// ไม่มี CA = เข้ารหัสแต่ไม่ตรวจใบรับรอง (ใช้ได้ แต่ควรใส่ CA ตอนขึ้นเว็บ ดาวน์โหลดได้จากหน้า Database Settings ของ Supabase)
// localhost (CI / ในเครื่อง) = ไม่ใช้ SSL
const fs = require('node:fs');

function pgConfig(url, extra = {}) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error('ที่อยู่ฐานข้อมูล (connection string) ไม่ถูกต้อง');
  }
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  // sslmode ในที่อยู่ทำให้ pg ตั้งค่า SSL เองแบบที่ไม่ตรงกับข้างล่าง → ตัดออกแล้วตั้งเอง
  const clean = url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '');
  const caSetting = process.env.NMT_DB_SSL_CA;
  let ssl = false;
  if (!local) {
    const ca = caSetting ? (caSetting.includes('BEGIN CERTIFICATE') ? caSetting : fs.readFileSync(caSetting, 'utf8')) : null;
    ssl = ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
  }
  return { connectionString: clean, ssl, ...extra };
}

module.exports = { pgConfig };
