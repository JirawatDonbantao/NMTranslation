// อ่านไฟล์ต้นฉบับหลายแบบเป็นข้อความ (ในเบราว์เซอร์ ไม่ส่งไฟล์ไปที่อื่น · PDF ใช้ pdf.js นอกนั้นไม่ใช้ไลบรารี)
// .txt .md .html .docx .odt .epub .pdf และ .zip ที่มีไฟล์เหล่านี้ข้างใน
// คืน { items: [{ id, source, name, label, text }], problems: [{ file, reason }] } · source = ไฟล์ที่ผู้ใช้เลือก, name = ใช้หาเลข/ชื่อตอน, label = ชื่อที่โชว์

export const ACCEPT = '.txt,.md,.html,.htm,.xhtml,.docx,.odt,.epub,.pdf,.zip'
const READABLE = /\.(txt|md|html?|xhtml|docx|odt|epub|pdf)$/i
const REASONS = {
  doc: 'Word รุ่นเก่า (.doc) อ่านไม่ได้ เปิดแล้วบันทึกเป็น .docx ก่อน',
  rtf: 'RTF ยังไม่รองรับ เปิดใน Word แล้วบันทึกเป็น .docx',
  rar: 'RAR ยังไม่รองรับ แตกไฟล์แล้วบีบเป็น .zip',
  '7z': '7z ยังไม่รองรับ แตกไฟล์แล้วบีบเป็น .zip',
  mobi: 'MOBI ยังไม่รองรับ แปลงเป็น EPUB ก่อน',
  azw3: 'AZW3 ยังไม่รองรับ แปลงเป็น EPUB ก่อน',
}
const MB = 1024 * 1024
export const LIMITS = { file: 50 * MB, unpacked: 80 * MB, entries: 5000, item: 390_000 }

const extOf = (name) => (/\.([^./\\]+)$/.exec(name)?.[1] ?? '').toLowerCase()
const baseOf = (path) => path.split('/').pop()
const fail = (message) => {
  throw Object.assign(new Error(message), { known: true })
}

// ---------- ข้อความ ----------
export function decodeText(bytes) {
  const [a, b] = bytes
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes) // ไฟล์อังกฤษเก่าจาก Windows
  }
}

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', deg: '°', times: '×', shy: '', zwnj: '', zwj: '',
  eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', ccedil: 'ç', iuml: 'ï',
  iacute: 'í', ntilde: 'ñ', oacute: 'ó', ocirc: 'ô', ouml: 'ö', uacute: 'ú', uuml: 'ü', szlig: 'ß',
}
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, code) => {
    if (code[0] !== '#') return NAMED[code] ?? NAMED[code.toLowerCase()] ?? all
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''
  })
}

const tidy = (text) =>
  text
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const BLOCKS = 'p|div|h[1-6]|li|tr|blockquote|section|article|header|footer|main|table|ul|ol|dl|dt|dd|hr|pre|figure|figcaption|body'
// หน้าเว็บ/บท EPUB → ข้อความ (ย่อหน้าคั่นด้วยบรรทัดว่าง)
export function htmlToText(html) {
  return tidy(
    decodeEntities(
      html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(head|script|style|nav|svg|noscript|template|rt|rp)\b(?:[^>]*[^>/])?>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/\s+/g, ' ')
        .replace(/<br\b[^>]*>/gi, '\n')
        .replace(new RegExp(`</?(?:${BLOCKS})\\b[^>]*>`, 'gi'), '\n\n')
        .replace(/<\/?[a-z!?][^>]*>/gi, '')
    )
  )
}

// Word: ไล่ตามลำดับ ข้อความ / แท็บ / ขึ้นบรรทัด / จบย่อหน้า (ข้อความที่ถูกลบแบบ track changes เป็น w:delText จึงไม่ติดมา)
export function docxToText(xml) {
  const clean = xml.replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/g, '').replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  let out = ''
  for (const m of clean.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)\b[^>]*>|<\/w:p>/g)) {
    if (m[1] !== undefined) out += decodeEntities(m[1])
    else if (m[2] === 'tab') out += ' '
    else if (m[2] === 'noBreakHyphen') out += '-'
    else out += m[2] ? '\n' : '\n\n'
  }
  return tidy(out)
}

export function odtToText(xml) {
  return tidy(
    decodeEntities(
      (/<office:body\b[^>]*>([\s\S]*)<\/office:body>/.exec(xml)?.[1] ?? xml)
        .replace(/<(text:tracked-changes|text:note|office:annotation)\b[\s\S]*?<\/\1>/g, '')
        .replace(/\s+/g, ' ')
        .replace(/<text:(s|tab)\b[^>]*>/g, ' ')
        .replace(/<text:line-break\b[^>]*>/g, '\n')
        .replace(/<\/text:(p|h)>/g, '\n\n')
        .replace(/<[^>]+>/g, '')
    )
  )
}

