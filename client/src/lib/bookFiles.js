// ดาวน์โหลดงานแปล (เฟส 4.2): book จาก server ชุดเดียว → TXT / Markdown / Word (PDF สร้างที่ server: services/bookPdf.js) · ไม่ใช้ไลบรารี
// book = { series: { name }, chapters: [{ id, heading, paragraphs }] }

// ต้องตรงกับห้องอ่าน: บรรทัดหน้าต่างระบบ [..] 【..】
const SYSTEM_LINE = /^\s*[[【].*[\]】]\s*$/
export const isSystemLine = (text) => SYSTEM_LINE.test(text)

// Windows ห้าม <>:"/\|?* ช่องว่าง/จุดท้ายชื่อ และชื่อสงวน · ตัดยาว (ไทย 3 ไบต์/ตัว ระบบอื่นจำกัด 255 ไบต์)
export function safeFileName(name) {
  const clean = String(name)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  const short = [...clean].slice(0, 70).join('').replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(short) ? `_${short}` : short || 'NMT'
}

export function bookFileName(book, single) {
  if (!single) return `${safeFileName(book.series.name)} (${book.chapters.length} ตอน)`
  // ตัดทีละส่วน ชื่อเรื่องยาวจะได้ไม่กินชื่อตอน
  const series = [...safeFileName(book.series.name)].slice(0, 34).join('').trim()
  return safeFileName(`${series} - ${book.chapters[0].heading}`)
}

export function toTxt(book, single) {
  const chapters = book.chapters.map((c) => [c.heading, ...c.paragraphs].join('\n\n'))
  const text = single ? chapters[0] : `${book.series.name}\n\n\n${chapters.join('\n\n\n* * *\n\n\n')}`
  // BOM + CRLF = Notepad/โปรแกรมเก่าบน Windows เปิดไทยไม่เพี้ยน
  return `\ufeff${text}\n`.replace(/\n/g, '\r\n')
}

const mdLine = (line) => line.replace(/^([#>*+-]|\d+\.)/, '\\$1')
export function toMarkdown(book) {
  const chapters = book.chapters.map((c) => [`## ${c.heading}`, ...c.paragraphs.map(mdLine)].join('\n\n'))
  return `# ${book.series.name}\n\n${chapters.join('\n\n---\n\n')}\n`
}

// ---- Word (.docx = zip ของ XML) ----
const xml = (text) =>
  String(text)
    // อักขระที่ XML ไม่รับ (Word จะเปิดไฟล์ไม่ได้)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const PKG = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const FONT = 'Leelawadee UI' // มีหัว มากับ Windows ทุกเครื่อง

const para = (text, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`

const style = (id, name, pPr, size, extra = '') =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${pPr}</w:pPr><w:rPr>${extra}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`

const BOLD = '<w:b/><w:bCs/>'
// cs / bidi = ฟอนต์ ขนาด และภาษาของอักษรไทย (Word นับไทยเป็น complex script)
const STYLES = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="th-TH"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:style>${style('Title', 'Title', '<w:spacing w:before="3600" w:after="240"/><w:jc w:val="center"/>', 48, BOLD)}${style('Subtitle', 'Subtitle', '<w:jc w:val="center"/>', 24)}${style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:after="320"/><w:outlineLvl w:val="0"/>', 32, BOLD)}${style('SystemLine', 'System Line', '<w:spacing w:before="80" w:after="200"/><w:jc w:val="center"/>', 24)}</w:styles>`

const BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
const heading = (text, newPage) =>
  newPage ? para(text, 'Heading1').replace('</w:pPr>', '<w:pageBreakBefore/></w:pPr>') : para(text, 'Heading1')

export function docxParts(book, single) {
  const body = book.chapters.map(
    (c, i) => heading(c.heading, i > 0) + c.paragraphs.map((p) => para(p, isSystemLine(p) ? 'SystemLine' : null)).join('')
  )
  const cover = single ? '' : para(book.series.name, 'Title') + para(`${book.chapters.length} ตอน`, 'Subtitle') + BREAK
  return {
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${MAIN}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${MAIN}.styles+xml"/><Override PartName="/word/fontTable.xml" ContentType="${MAIN}.fontTable+xml"/><Override PartName="/word/footer1.xml" ContentType="${MAIN}.footer+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${OFFICE}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${OFFICE}/fontTable" Target="fontTable.xml"/><Relationship Id="rId3" Type="${OFFICE}/footer" Target="footer1.xml"/></Relationships>`,
    'word/styles.xml': STYLES,
    // เครื่องที่ไม่มีฟอนต์นี้ (เช่น Mac) ให้ใช้ Thonburi
    'word/fontTable.xml': `${HEAD}<w:fonts ${W}><w:font w:name="${FONT}"><w:altName w:val="Thonburi"/></w:font></w:fonts>`,
    'word/footer1.xml': `${HEAD}<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    'word/document.xml': `${HEAD}<w:document ${W} xmlns:r="${OFFICE}"><w:body>${cover}${body.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
const crc32 = (bytes) => {
  let crc = 0xffffffff
  for (const b of bytes) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
const deflate = async (bytes) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())

// { ชื่อไฟล์: ข้อความ } → Blob
async function zipBlob(files, type) {
  const locals = []
  const central = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = new TextEncoder().encode(name)
    const raw = new TextEncoder().encode(text)
    const data = await deflate(raw)
    // ช่วงที่หัวสองแบบเหมือนกัน: version, flags, method 8, เวลา (1 ม.ค. 1980), crc, ขนาด, ความยาวชื่อ
    const shared = new DataView(new ArrayBuffer(26))
    shared.setUint16(0, 20, true)
    shared.setUint16(4, 8, true)
    shared.setUint16(8, 0x21, true)
    shared.setUint32(10, crc32(raw), true)
    shared.setUint32(14, data.length, true)
    shared.setUint32(18, raw.length, true)
    shared.setUint16(22, nameBytes.length, true)
    locals.push(Uint8Array.of(0x50, 0x4b, 3, 4), shared.buffer, nameBytes, data)
    const tail = new DataView(new ArrayBuffer(14))
    tail.setUint32(10, at, true)
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), shared.buffer, tail.buffer, nameBytes)
    at += 30 + nameBytes.length + data.length
  }
  const size = central.reduce((n, part) => n + part.byteLength, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, Object.keys(files).length, true)
  end.setUint16(10, Object.keys(files).length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, at, true)
  return new Blob([...locals, ...central, end.buffer], { type })
}

export const toDocx = (book, single) => zipBlob(docxParts(book, single), `${MAIN}.document`)

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000) // มือถือบางเครื่องเริ่มบันทึกช้า
}
