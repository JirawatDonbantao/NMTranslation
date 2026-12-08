// ขนาดคำขอตามชนิดเส้นทาง (เฟส 4.6 ต่อ · 8 ธ.ค. 2026) · เดิมทุกเส้นทางรับได้ 32 MB
// คำขอใหญ่ = server ต้องอ่านเก็บในหน่วยความจำทั้งก้อนก่อนตรวจอะไรได้ (Render ฟรีมี 512 MB) → ให้ก้อนใหญ่เฉพาะที่จำเป็นจริง
//   32 MB  เพิ่มตอน (ไฟล์ทั้งเล่ม EPUB/ZIP แตกแล้ว ตอนละไม่เกิน 400,000 ตัว ไฟล์ละไม่เกิน 8 ล้านตัว)
//    4 MB  ข้อความทั้งตอน: แปลด่วน, แก้คำแปลทั้งตอน, นำเข้าคลังศัพท์ · รูป (ปก/ตัวละคร ไม่เกิน 600 KB แต่ base64 โตขึ้น 1/3)
//    1 MB  ที่เหลือทั้งหมด (แก้ย่อหน้า ชื่อ สรุป ศัพท์ สำนวน ฯลฯ ใช้ไม่ถึง 100 KB)
// i = ไม่สนตัวพิมพ์ ตาม Express (ถ้าไม่ตรงจะได้ขนาดเล็กสุด ซึ่งปลอดภัยกว่า)
const express = require('express');

const MB = 1024 * 1024;
const RULES = [
  { limit: 32 * MB, path: /^\/api\/series\/[^/]+\/chapters$/i },
  {
    limit: 4 * MB,
    path: /^\/api\/(translate(\/stream)?|chapters\/[^/]+\/translation|series\/[^/]+\/(glossary\/import|cover)|glossary\/[^/]+\/image)$/i,
  },
];
const DEFAULT_LIMIT = 1 * MB;

const limitFor = (path) => RULES.find((rule) => rule.path.test(path))?.limit ?? DEFAULT_LIMIT;

// สร้างตัวอ่าน JSON ไว้ครั้งเดียวต่อขนาด
const parsers = new Map();
function jsonBody(req, res, next) {
  const limit = limitFor(req.path);
  if (!parsers.has(limit)) parsers.set(limit, express.json({ limit }));
  return parsers.get(limit)(req, res, next);
}

module.exports = { jsonBody, limitFor, MB, DEFAULT_LIMIT };