// ---------- ZIP (docx/odt/epub ก็เป็น zip) ----------
async function inflate(bytes, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      fail('แตกไฟล์แล้วใหญ่เกินไป')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

// budget = { left } ใช้ร่วมกันทั้งไฟล์ (รวม zip ที่มี docx ข้างใน)
export function openZip(bytes, budget = { left: LIMITS.unpacked }) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  const stop = Math.max(0, end - 65535)
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < stop || end < 0) fail('ไฟล์เสียหรือไม่ใช่ไฟล์แบบที่นามสกุลบอก')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  if (count === 0xffff || at === 0xffffffff) fail('ไฟล์ zip ใหญ่เกินไป')
  if (count > LIMITS.entries) fail(`มีไฟล์ข้างในเกิน ${LIMITS.entries} ไฟล์`)
  const entries = new Map()
  try {
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new RangeError()
      const flags = view.getUint16(at + 8, true)
      const nameLength = view.getUint16(at + 28, true)
      const raw = bytes.subarray(at + 46, at + 46 + nameLength)
      let path
      try {
        path = new TextDecoder('utf-8', { fatal: true }).decode(raw)
      } catch {
        path = new TextDecoder(flags & 0x800 ? 'utf-8' : 'windows-874').decode(raw) // ชื่อไฟล์ไทยจาก Windows เก่า
      }
      entries.set(path.replace(/\\/g, '/'), {
        locked: Boolean(flags & 1),
        method: view.getUint16(at + 10, true),
        packed: view.getUint32(at + 20, true),
        offset: view.getUint32(at + 42, true),
      })
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
  } catch (err) {
    if (err instanceof RangeError) fail('ไฟล์ zip เสีย')
    throw err
  }
  const read = async (path) => {
    const e = entries.get(path)
    if (!e) return null
    if (e.locked) fail('ไฟล์ใส่รหัสผ่านไว้ เอารหัสออกก่อน')
    if (e.method !== 0 && e.method !== 8) fail('บีบอัดด้วยวิธีที่ไม่รองรับ บีบเป็น .zip แบบปกติใหม่')
    try {
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true)
      const data = bytes.subarray(start, start + e.packed)
      if (e.method === 0 && data.length > budget.left) fail('แตกไฟล์แล้วใหญ่เกินไป')
      const out = e.method === 0 ? data : await inflate(data, budget.left)
      budget.left -= out.length
      return out
    } catch (err) {
      if (err.known) throw err
      return fail('ไฟล์ข้างในเสีย อ่านไม่ได้')
    }
  }
  const text = async (path) => {
    const data = await read(path)
    return data ? decodeText(data) : null
  }
  return { paths: [...entries.keys()], read, text }
}

// ---------- EPUB ----------
const attr = (tag, name) => decodeEntities(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined) ?? '')
function resolvePath(base, href) {
  let path = href.split('#')[0]
  try {
    path = decodeURIComponent(path)
  } catch {
    // ชื่อมี % จริงๆ ใช้ตามเดิม
  }
  const out = base.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}
function headingOf(html) {
  const found = [...html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((m) => htmlToText(m[1]).replace(/\s+/g, ' ')).filter(Boolean)
  if (!found.length) return ''
  // <h1>Chapter 5</h1><h2>The Cave</h2> → ชื่อเดียวกัน
  return (/^(?:chapter|episode)\s*\d+[.:]?$/i.test(found[0]) && found[1] ? `${found[0]} ${found[1]}` : found[0]).slice(0, 120)
}
async function readEpub(file, zip) {
  const container = await zip.text('META-INF/container.xml')
  const opfPath = container && attr(/<rootfile\b[^>]*>/i.exec(container)?.[0] ?? '', 'full-path')
  const opf = opfPath && (await zip.text(opfPath))
  if (!opf) fail('EPUB เสีย หาสารบัญไฟล์ไม่เจอ')
  const manifest = new Map()
  for (const [tag] of opf.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)) manifest.set(attr(tag, 'id'), { path: resolvePath(opfPath, attr(tag, 'href')), type: attr(tag, 'media-type'), nav: /\bnav\b/.test(attr(tag, 'properties')) })
  const locked = (await zip.text('META-INF/encryption.xml')) ?? ''
  const items = []
  for (const [tag] of opf.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)) {
    const entry = manifest.get(attr(tag, 'idref'))
    if (!entry || entry.nav || attr(tag, 'linear') === 'no' || !/html/i.test(entry.type || entry.path)) continue
    if (locked.includes(`"${entry.path}"`)) fail('EPUB ล็อกลิขสิทธิ์ (DRM) อ่านไม่ได้')
    const html = await zip.text(entry.path)
    const text = html && htmlToText(html)
    if (!text) continue // ปก/หน้ารูป
    const heading = headingOf(html)
    items.push({ id: `${file}#${items.length + 1}`, name: heading, label: heading || text.split('\n')[0].slice(0, 80), text })
  }
  if (!items.length) fail('ไม่มีข้อความในไฟล์นี้')
  return items
}

// ---------- รวม ----------
const HEADING_LINE = /^\s*(?:chapter|ch\.|episode|บทที่|ตอนที่)\s*\d+\b/i
// ไฟล์เดียวทั้งเล่มยาวเกินเพดานต่อชิ้นของ server → ตัดที่หัวตอน
export function splitLong(item, limit = LIMITS.item) {
  if (item.text.length <= limit) return [item]
  const parts = []
  let lines = []
  let size = 0
  for (const line of item.text.split('\n')) {
    if (HEADING_LINE.test(line) && lines.length && size > limit / 2) {
      parts.push(lines.join('\n'))
      lines = []
      size = 0
    }
    lines.push(line)
    size += line.length + 1
  }
  parts.push(lines.join('\n'))
  if (parts.some((p) => p.length > limit)) fail('ยาวเกินไปและหาหัวตอน (เช่น Chapter 1) ไม่เจอ แบ่งเป็นหลายไฟล์ก่อน')
  return parts.map((text, i) => ({ id: `${item.id}#${i + 1}`, name: '', label: `${item.label} (ส่วนที่ ${i + 1})`, text }))
}

async function readBytes(id, bytes, budget, readPdf) {
  const ext = extOf(id)
  const name = baseOf(id)
  const one = (text) => {
    if (!text.trim()) fail('ไม่มีข้อความในไฟล์นี้')
    if (text.includes('\u0000')) fail('ไม่ใช่ไฟล์ข้อความ')
    return splitLong({ id, name, label: name, text })
  }
  if (/^(html?|xhtml)$/.test(ext)) return one(htmlToText(decodeText(bytes)))
  if (ext === 'pdf') return one(await readPdf(bytes))
  if (ext === 'epub') return (await readEpub(id, openZip(bytes, budget))).flatMap((i) => splitLong(i))
  if (ext === 'docx') {
    const zip = openZip(bytes, budget)
    const rels = (await zip.text('_rels/.rels')) ?? ''
    const main = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => /\/officeDocument$/.test(attr(t, 'Type')))
    const path = main ? resolvePath('', attr(main, 'Target')) : 'word/document.xml'
    return one(docxToText((await zip.text(path)) ?? fail('ไฟล์ Word เสีย หาเนื้อหาไม่เจอ')))
  }
  if (ext === 'odt') return one(odtToText((await openZip(bytes, budget).text('content.xml')) ?? fail('ไฟล์ ODT เสีย หาเนื้อหาไม่เจอ')))
  return one(decodeText(bytes))
}

const reasonOf = (name) => REASONS[extOf(name)] ?? 'ชนิดไฟล์นี้ยังไม่รองรับ'

const defaultPdf = async (bytes) => {
  const load = await import('./pdfLoader').catch(() => fail('โหลดตัวอ่าน PDF ไม่ได้ เช็กเน็ตหรือรีเฟรชหน้า'))
  return load.default(bytes)
}

export async function readImportFiles(fileList, { readPdf = defaultPdf } = {}) {
  const items = []
  const problems = []
  for (const file of fileList) {
    const isZip = extOf(file.name) === 'zip'
    const plain = file.type?.startsWith('text/') && !REASONS[extOf(file.name)]
    if (!isZip && !READABLE.test(file.name) && !plain) {
      problems.push({ file: file.name, reason: reasonOf(file.name) })
      continue
    }
    try {
      if (file.size > LIMITS.file) fail(`ใหญ่เกิน ${LIMITS.file / MB} MB`)
      const bytes = new Uint8Array(await file.arrayBuffer())
      const budget = { left: LIMITS.unpacked }
      if (!isZip) {
        items.push(...(await readBytes(file.name, bytes, budget, readPdf)).map((i) => ({ ...i, source: file.name })))
        continue
      }
      const zip = openZip(bytes, budget)
      const paths = zip.paths
        .filter((p) => !p.endsWith('/') && !/(^|\/)(__MACOSX\/|\.|~\$|thumbs\.db$|desktop\.ini$)/i.test(p))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      let got = 0
      for (const path of paths) {
        if (!READABLE.test(path)) {
          if (REASONS[extOf(path)] || extOf(path) === 'zip') problems.push({ file: `${file.name} › ${baseOf(path)}`, reason: extOf(path) === 'zip' ? 'zip ซ้อน zip แตกออกมาก่อน' : reasonOf(path) })
          continue
        }
        try {
          // id มีชื่อ zip นำหน้า กันชื่อซ้ำข้ามโฟลเดอร์ · name เหลือชื่อไฟล์ล้วน
          const list = await readBytes(`${file.name}/${path}`, await zip.read(path), budget, readPdf)
          items.push(...list.map((i) => ({ ...i, source: file.name })))
          got += list.length
        } catch (err) {
          problems.push({ file: `${file.name} › ${baseOf(path)}`, reason: err.known ? err.message : 'อ่านไม่ได้' })
        }
      }
      if (!got && !problems.some((p) => p.file.startsWith(`${file.name} › `))) fail('ไม่มีไฟล์ที่อ่านได้ข้างใน')
    } catch (err) {
      problems.push({ file: file.name, reason: err.known ? err.message : 'อ่านไม่ได้ ไฟล์อาจเสีย' })
    }
  }
  return { items, problems }
}
