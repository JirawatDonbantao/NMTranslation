// ใส่ธีมที่เลือกไว้ก่อนหน้าเว็บโหลด (กันจอขาวแวบตอนเปิดในโหมดมืด)
// แยกเป็นไฟล์ (เดิมฝังใน index.html) เพื่อให้ CSP ห้ามสคริปต์ฝังได้ทั้งหมด (4.6 · public/_headers)
try {
  var t = JSON.parse(localStorage.getItem('nmt.appTheme'))
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t
} catch {
  // localStorage ใช้ไม่ได้ (โหมดส่วนตัวบางเบราว์เซอร์) = ใช้ธีมเริ่มต้น
}
