import { linesOf, pageLinesToText } from './pdfText.js'

const MAX_PAGES = 15000
const fail = (message) => {
  throw Object.assign(new Error(message), { known: true })
}

// คืน { text, notes } · pdfjs = โมดูล pdf.js (ส่งเข้ามาเพื่อให้ทดสอบใน node ได้)
export async function readPdf(pdfjs, bytes) {
  // pdf.js ยึด buffer ไปให้ worker (ไฟล์ใหญ่ไม่ก๊อปซ้ำ) · ไม่ต้องใช้ฟอนต์/รัน JS ในไฟล์
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, verbosity: 0 })
  try {
    const pdf = await task.promise
    if (pdf.numPages > MAX_PAGES) fail(`PDF เกิน ${MAX_PAGES} หน้า แบ่งไฟล์ก่อน`)
    const pages = []
    let empty = 0
    let lost = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      const chars = items.reduce((sum, i) => sum + (i.str?.trim().length ?? 0), 0)
      if (chars < 5) empty++
      for (const i of items) if (i.str?.includes('\0')) lost += i.str.split('\0').length - 1
      pages.push(linesOf(items)) // เก็บเป็นบรรทัด ไม่เก็บชิ้นดิบ (ไฟล์หลายพันหน้ากินแรม)
      page.cleanup()
    }
    const total = pdf.numPages
    if (empty > total * 0.8) fail(total === empty ? 'PDF เป็นรูปสแกน ไม่มีตัวหนังสือให้อ่าน' : `PDF เป็นรูปสแกน ${empty} จาก ${total} หน้า อ่านไม่ได้`)
    const notes = []
    if (empty >= 5 || empty > total * 0.05) notes.push(`${empty} จาก ${total} หน้าไม่มีตัวหนังสือ (หน้าว่างหรือรูป) เนื้อหาอาจขาด`)
    if (lost) notes.push(`ตัวอักษรในไฟล์หาย ${lost.toLocaleString('en-US')} จุด ใช้ไฟล์ Word หรือ EPUB แทนดีกว่า`)
    return { text: pageLinesToText(pages), notes }
  } catch (err) {
    if (err.known) throw err
    if (err?.name === 'PasswordException') return fail('PDF ใส่รหัสผ่านไว้ เอารหัสออกก่อน')
    return fail('PDF เสีย หรือไม่ใช่ไฟล์ PDF')
  } finally {
    await task.destroy().catch(() => {})
  }
}
