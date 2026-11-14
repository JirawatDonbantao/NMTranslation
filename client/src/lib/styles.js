// ค่าที่ใช้ร่วมกันหลายหน้า (แยกจากไฟล์ component ให้ hot reload ทำงานถูก)
export const ICON = { size: 18, strokeWidth: 1.75 }

export const inputClass =
  'w-full rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted/70 focus:border-brand focus:outline-none'

export const formatNumber = (n) => Number(n).toLocaleString('th-TH')

// 1 ตอน ≈ 1 คำขอ Gemini (บทยาวมากอาจถูกแบ่งในเฟส 3)
export const requestsFor = (chapterCount) => chapterCount
