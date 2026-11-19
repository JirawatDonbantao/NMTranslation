// สิทธิ์ของเรื่อง (เฟส 3.7 · หลักลิขสิทธิ์ที่วัฒน์ตัดสิน 19 พ.ย. 2026)
// V1 ยังไม่มีการเผยแพร่ แต่เก็บไว้ตั้งแต่ตอนนี้ เพื่อให้ V2 ล็อกได้ว่า "ส่วนตัว" = เผยแพร่ไม่ได้เด็ดขาด
// และใช้กันตัวดึงลิงก์ (ใช้ได้เฉพาะเรื่องส่วนตัว)
const RIGHTS = {
  private: { label: 'ส่วนตัว (อ่านเอง)', publishable: false },
  licensed: { label: 'ได้รับอนุญาตจากผู้เขียน', publishable: true },
  own: { label: 'งานเขียนของตัวเอง', publishable: true },
  public_domain: { label: 'สาธารณสมบัติ (หมดลิขสิทธิ์)', publishable: true },
};

const DEFAULT_RIGHTS = 'private';
const isRights = (value) => typeof value === 'string' && Object.hasOwn(RIGHTS, value);

module.exports = { RIGHTS, DEFAULT_RIGHTS, isRights };
