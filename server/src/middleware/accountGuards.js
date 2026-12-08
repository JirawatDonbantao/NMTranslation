// ตัวกันตามสถานะ (เฟส 4.7) · วางหลังตัวกันทางเข้า (ownership) เพราะใช้ req.ownedSeries
// 1) บัญชีที่ขอลบแล้ว (รอ 7 วัน): อ่าน/ดาวน์โหลดได้ ยกเลิกการลบได้ ลบเรื่องได้ · แปล/แก้/เพิ่มไม่ได้
// 2) เรื่องที่ผู้ดูแลระงับ: เจ้าของยังอ่าน/ดาวน์โหลด/ลบเรื่องได้ · แปล/แก้/เพิ่มไม่ได้ เห็นเหตุผล
// ทั้งสองแบบ "ไม่ทำข้อมูลหาย" และบอกทางไปต่อในข้อความ
const READ = new Set(['GET', 'HEAD']);
// ใช้ได้เสมอ: จำตำแหน่งที่อ่าน, ลบทั้งเรื่อง, หยุดคิว
const ALWAYS = [/^PUT \/series\/\d+\/progress$/i, /^DELETE \/series\/\d+$/i, /^DELETE \/series\/\d+\/queue$/i];
// บัญชีที่ขอลบแล้วยังใช้ได้: หน้าบัญชีของฉัน (ยกเลิกการลบ ฯลฯ), ส่งข้อความหาผู้ดูแล
const DELETING_FREE = [/^\w+ \/me(\/|$)/i, /^POST \/feedback$/i];

const allowed = (req, extra = []) => {
  if (READ.has(req.method)) return true;
  const line = `${req.method} ${req.path}`;
  return [...ALWAYS, ...extra].some((re) => re.test(line));
};

function accountGuards(req, res, next) {
  if (req.user?.deleteAfter && !allowed(req, DELETING_FREE)) {
    return res.status(409).json({
      error: 'บัญชีนี้รอลบอยู่ อ่านและดาวน์โหลดได้ แต่แปลหรือแก้ไม่ได้ ถ้าเปลี่ยนใจ กด "ยกเลิกการลบ" ที่หน้าบัญชีของฉัน',
      code: 'ACCOUNT_DELETING',
      deleteAfter: req.user.deleteAfter,
    });
  }
  const series = req.ownedSeries;
  if (series?.suspendedAt && !allowed(req)) {
    return res.status(423).json({
      error: `เรื่องนี้ถูกผู้ดูแลระงับ: ${series.suspendReason || 'ไม่ได้ระบุเหตุผล'} · ยังอ่าน ดาวน์โหลด และลบได้ ถ้าคิดว่าผิดพลาด กด "ขอทบทวน" ในหน้าเรื่อง`,
      code: 'SERIES_SUSPENDED',
      reason: series.suspendReason,
    });
  }
  return next();
}

module.exports = { accountGuards };
