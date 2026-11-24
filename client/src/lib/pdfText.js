// PDF เก็บแค่ตำแหน่งตัวอักษร ไม่มีย่อหน้า → ประกอบบรรทัดและย่อหน้าจากตำแหน่ง (ฟังก์ชันล้วน ทดสอบได้)
// pages = [[{ str, transform: [a,b,c,d,x,y], width, height }]] ตามที่ pdf.js คืน

const HEADING = /^\s*(?:(?:chapter|ch\.|episode|บทที่|ตอนที่)\s*\d+\b|prologue\b|epilogue\b)/i
// หัวตอนที่มีชื่อเรื่องนำหน้า ("ชื่อเรื่อง บทที่ 823 …") ห้ามนับเป็นหัวกระดาษซ้ำ
const HEADING_INSIDE = /(?:^|\s)(?:chapter|episode|บทที่|ตอนที่)\s*\d+/i
const END = /[.!?…:][”’"')\]]*$|[”"]$/
const low = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 5)] : 0)

export function linesOf(items) {
  const lines = []
  let cur = null
  for (const it of items) {
    if (typeof it.str !== 'string' || !it.str) continue
    const [a, b, , d, x, y] = it.transform
    if (Math.abs(b) > Math.abs(a) * 0.2) continue // ตัวหนังสือเอียง/ตั้ง เช่นลายน้ำ
    const h = it.height || Math.abs(d) || 1
    // ชิ้นที่เป็นช่องว่างเปล่าไม่เริ่มบรรทัด
    if (cur && Math.abs(y - cur.y) < 0.5 * Math.max(h, cur.h) && x >= cur.end - cur.h * 2) {
      const gap = x - cur.end
      if (gap > 0.2 * cur.h && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' '
      cur.text += it.str
      cur.end = Math.max(cur.end, x + (it.str.trim() ? it.width : 0))
      if (it.str.trim()) cur.h = Math.max(cur.h, h)
    } else if (it.str.trim()) {
      cur = { x, y, end: x + it.width, h, text: it.str }
      lines.push(cur)
    }
  }
  return lines.map((l) => ({ ...l, text: l.text.replace(/\0/g, '').replace(/\u0e4d\u0e32/g, '\u0e33').replace(/\s+/g, ' ').trim() })).filter((l) => l.text)
}

// หัว/ท้ายกระดาษ: บรรทัดบนสุด/ล่างสุดที่ซ้ำหลายหน้า และเลขหน้า · หัวตอนที่ขึ้นหน้าใหม่ทุกบทไม่ใช่หัวกระดาษ
function dropRunning(pages) {
  const zones = pages.map((lines) => {
    const byY = [...lines].sort((a, b) => b.y - a.y)
    return new Set([...byY.slice(0, 2), ...byY.slice(-2)])
  })
  const key = (l) => l.text.toLowerCase().replace(/\d+/g, '#')
  const count = new Map()
  for (const zone of zones) for (const k of new Set([...zone].map(key))) count.set(k, (count.get(k) ?? 0) + 1)
  const often = Math.max(3, pages.length * 0.25)
  return pages.map((lines, p) =>
    lines.filter((l) => {
      if (!zones[p].has(l) || !/[\p{L}\p{N}]/u.test(l.text)) return true
      if (HEADING.test(l.text) || HEADING_INSIDE.test(l.text)) return !zones.slice(Math.max(0, p - 2), p).some((z) => [...z].some((o) => o.text === l.text))
      const k = key(l)
      if (/^[-–—\s]*(?:page\s*)?#(?:\s*(?:\/|of)\s*#)?[-–—\s]*$/.test(k)) return count.get(k) < 2 && Number(/\d+/.exec(l.text)[0]) !== p + 1
      return count.get(k) < often
    })
  )
}

const THAI = /[฀-๿]/

export const pagesToText = (pageItems) => pageLinesToText(pageItems.map(linesOf))

export function pageLinesToText(pageLines) {
  const pages = dropRunning(pageLines)
  const all = pages.flat()
  if (!all.length) return ''
  const lefts = pages.map((lines) => Math.min(...lines.map((l) => l.x)))
  const widths = pages.flatMap((lines, p) => lines.map((l) => l.end - lefts[p])).sort((a, b) => a - b)
  const full = widths[Math.floor(widths.length * 0.9)] || 1
  // ค่าช่วงล่าง ไม่ใช่ค่ากลาง: นิยายที่บทพูดบรรทัดเดียวเยอะ ระยะส่วนใหญ่คือระยะระหว่างย่อหน้า
  const lineGap = low(pages.flatMap((lines) => lines.slice(1).map((l, i) => [lines[i].y - l.y, l.h]).filter(([g, h]) => g > 0.8 * h).map(([g]) => g)))
  const words = new Set((all.map((l) => l.text).join('\n').replace(/[a-z-]+-\n[a-z]+/gi, ' ').toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []))

  const paragraphs = []
  let text = ''
  let prev = null // { l, p }
  const flush = () => {
    if (text) paragraphs.push(text)
    text = ''
  }
  pages.forEach((lines, p) => {
    // หน้ารูปคั่นกลาง = เนื้อหาขาดช่วง ไม่ต่อย่อหน้าข้ามไป
    if (!lines.length) {
      flush()
      prev = null
    }
    for (const l of lines) {
      if (prev) {
        const o = prev.l
        const used = (o.end - lefts[prev.p]) / full
        const ended = END.test(o.text)
        const indent = l.x - lefts[p] > 0.8 * l.h
        const sameX = prev.p === p && Math.abs(l.x - o.x) < 0.2 * l.h
        const gap = prev.p === p ? o.y - l.y : 0
        const newPara =
          HEADING.test(l.text) ||
          !/[\p{L}\p{N}]/u.test(l.text) ||
          !/[\p{L}\p{N}]/u.test(o.text) ||
          gap > 1.3 * lineGap ||
          Math.abs(l.h - o.h) > 0.15 * Math.max(l.h, o.h) ||
          used < 0.7 ||
          (used < 0.88 && ended) ||
          (indent && !(sameX && used > 0.95 && !ended))
        if (newPara) flush()
      }
      if (!text) text = l.text
      else if (/­$/.test(text)) text = text.slice(0, -1) + l.text
      else if (/[a-z]-$/i.test(text) && /^[a-z]/.test(l.text)) {
        // คำที่ตัดปลายบรรทัด: ถ้าคำแบบมีขีดโผล่ที่อื่นในเล่มให้คงขีด ไม่งั้นต่อเป็นคำเดียว
        const head = /[a-z]+(?:-[a-z]+)*-$/i.exec(text)[0].toLowerCase()
        const tail = /^[a-z]+/.exec(l.text)[0]
        // ไม่เจอทั้งสองแบบ: ถ้าสองฝั่งเป็นคำจริงทั้งคู่ (rock-hard) คงขีด
        const keep = !words.has(head.slice(0, -1) + tail) && (words.has(head + tail) || (words.has(head.slice(0, -1)) && words.has(tail)))
        text = (keep ? text : text.slice(0, -1)) + l.text
      } else if (THAI.test(text.at(-1)) && THAI.test(l.text[0])) text += l.text
      else text += (/\S[-—]$/.test(text) ? '' : ' ') + l.text
      prev = { l, p }
    }
  })
  flush()
  return paragraphs.join('\n\n')
}
