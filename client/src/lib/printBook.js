// PDF (เฟส 4.2c): จัดเล่มไว้ในหน้า (มองไม่เห็นบนจอ) แล้วเปิดหน้าพิมพ์ของเบราว์เซอร์ → ผู้ใช้เลือก "บันทึกเป็น PDF"
// เบราว์เซอร์วางสระ/วรรณยุกต์และตัดคำไทยให้เอง · รูปแบบอยู่ใน print.css
import { isSystemLine } from './bookFiles'
import { loadFont, READING_FONTS } from './readingFonts'

const el = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text })

let cleanup = null

export async function printBook(book, single, title) {
  cleanup?.()
  const box = el('div', '', '')
  box.id = 'nmt-print'
  box.lang = 'th'
  if (!single) {
    const cover = el('header', 'nmt-print-cover', '')
    cover.append(el('p', 'nmt-print-title', book.series.name), el('p', '', `${book.chapters.length} ตอน`))
    box.append(cover)
  }
  for (const chapter of book.chapters) {
    const section = el('section', '', '')
    section.append(el('h1', '', chapter.heading))
    for (const p of chapter.paragraphs) section.append(el('p', isSystemLine(p) ? 'nmt-print-system' : '', p))
    box.append(section)
  }
  document.body.append(box)
  document.documentElement.classList.add('nmt-printing')
  const oldTitle = document.title
  document.title = title // ชื่อไฟล์ PDF ที่เบราว์เซอร์เสนอ

  const done = () => {
    window.removeEventListener('afterprint', later)
    document.removeEventListener('pointerdown', done, true)
    document.removeEventListener('keydown', done, true)
    window.removeEventListener('hashchange', done)
    document.documentElement.classList.remove('nmt-printing')
    box.remove()
    if (document.title === title) document.title = oldTitle
    cleanup = null
  }
  // มือถือบางเครื่องบอก afterprint ตั้งแต่ยังเลือกที่บันทึกอยู่ → เก็บกวาดเมื่อผู้ใช้กลับมาแตะหน้าเว็บ
  const later = () => {
    document.addEventListener('pointerdown', done, true)
    document.addEventListener('keydown', done, true)
    window.addEventListener('hashchange', done)
  }
  cleanup = done
  await Promise.all([loadFont(READING_FONTS[0], 400), loadFont(READING_FONTS[0], 600)])
  if (cleanup !== done) return // กดใหม่ระหว่างรอ
  window.addEventListener('afterprint', later)
  window.print()
}
