// สิทธิ์ของเรื่อง — ต้องตรงกับ server/src/config/rights.js (เฟส 3.7)
export const RIGHTS = [
  { value: 'private', label: 'ส่วนตัว (อ่านเอง)', hint: 'แปลไว้อ่านเองเท่านั้น จะไม่มีวันเผยแพร่ให้คนอื่นได้ · ดึงตอนจากลิงก์ได้' },
  { value: 'licensed', label: 'ได้รับอนุญาตจากผู้เขียน', hint: 'มีหลักฐานว่าผู้เขียน/เจ้าของสิทธิ์อนุญาตให้แปล' },
  { value: 'own', label: 'งานเขียนของตัวเอง', hint: 'คุณเป็นผู้เขียนต้นฉบับเอง' },
  { value: 'public_domain', label: 'สาธารณสมบัติ (หมดลิขสิทธิ์)', hint: 'งานที่หมดอายุลิขสิทธิ์แล้ว' },
]

export const rightsLabel = (value) => RIGHTS.find((r) => r.value === value)?.label ?? RIGHTS[0].label
