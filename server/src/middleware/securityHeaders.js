// หัวความปลอดภัยของคำตอบจาก server (เฟส 4.6) · server ตอบแค่ JSON / รูป / ไฟล์ดาวน์โหลด ไม่มีหน้า HTML
// - nosniff: เบราว์เซอร์ไม่เดาชนิดไฟล์เอง (รูปที่ผู้ใช้อัปโหลดถูกตีความเป็นสคริปต์ไม่ได้)
// - CSP default-src 'none' + frame-ancestors 'none': ถ้าเปิดคำตอบตรงๆ ในเบราว์เซอร์ ก็รันอะไรไม่ได้ และฝังในเว็บอื่นไม่ได้
// - Cache-Control private, no-cache: ข้อมูลส่วนตัว ไม่ให้ตัวกลาง (CDN/proxy) เก็บไว้ และถามเจ้าของทุกครั้ง
//   (เดิมรูปเป็น public 1 ปี → อาจค้างใน cache ร่วม และเครื่องเดียวกันเปลี่ยนบัญชีแล้วยังเห็น) · ETag ของ Express ทำให้ถามซ้ำเร็ว
// - HSTS เฉพาะบนเว็บ (https) · หัวของหน้าเว็บ (CSP ของ React) อยู่ที่ client/public/_headers (Cloudflare Pages)
const { onWeb } = require('../services/auth');

function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cache-Control': 'private, no-cache',
  });
  if (onWeb()) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.removeHeader('X-Powered-By');
  next();
}

module.exports = { securityHeaders };
