// แจ้งป้ายโควตาให้โหลดใหม่ (หลังแปลแต่ละครั้ง) + จัดรูปเวลาไทย
export const QUOTA_EVENT = 'nmt:quota'
export const refreshQuota = () => window.dispatchEvent(new Event(QUOTA_EVENT))

export const timeTH = (ms) =>
  new Date(ms).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })

