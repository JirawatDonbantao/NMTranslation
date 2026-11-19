// เฟส 3.8 A: ป้ายและสรุปข้อมูลตัวละคร (ใช้ร่วมกันหลายหน้า)
export const WORLD_LABEL = { modern: 'โลกปัจจุบัน/อนาคต', ancient: 'โลกโบราณ/แฟนตาซี (ในฝันร้าย)' }

// สรุปสั้นใต้ชื่อตัวละครในตาราง เช่น "ฉัน → นาย/แก · โลกปัจจุบัน/อนาคต"
export function profileSummary(profile) {
  if (!profile) return ''
  const speech = profile.self || profile.others ? `${profile.self || '?'} → ${profile.others || '?'}` : ''
  return [speech, WORLD_LABEL[profile.world]].filter(Boolean).join(' · ')
}
