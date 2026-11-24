import { pagesToText } from './pdfText.js'

const MAX_PAGES = 3000
const fail = (message) => {
  throw Object.assign(new Error(message), { known: true })
}

// pdfjs = โมดูล pdf.js (ส่งเข้ามาเพื่อให้ทดสอบใน node ได้)
export async function readPdf(pdfjs, bytes) {
  // slice: pdf.js ยึด buffer ไปให้ worker · ไม่ต้องใช้ฟอนต์/รัน JS ในไฟล์
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, verbosity: 0 })
  try {
    const pdf = await task.promise
    if (pdf.numPages > MAX_PAGES) fail(`PDF เกิน ${MAX_PAGES} หน้า แบ่งไฟล์ก่อน`)
    const pages = []
    let chars = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      chars += items.reduce((sum, i) => sum + (i.str?.trim().length ?? 0), 0)
      pages.push(items)
      page.cleanup()
    }
    if (chars < pdf.numPages * 20) fail('PDF เป็นรูปสแกน ไม่มีตัวหนังสือให้อ่าน')
    return pagesToText(pages)
  } catch (err) {
    if (err.known) throw err
    if (err?.name === 'PasswordException') return fail('PDF ใส่รหัสผ่านไว้ เอารหัสออกก่อน')
    return fail('PDF เสีย หรือไม่ใช่ไฟล์ PDF')
  } finally {
    await task.destroy().catch(() => {})
  }
}
