// กันเว็บอื่นสั่ง server ในเครื่อง (ลบเรื่อง/ใช้โควตา) ผ่านเบราว์เซอร์ของผู้ใช้ · ตรวจ 25 พ.ย. 2026: เดิม cors() เปิดทุกเว็บ
// ยอมเฉพาะหน้าเว็บจากเครื่องนี้/วงแลน หรือที่อยู่ใน CORS_ORIGIN (คั่นด้วยจุลภาค ใช้ตอน deploy)
// ตรวจ Host ด้วย กัน DNS rebinding (โดเมนของคนอื่นที่ชี้มาที่ 127.0.0.1)
const net = require('net');

const allowedOrigins = () => (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);

function isLocalHost(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return false;
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(host)) return host === '::1' || /^f[cd]/.test(host) || host.startsWith('fe80');
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || !host.includes('.');
}

const parse = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

function originAllowed(origin) {
  const url = parse(origin); // "null" (ไฟล์/iframe แซนด์บ็อกซ์) = ไม่ยอม
  return Boolean(url) && (isLocalHost(url.hostname) || allowedOrigins().includes(url.origin));
}

function sameSite(req, res, next) {
  const { origin, host } = req.headers;
  const deny = () => res.status(403).json({ error: 'ไม่อนุญาตให้เว็บอื่นเรียก server นี้' });
  if (!allowedOrigins().length && !isLocalHost(parse(`http://${host}`)?.hostname)) return deny();
  if (origin !== undefined) return originAllowed(origin) ? next() : deny();
  // ไม่มี Origin (เช่น <img> จากเว็บอื่น) เบราว์เซอร์ใหม่บอกไว้ใน Sec-Fetch-Site
  return req.headers['sec-fetch-site'] === 'cross-site' ? deny() : next();
}

module.exports = { sameSite, originAllowed, isLocalHost };
