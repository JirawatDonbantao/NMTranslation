// ไดอาแกรม README/Artifact (SVG ใช้ตัวแปรสี --d-*) ตามกติกา diagram-design: เส้นตั้งฉาก, ป้ายห่างเส้น, สีเน้น ≤ 2
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const T = (x, y, s, { size = 15, w = 400, fill = 'ink', anchor = 'middle' } = {}) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="var(--d-${fill})" text-anchor="${anchor}">${esc(s)}</text>`
export const box = (x, y, w, h, title, subs = [], { focal = false, store = false } = {}) => {
  const cx = x + w / 2, n = subs.length
  const y0 = y + h / 2 - (n * 20) / 2 + 6
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="var(--d-${focal ? 'tint' : store ? 'fill2' : 'fill'})" stroke="var(--d-${focal ? 'accent' : 'line'})" stroke-width="${focal ? 2 : 1.2}"/>` + T(cx, y0, title, { w: 600, size: 17, fill: focal ? 'accentInk' : 'ink' }) + subs.map((s, i) => T(cx, y0 + 23 + i * 20, s, { size: 14, fill: 'muted' })).join('')
}
const path = (d, { dash = false, accent = false } = {}) => `<path d="${d}" fill="none" stroke="var(--d-${accent ? 'accent' : 'wire'})" stroke-width="1.6"${dash ? ' stroke-dasharray="5,4"' : ''} marker-end="url(#ID-${accent ? 'a2' : 'a1'})"/>`
const lab = (x, y, s, anchor = 'middle') => T(x, y, s, { size: 14, fill: 'muted', anchor })
const zone = (x, y, w, h, s) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="var(--d-zone)" stroke="var(--d-line)" stroke-width="1" stroke-dasharray="4,4"/>` + T(x + 20, y + 26, s, { size: 14, w: 600, fill: 'muted', anchor: 'start' })
const diamond = (cx, cy, hw, hh, a, b) => `<path d="M${cx} ${cy - hh} L${cx + hw} ${cy} L${cx} ${cy + hh} L${cx - hw} ${cy} Z" fill="var(--d-fill)" stroke="var(--d-line)" stroke-width="1.2"/>` + T(cx, cy - 2, a, { w: 600, size: 15 }) + T(cx, cy + 18, b, { w: 600, size: 15 })
const svg = (id, w, h, title, desc, body, y0 = 0) => `<svg viewBox="0 ${y0} ${w} ${h}" role="img" aria-labelledby="${id}-title ${id}-desc" xmlns="http://www.w3.org/2000/svg" font-family="'Noto Sans Thai','Noto Sans',sans-serif"><title id="${id}-title">${title}</title><desc id="${id}-desc">${desc}</desc><defs><marker id="${id}-a1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1 L9 5 L0 9 Z" fill="var(--d-wire)"/></marker><marker id="${id}-a2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1 L9 5 L0 9 Z" fill="var(--d-accent)"/></marker></defs><rect y="${y0}" width="${w}" height="${h}" fill="var(--d-bg)"/>${body.replaceAll('#ID-', `#${id}-`)}</svg>`

function system() {
  const a = [
    path('M248 136 H352'), lab(300, 124, 'REST'),
    path('M156 336 V176'), lab(164, 262, 'ข้อความ', 'start'),
    path('M448 96 V72 H984 V96', { dash: true }), lab(716, 62, 'ตรวจบัตรผ่าน'),
    path('M544 122 H608'), path('M448 176 V336'), lab(456, 262, 'เข้าคิว', 'start'),
    path('M544 376 H568 Q576 376 576 368 V158 Q576 150 584 150 H608'),
    path('M704 176 V216'), path('M800 256 H888', { accent: true }), lab(856, 244, 'ส่งแปล'),
    path('M704 296 V336'), path('M800 376 H888'), lab(856, 364, 'บันทึก'),
  ]
  return svg('system', 1120, 480, 'ภาพรวมระบบ NMT', 'หน้าเว็บบน Cloudflare Pages เข้าสู่ระบบผ่าน Supabase Auth แล้วส่งงานให้ Express บน Render ซึ่งตรวจบัตรผ่าน รวมบริบท เรียก Gemini ด้วยคีย์ของผู้ใช้ ตรวจผล แล้วบันทึกลง Postgres', zone(40, 32, 232, 416, 'หน้าเว็บ · Cloudflare Pages') + zone(328, 32, 496, 416, 'เซิร์ฟเวอร์ · Render') + a.join('') +
    box(64, 96, 184, 80, 'หน้าเว็บ React', ['อ่าน แปล จัดการเรื่อง']) + box(64, 336, 184, 80, 'ตัวอ่านไฟล์', ['docx epub pdf zip']) +
    box(352, 96, 192, 80, 'API · Express', ['บัญชี เจ้าของ ตัวจำกัด']) + box(352, 336, 192, 80, 'คิวแปล', ['แยกตามบัญชี ทำต่อเอง']) +
    box(608, 96, 192, 80, 'รวมบริบท', ['ศัพท์ ตัวละคร สรุปตอน']) + box(608, 216, 192, 80, 'ตัวเรียกโมเดล', ['สลับสำรอง คุมโควตา'], { focal: true }) + box(608, 336, 192, 80, 'ตรวจหลังแปล', ['ย่อหน้า ศัพท์ คำหลุด']) +
    box(888, 96, 192, 80, 'Supabase Auth', ['อีเมล + บัตรเชิญ'], { store: true }) +
    box(888, 216, 192, 80, 'Google Gemini', ['คีย์ของแต่ละคน'], { store: true }) + box(888, 336, 192, 80, 'Postgres', ['Supabase · แยกเจ้าของ'], { store: true }))
}
function steps(id, title, desc, list) {
  const n = list.length, w = 1120 / n, mid = 92
  let s = `<line x1="${w / 2}" y1="${mid}" x2="${1120 - w / 2}" y2="${mid}" stroke="var(--d-line)" stroke-width="2"/>`
  list.forEach((x, i) => {
    const cx = w * i + w / 2
    s += `<circle cx="${cx}" cy="${mid}" r="34" fill="var(--d-${x.focal ? 'accent' : 'fill'})" stroke="var(--d-${x.focal ? 'accent' : 'line'})" stroke-width="1.6"/>` + T(cx, mid + 8, String(i + 1), { size: 24, w: 700, fill: x.focal ? 'onAccent' : 'ink' }) + T(cx, 164, x.t, { size: 18, w: 700, fill: x.focal ? 'accentInk' : 'ink' }) + x.d.map((l, k) => T(cx, 194 + k * 23, l, { size: 15, fill: 'muted' })).join('')
  })
  return svg(id, 1120, 216, title, desc, s, 36)
}
function resilience() {
  const a = [
    path('M192 136 H236'), path('M404 136 H468'), lab(434, 122, 'มี'), path('M644 136 H696'), path('M864 136 H928'), lab(895, 122, 'ครบ'),
    path('M320 192 V296'), lab(330, 252, 'หมดทุกตัว', 'start'), path('M556 176 V296'), lab(566, 252, '5xx / เงียบ', 'start'), path('M780 192 V296'), lab(790, 252, 'ขาดกลางทาง', 'start'),
    path('M468 336 H444 Q436 336 436 328 V164 Q436 156 444 156 H468', { accent: true }),
    path('M692 336 H676 Q668 336 668 328 V164 Q668 156 660 156 H644'),
    path('M232 336 H124 Q116 336 116 328 V176', { dash: true }),
  ]
  return svg('resilience', 1120, 360, 'เมื่อโมเดลล่มหรือโควตาหมด', 'คำขอไล่โมเดลที่ยังใช้ได้ สลับเมื่อโมเดลล่ม แปลต่อเมื่อคำตอบขาด และรอโควตารีเซ็ตเมื่อหมดทุกตัว', a.join('') +
    box(40, 96, 152, 80, 'ตอนในคิว', ['รวดละไม่เกิน 3 ตอน']) + diamond(320, 136, 84, 56, 'มีโมเดล', 'ใช้ได้ไหม') + box(468, 96, 176, 80, 'เรียกโมเดล', ['จับเวลาคำตอบแรก']) + diamond(780, 136, 84, 56, 'ตอบครบ', 'ทุกย่อหน้าไหม') + box(928, 96, 152, 80, 'ตรวจ + บันทึก', ['นับทุกคำขอ']) +
    box(232, 296, 176, 80, 'รอโควตารีเซ็ต', ['แล้วทำต่อเอง']) + box(468, 296, 176, 80, 'สลับโมเดลถัดไป', ['พักตัวที่ล่ม 10 นาที'], { focal: true }) + box(692, 296, 176, 80, 'แปลต่อ', ['จากย่อหน้าที่ค้าง']), 48)
}
function evidence() {
  const X = (i) => 28 + i * 184, w = 144
  let s = ''
  for (let i = 0; i < 5; i++) s += path(`M${X(i) + w} 100 H${X(i + 1)}`, { accent: i === 3 })
  s += path(`M${X(3) + w / 2} 144 V216`, { dash: true }) + lab(X(3) + w / 2 + 10, 186, 'หลักฐานไม่พอ', 'start')
  const B = [['ตอนที่แปลแล้ว', ['ไม่อ่านล่วงหน้า']], ['เลือกบรรทัด', ['ที่มีตัวละครนั้น']], ['AI เสนอ', ['พร้อมอ้างบรรทัด']], ['โค้ดตรวจ', ['บรรทัดมีจริงไหม', 'ใครเป็นคนพูด']], ['คนกดรับ', ['หรือทิ้งทีละข้อ']], ['ข้อมูลเรื่อง', ['เติมเฉพาะช่องว่าง']]]
  B.forEach(([t, d], i) => { s += box(X(i), 56, w, 88, t, d, { focal: i === 3, store: i === 5 }) })
  s += box(X(3), 216, w, 64, 'ตัดทิ้ง', ['ไม่แสดงให้คน'])
  return svg('evidence', 1120, 272, 'ข้อเสนอจาก AI ต้องผ่านการตรวจหลักฐาน', 'AI ต้องอ้างบรรทัด โค้ดตรวจหลักฐาน แล้วคนกดรับก่อนข้อมูลเข้าระบบ', s, 32)
}
export const diagrams = {
  system: system(),
  translate: steps('translate', 'แปลหนึ่งตอนเกิดอะไรขึ้น', 'หกขั้นจากแบ่งย่อหน้าถึงคนตัดสินใจ', [
    { t: 'แบ่งย่อหน้า', d: ['จับคู่ต้นฉบับ', 'กับคำแปลได้'] }, { t: 'รวมบริบท', d: ['ศัพท์ที่เจอในตอน', 'ตัวละคร สรุปตอนก่อน'] }, { t: 'ส่งให้ AI', d: ['คำแปลขึ้นจอ', 'ทันทีที่ตอบ'] }, { t: 'แยกคำตอบ', d: ['คำแปล ศัพท์ใหม่', 'สรุปตอน'] }, { t: 'ตรวจ', d: ['ย่อหน้าหาย คำหลุด', 'สรรพนาม พิมพ์ผิด'], focal: true }, { t: 'คนตัดสิน', d: ['แก้ รับ หรือย้อน', 'ฉบับ AI เก็บแยกเสมอ'] },
  ]),
  resilience: resilience(),
  evidence: evidence(),
  import: steps('import', 'นำเข้าไฟล์', 'ห้าขั้นจากไฟล์ของผู้ใช้ถึงตอนในเรื่อง', [
    { t: 'เลือกไฟล์', d: ['docx odt epub pdf', 'zip html txt'] }, { t: 'อ่านในเบราว์เซอร์', d: ['ไม่ส่งไฟล์ออกไปไหน', 'มีเพดานกัน zip bomb'] }, { t: 'จัดย่อหน้า', d: ['ตัดหัวกระดาษ เลขหน้า', 'เตือนอักษรเพี้ยน'] }, { t: 'แบ่งตอน', d: ['ตามหัวตอน', 'ข้ามตอนที่ซ้ำ'] }, { t: 'ดูก่อนบันทึก', d: ['เอาหน้าที่ไม่ใช่', 'ตอนออกได้'], focal: true },
  ]),
}
export const LIGHT = '--d-bg:#ffffff;--d-zone:#f4f8fd;--d-fill:#ffffff;--d-fill2:#eaf1f9;--d-tint:#e0edfb;--d-ink:#132238;--d-muted:#4b5d73;--d-line:#9fb2c8;--d-wire:#5b7089;--d-accent:#1560b0;--d-accentInk:#0f4f96;--d-onAccent:#ffffff'
export const DARK = '--d-bg:#0d1117;--d-zone:#121a24;--d-fill:#161f2b;--d-fill2:#1c2836;--d-tint:#12304f;--d-ink:#e8eef6;--d-muted:#a9b8ca;--d-line:#44566b;--d-wire:#8096ae;--d-accent:#6bb3f5;--d-accentInk:#a9d3fb;--d-onAccent:#0b1a2b'
