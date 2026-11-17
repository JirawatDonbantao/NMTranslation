// เหตุผล "แจ้งว่าแปลแปลก" (รหัสตรงกับ server/src/db/flagRepo.js)
export const FLAG_REASONS = [
  { id: 'name', label: 'ชื่อตัวละครเพี้ยน' },
  { id: 'confusing', label: 'ประโยคอ่านงง' },
  { id: 'leftover', label: 'คำหลุดภาษาอังกฤษ' },
  { id: 'meaning', label: 'ความหมายผิด' },
  { id: 'other', label: 'อื่นๆ' },
]

export const flagLabel = (reason) => FLAG_REASONS.find((r) => r.id === reason)?.label ?? reason
