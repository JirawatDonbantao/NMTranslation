// ทดสอบเว็บจริงในเบราว์เซอร์ (build จริง + server จริง + AI ปลอม) · ไม่ลงแพ็กเกจเพิ่ม
// รัน: cd client && npm run build แล้ว node e2e/run.mjs · เฉพาะบางข้อ: node e2e/run.mjs หยุด
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openBrowser, wait } from './browser.mjs'

const ROOT = path.join(import.meta.dirname, '..')
const API_PORT = 5190
const WEB_PORT = 5191
const ORIGIN = `http://localhost:${WEB_PORT}`
const API = `http://127.0.0.1:${API_PORT}/api`
const started = []
const start = (args, cwd, env = {}) => {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: 'ignore' })
  started.push(child)
  return child
}
const api = async (method, url, body) => {
  const res = await fetch(API + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const text = await res.text()
  return text ? JSON.parse(text) : null
}
const ready = async (url) => {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return
    await wait(200)
  }
  throw new Error(`เปิดไม่ได้: ${url}`)
}
let n = 0
// เรื่องใหม่ count ตอน · done = แปลแล้ว
async function story(count = 1, { done = false } = {}) {
  n += 1
  const series = await api('POST', '/series', { name: `เรื่อง ${n}` })
  const items = Array.from({ length: count }, (_, i) => ({ text: `Chapter ${i + 1}: Title ${n}\n\nOne ${n}.\n\nTwo.\n\nThree.\n\nFour.` }))
  const { added } = await api('POST', `/series/${series.id}/chapters`, { items })
  if (done) {
    await api('GET', '/__mode/ok')
    for (const c of added) await fetch(`${API}/chapters/${c.id}/translate/stream`, { method: 'POST' }).then((r) => r.text())
  }
  return { series, chapters: added }
}
const row = (number) => `[...document.querySelectorAll('li')].find((x) => x.innerText.includes('Chapter ${number}:') || x.innerText.includes('บทที่ ${number}:'))?.innerText ?? ''`

const tests = []
const test = (name, fn) => tests.push({ name, fn })

test('ทุกหน้าเปิดได้ สองโหมด สองขนาดจอ: ไม่มี error ไม่ล้นจอ', async (b) => {
  const { series, chapters } = await story(3, { done: true })
  await api('POST', `/series/${series.id}/glossary`, { source: 'Arin', target: 'อาริน', kind: 'character' })
  const s = series.id
  const hashes = ['#/', '#/new', `#/s/${s}`, `#/s/${s}?tab=settings`, `#/s/${s}/add`, `#/s/${s}/glossary`, `#/s/${s}/glossary?view=style`, `#/s/${s}/characters`, `#/s/${s}/characters?view=groups`, `#/s/${s}/characters?q=Arin`, `#/s/${s}/desk`, `#/s/${s}/desk?ch=${chapters[1].id}`, `#/s/${s}/ch/2`, `#/read/${chapters[0].id}`, '#/translate', '#/terms', '#/account', '#/settings', '#/admin', '#/admin?tab=messages', '#/admin?tab=series', '#/nowhere']
  for (const [width, height] of [[1400, 900], [375, 812]]) {
    await b.size(width, height)
    for (const mode of ['translator', 'reader']) {
      await b.mode(mode)
      for (const hash of hashes) {
        const [p, f] = [b.problems.length, b.failed.length]
        await b.go(hash)
        await wait(500)
        const where = `${hash} ${mode} ${width}`
        assert.deepEqual(b.problems.slice(p), [], where)
        assert.deepEqual(b.failed.slice(f), [], where)
        const [text, scroll] = await b.run(`[document.body.innerText, document.documentElement.scrollWidth]`)
        assert.ok(scroll <= width, `ล้นจอ ${where}: ${scroll}`)
        assert.doesNotMatch(text, /หน้านี้มีปัญหา|เชื่อมต่อ server ไม่ได้/, where)
        assert.ok(text.trim().length > 20, where)
      }
    }
  }
})

test('แปลด่วน: มีรายชื่อเรื่อง แปลได้ เก็บเป็นตอน', async (b) => {
  const { series } = await story()
  await api('GET', '/__mode/ok')
  await b.load('#/translate')
  await b.until(`[...document.querySelectorAll('select option')].some((o) => o.text.startsWith(${JSON.stringify(series.name)}))`)
  await b.run(`(() => { const s = document.querySelector('select'); s.value = '${series.id}'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await b.fill('textarea', 'Chapter 9: Nine\n\nHello there.')
  await b.click('แปล', 'main')
  await b.see('คัดลอกคำแปล')
  assert.deepEqual((await api('GET', `/series/${series.id}/chapters`)).map((c) => c.number), [1, 9])
})

test('กดหยุด: ไม่ค้าง “กำลังแปล” ขึ้น “แปลค้าง” แล้วแปลต่อได้', async (b) => {
  const { series, chapters } = await story()
  await api('GET', '/__mode/slowstop')
  await b.load(`#/s/${series.id}`)
  await b.click('คำสั่งของ Chapter 1')
  await b.click('แปลด้วย AI')
  await b.see('กำลังแปลด้วย')
  await wait(500)
  await b.click('หยุด')
  await b.see('กำลังหยุด')
  await b.until(`(${row(1)}).includes('แปลค้าง 3 ย่อหน้า')`)
  assert.equal((await api('GET', `/chapters/${chapters[0].id}`)).status, 'draft')
  await api('GET', '/__mode/ok')
  await b.click('แปลต่อ')
  await b.until(`(${row(1)}).includes('แปลแล้ว')`)
})

test('รีเฟรชกลางทาง และสั่งแปลจากอีกเครื่อง: สถานะไม่ค้าง', async (b) => {
  const { series, chapters } = await story(2)
  await api('GET', '/__mode/slowstop')
  await b.load(`#/s/${series.id}`)
  await b.click('คำสั่งของ Chapter 1')
  await b.click('แปลด้วย AI')
  await b.see('กำลังแปลด้วย')
  await wait(500)
  await b.cdp('Page.reload')
  await b.until(`(${row(1)}).includes('แปลค้าง 3 ย่อหน้า')`, 12000)
  await api('GET', '/__mode/slow')
  fetch(`${API}/chapters/${chapters[1].id}/translate/stream`, { method: 'POST' }).then((r) => r.text())
  await wait(300)
  await b.cdp('Page.reload')
  await b.until(`(${row(2)}).includes('กำลังแปล')`)
  await b.until(`(${row(2)}).includes('แปลแล้ว')`, 12000)
})

test('โต๊ะนักแปล: หยุดแล้วแปลที่เหลือ = แปลต่อ ไม่เริ่มใหม่', async (b) => {
  const { series, chapters } = await story()
  await api('POST', `/chapters/${chapters[0].id}/manual`)
  await api('GET', '/__mode/slowstop')
  await b.load(`#/s/${series.id}/desk?ch=${chapters[0].id}`)
  await b.click('แปลที่เหลือด้วย AI')
  await b.click('แปลที่เหลือ', 'dialog[open]')
  await b.see('AI กำลังแปลที่เหลือ')
  await wait(600)
  await b.click('หยุด')
  await b.until(`!document.body.innerText.includes('AI กำลังแปลที่เหลือ')`, 10000)
  await api('GET', '/__mode/ok')
  const urls = []
  b.on((m) => m.method === 'Network.requestWillBeSent' && urls.push(m.params.request.url))
  await b.click('แปลที่เหลือด้วย AI')
  await b.click('แปลที่เหลือ', 'dialog[open]')
  await wait(1000)
  assert.ok(urls.some((u) => u.includes('/translate/stream?resume=1')), urls.filter((u) => u.includes('stream')).join())
})

test('แปลเอง: Esc = ไม่บันทึก · คลิกที่อื่น = บันทึก', async (b) => {
  const { series, chapters } = await story()
  const id = chapters[0].id
  await api('POST', `/chapters/${id}/manual`)
  await b.load(`#/s/${series.id}/desk?ch=${id}`)
  const open = async (i) => {
    await b.until(`!!document.querySelector('#desk-p-${i} [role=button][title]')`)
    await b.run(`document.querySelector('#desk-p-${i} [role=button][title]').click()`)
    await b.until(`!!document.querySelector('#desk-p-${i} textarea')`)
  }
  const done = async () => (await api('GET', `/chapters/${id}`)).manualProgress.done
  await open(1)
  await b.fill('#desk-p-1 textarea', 'ห้ามบันทึก')
  await b.run(`document.querySelector('#desk-p-1 textarea').focus()`)
  await b.key('Escape')
  await b.until(`!document.querySelector('#desk-p-1 textarea')`)
  await wait(700)
  assert.equal(await done(), 0)
  await open(2)
  await b.fill('#desk-p-2 textarea', 'บันทึกเลย')
  await b.run(`document.querySelector('#desk-p-2 textarea').focus()`)
  await b.run(`document.querySelector('#desk-p-2 textarea').blur()`)
  // รอ server บันทึกจริง (คำว่า "บันทึกแล้ว" มีอยู่ในคำแนะนำบนหน้าตั้งแต่แรก ใช้รอไม่ได้)
  for (let i = 0; i < 50 && (await done()) !== 1; i++) await wait(100)
  assert.equal(await done(), 1)
})

test('คำเตือน: กดแล้วไปย่อหน้าและระบายคำ · แก้แล้วหาย', async (b) => {
  const { series, chapters } = await story(1, { done: true })
  const id = chapters[0].id
  await api('PUT', `/chapters/${id}/paragraphs/3`, { text: 'ใส่ทั้้งนมจริง' })
  await b.load(`#/s/${series.id}/desk?ch=${id}`)
  await b.click('ย่อหน้า 3: วรรณยุกต์ซ้ำ', '#desk-info')
  await b.until(`document.querySelector('#desk-p-3 mark[data-active]')?.innerText.includes('ทั้้ง')`)
  await api('PUT', `/chapters/${id}/paragraphs/3`, { text: 'ใส่ทั้งนมจริง' })
  await b.cdp('Page.reload')
  await b.see('ไม่มีจุดค้าง')
})

test('คำเดียวสองความหมาย (Saint = นักบุญ / เซนต์): แบบเดียวทั้งบท = รายการเบา เปลี่ยนทั้งบทและย้อนได้ · สองแบบ = เตือน กดสลับเฉพาะจุด', async (b) => {
  n += 1
  const series = await api('POST', '/series', { name: `เรื่อง ${n}` })
  const { added } = await api('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 1: A\n\nThe Saint came.\n\nSaint smiled.' }] })
  const id = added[0].id
  await api('GET', '/__mode/ok')
  await fetch(`${API}/chapters/${id}/translate/stream`, { method: 'POST' }).then((r) => r.text())
  await api('POST', `/series/${series.id}/glossary`, { source: 'Saint', target: 'นักบุญ', kind: 'term' })
  const stone = await api('POST', `/series/${series.id}/glossary`, { source: 'Stone Saint', target: 'นักบุญหิน', kind: 'character' })
  await api('PUT', `/glossary/${stone.id}`, { profile: { aliases: [{ name: 'Saint', type: 'nick', target: 'เซนต์', form: 'transliterate' }] } })
  await api('PUT', `/chapters/${id}/paragraphs/1`, { text: 'นักบุญมาถึง' })
  await api('PUT', `/chapters/${id}/paragraphs/2`, { text: 'นักบุญยิ้ม' })
  await b.load(`#/s/${series.id}/desk?ch=${id}`)
  await b.see('นักบุญยิ้ม')
  const thai = async () => (await api('GET', `/chapters/${id}`)).paragraphs.pairs.slice(1).map((p) => p.translation)
  // มีแต่ นักบุญ = ไม่นับเป็นจุดค้าง ไม่มีป้ายในย่อหน้า แต่มีรายการให้กดเปลี่ยน
  await b.see('ไม่มีจุดค้าง')
  assert.equal(await b.run(`document.querySelector('#desk-p-1').innerText.includes('Saint ในบทนี้')`), false)
  await b.click('ย่อหน้า 1: Saint ในบทนี้: นักบุญ 2 จุด · เซนต์ 0 จุด', '#desk-info')
  await b.until(`document.querySelector('#desk-p-1 mark[data-active]')?.innerText === 'นักบุญ'`)
  await b.click('เปลี่ยน “นักบุญ” ทั้งบท (2 จุด) เป็น “เซนต์”', '#desk-info')
  await b.see('นักบุญ 0 จุด · เซนต์ 2 จุด')
  assert.deepEqual(await thai(), ['เซนต์มาถึง', 'เซนต์ยิ้ม'])
  await b.run(`document.querySelector('button[title^="ย้อนการบันทึกล่าสุด"]').click()`)
  await b.see('นักบุญ 2 จุด · เซนต์ 0 จุด')
  assert.deepEqual(await thai(), ['นักบุญมาถึง', 'นักบุญยิ้ม'], 'ย้อนครั้งเดียวกลับทั้งบท')
  await api('PUT', `/chapters/${id}/paragraphs/2`, { text: 'เซนต์ยิ้ม' })
  await b.cdp('Page.reload')
  await b.click('ย่อหน้า 1: Saint ในบทนี้: นักบุญ 1 จุด · เซนต์ 1 จุด', '#desk-info')
  await b.click('จุดนี้เปลี่ยนเป็น “เซนต์”', '#desk-info')
  await b.see('ไม่มีจุดค้าง')
  const chapter = await api('GET', `/chapters/${id}`)
  assert.deepEqual(chapter.paragraphs.pairs.slice(1).map((p) => p.translation), ['เซนต์มาถึง', 'เซนต์ยิ้ม'])
})

test('ดาวน์โหลด: ปิดหน้าต่างระหว่างเตรียม = ยกเลิกคำขอ ไม่มีไฟล์ลงมา', async (b) => {
  const { series } = await story(2, { done: true })
  const events = []
  b.on((m) => {
    if (m.method === 'Fetch.requestPaused') events.push('paused')
    if (m.method === 'Network.loadingFailed' && m.params.canceled) events.push('canceled')
    if (m.method === 'Page.downloadWillBegin') events.push('download')
  })
  await b.load(`#/s/${series.id}`)
  await b.cdp('Fetch.enable', { patterns: [{ urlPattern: '*book.pdf*' }] })
  try {
    await b.click('ดาวน์โหลด')
    await b.see('เอาตอนไหน')
    await b.click('PDF', 'dialog[open]')
    for (let i = 0; i < 40 && !events.includes('paused'); i++) await wait(100)
    assert.ok(events.includes('paused'), 'ไม่ได้เรียก book.pdf')
    await b.click('ปิด', 'dialog[open]')
    await wait(1200)
    assert.deepEqual(events, ['paused', 'canceled'])
  } finally {
    await b.cdp('Fetch.disable')
  }
})

test('เพิ่มตอน: ระหว่างอ่านไฟล์ใหม่ เอาไฟล์เดิมออกไม่ได้ (ไม่กลับมาเอง) อ่านเสร็จแล้วเอาออกได้', async (b) => {
  const { series } = await story()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmt-files-'))
  const file = (name) => {
    fs.writeFileSync(path.join(dir, name), `Chapter ${name.match(/\d+/)[0]}: X\n\nText of ${name}.`)
    return path.join(dir, name)
  }
  const choose = async (name) => {
    const { root } = await b.cdp('DOM.getDocument')
    const { nodeId } = await b.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
    await b.cdp('DOM.setFileInputFiles', { nodeId, files: [file(name)] })
  }
  try {
    await b.load(`#/s/${series.id}/add`)
    await b.until(`!!document.querySelector('input[type=file]')`)
    await choose('chapter 21.txt')
    await b.see('chapter 21.txt')
    await b.run(`(() => { const read = Blob.prototype.arrayBuffer; File.prototype.arrayBuffer = function () { return new Promise((r) => setTimeout(r, 1200)).then(() => read.call(this)) } })()`)
    await choose('chapter 22.txt')
    await b.see('กำลังอ่านไฟล์')
    assert.equal(await b.run(`document.querySelector('[aria-label="เอา chapter 21.txt ออก"]').disabled`), true)
    await b.see('chapter 22.txt')
    await b.click('เอา chapter 21.txt ออก')
    await b.until(`!document.querySelector('[aria-label="เอา chapter 21.txt ออก"]')`)
    assert.ok(await b.has('chapter 22.txt'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('เพิ่มตัวละครชื่อซ้ำกับศัพท์เดิม: ไม่ทับคำแปลเดิมเงียบๆ', async (b) => {
  const { series } = await story()
  await api('POST', `/series/${series.id}/glossary`, { source: 'Echo', target: 'เสียงสะท้อน', kind: 'term', note: 'ห้ามหาย' })
  await b.load(`#/s/${series.id}/characters`)
  await b.click('เพิ่มตัวละคร')
  await b.fill('input[aria-label="ชื่อในต้นฉบับ"]', 'Echo')
  await b.fill('input[aria-label="ชื่อไทย"]', 'เอคโค')
  await b.run(`document.querySelector('input[aria-label="ชื่อไทย"]').form.requestSubmit()`)
  await b.see('อยู่แล้ว')
  const [entry] = await api('GET', `/series/${series.id}/glossary`)
  assert.deepEqual([entry.target, entry.kind, entry.note], ['เสียงสะท้อน', 'term', 'ห้ามหาย'])
})

test('โต๊ะนักแปล: ศัพท์รูปพหูพจน์อยู่ในรายการ · โหลดตอน/บันทึกสรุปไม่ได้ต้องเห็น error', async (b) => {
  const { series, chapters } = await story(2, { done: true })
  await api('POST', `/series/${series.id}/chapters`, { items: [{ text: 'Chapter 7: M\n\nHer Memories faded.' }] })
  const id = (await api('GET', `/series/${series.id}/chapters`)).at(-1).id
  await fetch(`${API}/chapters/${id}/translate/stream`, { method: 'POST' }).then((r) => r.text())
  await api('POST', `/series/${series.id}/glossary`, { source: 'Memory', target: 'ความทรงจำ', kind: 'term' })
  await b.load(`#/s/${series.id}/desk?ch=${id}`)
  await b.see('ศัพท์ในตอนนี้ (1)')
  assert.equal(await b.run(`document.querySelector('[data-pick=source] mark')?.innerText`), 'Memories')
  await b.click('แก้สรุปตอน')
  await b.fill('#desk-info textarea', 'สรุปใหม่')
  await b.cdp('Network.setBlockedURLs', { urls: [`*/chapters/${id}`, `*/chapters/${chapters[0].id}`] })
  try {
    await b.click('บันทึก', '#desk-info')
    await b.see('เชื่อมต่อ server ไม่ได้')
    await b.load(`#/s/${series.id}/desk?ch=${chapters[0].id}`)
    await b.see('เชื่อมต่อ server ไม่ได้')
  } finally {
    await b.cdp('Network.setBlockedURLs', { urls: [] })
  }
})

test('ข้อมูลตัวละคร: แก้ช่องหนึ่ง ข้อเสนอจาก AI ไม่หาย', async (b) => {
  const { series } = await story()
  const entry = await api('POST', `/series/${series.id}/glossary`, { source: 'Arin', target: 'อาริน', kind: 'character' })
  await api('PUT', `/glossary/${entry.id}`, { profile: { suggested: { self: 'ข้า' } } })
  await b.load(`#/s/${series.id}/characters?q=Arin`)
  await b.click('แก้ข้อมูล')
  await b.fill('input[placeholder="เช่น นาย/แก"]', 'เจ้า')
  await b.click('บันทึกข้อมูล')
  await b.see('บันทึกแล้ว')
  const [saved] = await api('GET', `/series/${series.id}/glossary`)
  assert.deepEqual([saved.profile.others, saved.profile.suggested], ['เจ้า', { self: 'ข้า' }])
})

test('ถังขยะ: ลบตอน = ย้ายไปถัง กู้คืนได้ · ลบถาวรต้องยืนยัน', async (b) => {
  const { series, chapters } = await story(2, { done: true })
  await b.load(`#/s/${series.id}`)
  await b.click('คำสั่งของ บทที่ 1')
  await b.click('ลบตอน')
  await b.see('กู้คืนได้ภายใน 30 วัน')
  await b.click('ย้ายไปถังขยะ', 'dialog[open]')
  await b.see('ถังขยะ (1 ตอน)')
  assert.equal(await b.run(`(${row(1)}).length`), 0, 'ตอนหายจากรายการ')
  await b.run(`document.querySelector('details summary') && [...document.querySelectorAll('details')].find((d) => d.innerText.includes('ถังขยะ')).setAttribute('open', '')`)
  await b.click('กู้คืน')
  await b.until(`(${row(1)}).length > 0`)
  await b.until(`!document.body.innerText.includes('ถังขยะ (')`)
  assert.deepEqual((await api('GET', `/series/${series.id}/chapters`)).map((c) => c.id), chapters.map((c) => c.id))
  await api('DELETE', `/chapters/${chapters[1].id}`)
  await b.cdp('Page.reload') // ลบจากอีกเครื่อง → รีเฟรชแล้วเห็นในถัง
  await b.see('ถังขยะ (1 ตอน)')
  await b.run(`[...document.querySelectorAll('details')].find((d) => d.innerText.includes('ถังขยะ')).setAttribute('open', '')`)
  await b.click('ลบ บทที่ 2')
  await b.see('กู้คืนไม่ได้')
  await b.click('ลบถาวร', 'dialog[open]')
  await b.until(`!document.body.innerText.includes('ถังขยะ (')`)
  assert.deepEqual((await api('GET', `/series/${series.id}/trash`)).chapters, [])
})

test('ย่อหน้าหาย: ห้องอ่านแสดงต้นฉบับตรงที่หาย · โต๊ะนักแปลชี้จุดแล้วเติมเฉพาะย่อหน้านั้นได้ คำเตือนหาย', async (b) => {
  const { series, chapters } = await story(1, { done: true })
  const id = chapters[0].id
  // จำลอง AI ตกหล่นย่อหน้า "Two." (บรรทัดที่ 2)
  // บทนี้สั้นมากและคำแปลปลอมยาวเท่ากันทุกบรรทัด จึงไม่มีเบาะแสว่าหายตรงไหน
  // รอบแรก (7fbf429) ตัวจับคู่ชี้ผิดแบบมั่นใจว่าชื่อบทหาย → ตอนนี้ต้องบอก "ไม่แน่ใจ" แล้วให้ผู้ใช้เลือกย่อหน้าเอง
  await api('DELETE', `/chapters/${id}/paragraphs/2`)
  await b.mode('translator')
  await b.load(`#/s/${series.id}/ch/1`)
  await b.see('ไม่แน่ใจว่าย่อหน้าไหน')
  await b.see('Two.')
  await b.load(`#/s/${series.id}/desk?ch=${id}`)
  await b.see('AI ตกหล่น 1 ย่อหน้า ในช่วงต้นฉบับ')
  assert.equal(await b.run(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('เลือกย่อหน้าทางซ้ายก่อน'))?.disabled ?? null`), true, 'ยังไม่เลือก = เติมไม่ได้ (ระบบไม่เดาใส่ให้)')
  await b.run(`[...document.querySelectorAll('label')].find((l) => l.innerText.includes('Two.')).querySelector('input').click()`)
  await b.click('เติมคำแปลย่อหน้านี้')
  await b.until(`!!document.querySelector('li textarea')`)
  await b.fill('li textarea', 'สอง')
  await b.key('Enter')
  await b.until(`!document.body.innerText.includes('AI น่าจะตกหล่น')`)
  const after = await api('GET', `/chapters/${id}`)
  assert.equal(after.paragraphs.aligned, true)
  assert.equal(after.error, null)
  assert.equal(after.paragraphs.pairs[2].translation, 'สอง')
  await b.mode('reader')
})

test('ห้องอ่าน: บรรทัดหน้าต่างระบบแสดงเป็นข้อความธรรมดาแบบโต๊ะนักแปล ไม่มีกล่อง/กรอบ/พื้นสี', async (b) => {
  const { series, chapters } = await story(1, { done: true })
  const id = chapters[0].id
  for (const [i, text] of [[1, '[เงา: นักบุญหิน]'], [2, '[ระดับเงา: ตื่นรู้]'], [3, '[คลาสเงา: อสูร]']]) {
    await api('PUT', `/chapters/${id}/paragraphs/${i}`, { text })
  }
  await b.load(`#/s/${series.id}/ch/1`)
  await b.see('[คลาสเงา: อสูร]')
  const looks = await b.run(`[1, 2, 3].map((i) => { const el = document.getElementById('read-p-' + i); const p = el.querySelector('p'); const styles = [el, p].map((x) => getComputedStyle(x)); return { border: styles.some((s) => ['Top', 'Bottom', 'Left', 'Right'].some((k) => s['border' + k + 'Style'] !== 'none' && parseFloat(s['border' + k + 'Width']) > 0)), background: styles.some((s) => s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent'), align: getComputedStyle(p).textAlign } })`)
  for (const [i, x] of looks.entries()) {
    assert.equal(x.border, false, `บรรทัดระบบ ${i + 1} ไม่มีกรอบ`)
    assert.equal(x.background, false, `บรรทัดระบบ ${i + 1} ไม่มีพื้นสี`)
    assert.notEqual(x.align, 'center', `บรรทัดระบบ ${i + 1} ชิดซ้ายเหมือนย่อหน้าปกติ`)
  }
})

// เลือกคำในย่อหน้าคำแปลแบบลากเมาส์
const select = (index, word, side = 'target') => `(() => { const box = document.querySelector('[data-pick=${side}][data-para="${index}"]'); const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode())) { const at = n.data.indexOf(${JSON.stringify(word)}); if (at < 0) continue; const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + ${word.length}); getSelection().removeAllRanges(); getSelection().addRange(r); return true } return false })()`

test('สำนวน: ดูก่อนบันทึก เพิ่ม ปิด คืนค่า · ชนศัพท์ต้องบันทึกไม่ได้', async (b) => {
  const { series, chapters } = await story(2, { done: true })
  await api('POST', `/series/${series.id}/glossary`, { source: 'Dream', target: 'ราวกับฝัน' })
  for (const c of chapters) await api('PUT', `/chapters/${c.id}/paragraphs/2`, { text: 'ราวกับว่าหลับ ราวกับว่าตื่น' })
  const rules = async () => (await api('GET', `/series/${series.id}`)).styleRules
  await b.load(`#/s/${series.id}/glossary`)
  await b.click('สำนวน')
  await b.see('ยกเว้น: ความสามารถ')
  await b.click('เพิ่มสำนวน')
  await b.fill('dialog[open] input', 'ราวกับฝัน')
  await b.see('เป็นคำแปลในคลังศัพท์')
  assert.equal(await b.run(`document.querySelector('dialog[open] [type=submit]').disabled`), true)
  await b.fill('dialog[open] input', 'ราวกับว่า')
  await b.see('เจอ 4 จุดใน 2 บท · จะเตือน 0 บท')
  await b.fill('dialog[open] input[type=number]', '')
  await b.see('ต้องเป็นเลข')
  await b.fill('dialog[open] input[type=number]', '1')
  await b.see('จะเตือน 2 บท')
  await b.fill('dialog[open] textarea', 'ราวกับว่าตื่น')
  await b.see('เจอ 2 จุดใน 2 บท · จะเตือน 0 บท')
  assert.deepEqual(await rules(), [])
  await b.fill('dialog[open] textarea', '')
  await b.see('จะเตือน 2 บท')
  await b.click('เพิ่มสำนวนนี้')
  await b.until(`!document.querySelector('dialog[open]')`)
  assert.deepEqual((await rules()).map((r) => [r.word, r.max]), [['ราวกับว่า', 1]])
  await b.click('เพิ่มสำนวน')
  await b.fill('dialog[open] input', 'ทว่า')
  await b.click('แก้สำนวนนี้แทน')
  await b.see('แก้สำนวน')
  await b.fill('dialog[open] input[type=number]', '7')
  await b.click('บันทึก', 'dialog[open]')
  await b.see('เตือนเมื่อเกิน 7 ครั้ง/บท')
  await b.run(`document.querySelector('[aria-label="เตือน ราวกับว่า"]').click()`)
  await b.see('ปิดอยู่')
  assert.deepEqual((await rules()).map((r) => [r.word, r.off]), [['ราวกับว่า', true], ['ทว่า', false]])
  await b.click('ทว่า')
  await b.click('คืนค่าเดิม', 'dialog[open]')
  await b.until(`document.querySelectorAll('dialog[open]').length === 2`)
  await b.run(`[...[...document.querySelectorAll('dialog[open]')].at(-1).querySelectorAll('button')].find((x) => x.innerText.trim() === 'คืนค่าเดิม').click()`)
  await b.until(`!document.querySelector('dialog[open]')`)
  assert.deepEqual((await rules()).map((r) => r.word), ['ราวกับว่า'])
})

test('ลากเลือกคำ: ไทย = ศัพท์กับสำนวนแยกปุ่ม · อังกฤษ = ศัพท์อย่างเดียว · เพิ่มแล้วเตือนทันที · ไม่ต้องเตือน', async (b) => {
  const { series, chapters } = await story(1, { done: true })
  const id = chapters[0].id
  await api('PUT', `/chapters/${id}/paragraphs/2`, { text: 'เขาราวกับว่าหลับ ราวกับว่าตื่น และราวกับว่าตาย' })
  const picker = `document.querySelector('[aria-label="เพิ่มเป็นสำนวน"]')`
  for (const [hash, width] of [[`#/s/${series.id}/desk?ch=${id}`, 1400], [`#/read/${id}`, 375]]) {
    await b.size(width, 800)
    await b.load(hash)
    await b.until(`!!document.querySelector('[data-pick=target][data-para="2"]')`)
    await b.run(`document.querySelector('[data-pick=target][data-para="2"]').scrollIntoView({ block: 'center' })`)
    await wait(300)
    await b.until(select(2, 'ราวกับว่า'))
    await b.until(`!!${picker}`)
    const box = await b.run(`(() => { const r = ${picker}.parentElement.getBoundingClientRect(); return [r.left, r.right] })()`)
    assert.ok(box[0] >= 0 && box[1] <= width, `ล้นจอ ${width}: ${box}`)
    await b.click('เพิ่มเป็นศัพท์')
    await b.see('แตะคำต้นฉบับ')
    assert.equal(await b.has('สำนวนที่ไม่อยากเห็น'), false)
    await b.click('ปิด', 'dialog[open]')
    await b.until(`!document.querySelector('dialog[open]')`)
  }
  await b.size(1400, 900)
  await b.load(`#/s/${series.id}/desk?ch=${id}`)
  await b.until(`!!document.querySelector('[data-pick=source][data-para="2"]')`)
  await b.until(select(2, 'Two', 'source'))
  await b.see('เพิ่มเป็นศัพท์')
  assert.equal(await b.run(`!!${picker}`), false)
  await b.until(select(2, 'ราวกับว่า'))
  await b.click('เพิ่มเป็นสำนวน')
  await b.see('เจอ 3 จุดใน 1 บท · จะเตือน 1 บท')
  await b.click('เพิ่มสำนวนนี้')
  await b.until(`document.querySelectorAll('#desk-p-2 mark').length === 3`)
  assert.deepEqual(await api('GET', `/series/${series.id}/glossary`), [], 'ต้องไม่กลายเป็นศัพท์')
  await b.until(select(2, 'ราวกับว่า'))
  await b.click('เพิ่มเป็นสำนวน')
  await b.see('สำนวนนี้มีแล้ว')
  await b.click('ปิด', 'dialog[open]')
  await b.click('แก้เงื่อนไข', '#desk-info')
  await b.until(`!!document.querySelector('dialog[open] textarea')`)
  await b.fill('dialog[open] textarea', 'เขาราวกับว่า')
  await b.see('เจอ 2 จุด')
  await b.click('บันทึก', 'dialog[open]')
  await b.until(`document.querySelectorAll('#desk-p-2 mark').length === 0`)
  await api('PUT', `/series/${series.id}/style-rules`, { word: 'ราวกับว่า', max: 0, hint: '', except: [], previous: 'ราวกับว่า' })
  await b.load(`#/read/${id}`)
  await b.click('ไม่ต้องเตือนคำนี้')
  await b.click('ไม่ต้องเตือน', 'dialog[open]')
  await b.until(`!document.body.innerText.includes('ไม่ต้องเตือนคำนี้')`)
  assert.equal((await api('GET', `/series/${series.id}`)).styleRules[0].off, true)
  await b.mode('reader')
  await b.until(`!!document.querySelector('#read-p-2')`)
  assert.equal(await b.run(`document.querySelectorAll('mark').length`), 0)
})

test('ระงับเรื่อง (4.7): เจ้าของเห็นเหตุผล ขอทบทวนได้ ผู้ดูแลเห็นข้อความ ปลดแล้วแปลได้', async (b) => {
  const { series, chapters } = await story(2, { done: true })
  await api('POST', `/admin/series/${series.id}/suspend`, { reason: 'ทดสอบระงับ' })
  await b.load(`#/s/${series.id}`)
  await b.see('เรื่องนี้ถูกผู้ดูแลระงับ')
  await b.see('เหตุผล: ทดสอบระงับ')
  // แปลไม่ได้ แต่ยังอ่านได้
  const blocked = await fetch(`${API}/chapters/${chapters[1].id}/translate/stream`, { method: 'POST' })
  assert.equal(blocked.status, 423)
  assert.equal((await api('GET', `/chapters/${chapters[0].id}`)).id, chapters[0].id)
  await b.click('ขอทบทวน')
  await b.until(`!!document.querySelector('dialog[open] textarea')`)
  await b.fill('dialog[open] textarea', 'ขอทบทวนจากเทส')
  await b.click('ส่ง', 'dialog[open]')
  await b.see('ส่งแล้ว')
  await b.click('ปิด', 'dialog[open]')
  // ผู้ดูแล: ข้อความขึ้น พร้อมชื่อเรื่อง · กดจัดการแล้วหายจากรายการ
  await b.go('#/admin?tab=messages')
  await b.see('ขอทบทวนจากเทส')
  assert.ok(await b.has(`เรื่อง: ${series.name}`))
  await b.click('ทำเสร็จแล้ว')
  await b.see('ไม่มีข้อความค้าง')
  // แท็บเรื่อง: ปลดระงับ (ยืนยันในกล่อง)
  await b.go('#/admin?tab=series')
  await b.see('ระงับอยู่')
  await b.click('ปลดระงับ')
  await b.until(`!!document.querySelector('dialog[open]')`)
  await b.click('ปลดระงับ', 'dialog[open]')
  await b.until(`!document.body.innerText.includes('ระงับอยู่')`)
  await b.go(`#/s/${series.id}`)
  await b.until(`!document.body.innerText.includes('เรื่องนี้ถูกผู้ดูแลระงับ')`)
  await api('GET', '/__mode/ok')
  const again = await fetch(`${API}/chapters/${chapters[1].id}/translate/stream`, { method: 'POST' })
  assert.equal(again.status, 200)
  await again.text()
  // ระงับใหม่จากหน้าเว็บ ต้องใส่เหตุผลก่อน
  await b.go('#/admin?tab=series')
  const mine = `[...document.querySelectorAll('li')].find((li) => li.querySelector('p')?.textContent.trim() === ${JSON.stringify(series.name)})`
  await b.until(`!!${mine}`)
  await b.run(`[...${mine}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'ระงับ').click()`)
  await b.until(`!!document.querySelector('input[placeholder^="เช่น มีผู้แจ้ง"]')`)
  assert.equal(await b.run(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'ระงับเรื่องนี้').disabled`), true)
  await b.fill('input[placeholder^="เช่น มีผู้แจ้ง"]', 'เหตุผลจากหน้าเว็บ')
  await b.click('ระงับเรื่องนี้')
  await b.click('ระงับเรื่อง', 'dialog[open]')
  await b.see('เหตุผล: เหตุผลจากหน้าเว็บ')
  assert.ok((await api('GET', `/series/${series.id}`)).suspendedAt)
})

// ตรวจก่อน 4.8 ขั้น 2: เรื่องถูกระงับแล้วกดแก้ตามหน้าต่างๆ ต้องเห็นเหตุผลในจอ (ไม่ใช่เงียบ/ข้อความอยู่นอกจอ)
const visibleText = (pattern) => `[...document.querySelectorAll('body *')].some((e) => !e.children.length && ${pattern}.test(e.textContent) && (() => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0 })())`
test('ระงับเรื่อง: กดแก้ทุกหน้าแล้วเห็นเหตุผลในจอ', async (b) => {
  const { series } = await story(2, { done: true })
  await api('POST', `/series/${series.id}/glossary`, { source: 'Arin', target: 'อาริน', kind: 'character' })
  await api('POST', `/admin/series/${series.id}/suspend`, { reason: 'ทดสอบทุกหน้า' })
  // ตั้งค่าเรื่อง: ปุ่มบันทึกอยู่แถบล่าง → ข้อความต้องอยู่ในจอ ไม่ใช่บนสุดของหน้า
  await b.size(1000, 600)
  await b.load(`#/s/${series.id}?tab=settings`)
  await b.until(`!!document.querySelector('textarea')`)
  await b.fill('textarea', 'เรื่องย่อใหม่')
  await b.run(`scrollTo(0, document.body.scrollHeight)`)
  await b.click('บันทึก')
  await b.until(visibleText(/ทดสอบทุกหน้า/))
  // การ์ดตัวละคร: ฟอร์มยาว เลื่อนลงไปกดบันทึก → ข้อความต้องเลื่อนมาให้เห็น
  await b.go(`#/s/${series.id}/characters?q=Arin`)
  await b.click('แก้ข้อมูล')
  await b.fill('input[placeholder="เช่น นาย/แก"]', 'เจ้า')
  await b.run(`[...document.querySelectorAll('dialog[open] button')].filter((x) => x.getAttribute('aria-expanded') === 'false').forEach((x) => x.click())`)
  await b.run(`(() => { const d = document.querySelector('dialog[open]'); d.scrollTop = d.scrollHeight })()`)
  await b.click('บันทึกข้อมูล', 'dialog[open]')
  await b.until(visibleText(/ทดสอบทุกหน้า/))
})

// ตรวจก่อน 4.8 ขั้น 2.1: กดปุ่มสร้าง/เพิ่มสองครั้งติด ต้องส่งครั้งเดียว
test('กดซ้ำเร็วๆ: บัตรเชิญไม่เกิดสองใบ · เพิ่มตัวละครไม่ขึ้น error ซ้ำ', async (b) => {
  const before = (await api('GET', '/admin/invites')).length
  await b.load('#/admin')
  await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent.trim() === 'สร้างบัตรเชิญ' && !x.disabled)`)
  await b.run(`(() => { const x = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'สร้างบัตรเชิญ'); x.click(); x.click() })()`)
  await b.see('สร้างบัตรแล้ว')
  await wait(500)
  assert.equal(((await api('GET', '/admin/invites')).length) - before, 1)
  const { series } = await story()
  await b.go(`#/s/${series.id}/characters`)
  await b.click('เพิ่มตัวละคร')
  await b.fill('input[aria-label="ชื่อในต้นฉบับ"]', 'Kai')
  await b.fill('input[aria-label="ชื่อไทย"]', 'ไค')
  await b.run(`(() => { const f = document.querySelector('input[aria-label="ชื่อไทย"]').form; f.requestSubmit(); f.requestSubmit() })()`)
  await b.see('เพิ่ม ไค แล้ว')
  await wait(500)
  assert.equal(await b.has('อยู่แล้ว'), false)
  assert.equal((await api('GET', `/series/${series.id}/glossary`)).filter((e) => e.source === 'Kai').length, 1)
})

// ตรวจก่อน 4.8 ขั้น 2.1: ตัวกลาง (Render/Cloudflare) ตอบ 502 เป็นหน้า HTML → ข้อความต้องบอกทางไปต่อ ไม่ใช่ "เปิด server" หรือรหัสเปล่าๆ
test('server ขัดข้อง (502 ไม่ใช่ JSON): ข้อความบอกให้ลองใหม่', async (b) => {
  await b.cdp('Fetch.enable', { patterns: [{ urlPattern: '*/api/series', requestStage: 'Response' }] })
  b.on((m) => {
    if (m.method !== 'Fetch.requestPaused') return
    const body = Buffer.from('<html><body>Bad Gateway</body></html>').toString('base64')
    b.cdp('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 502, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body }).catch(() => {})
  })
  try {
    await b.load('#/translate')
    await b.see('ลองใหม่')
    assert.equal(await b.has('เปิด server'), false)
    assert.ok(await b.has('502'))
  } finally {
    await b.cdp('Fetch.disable')
  }
})

// ตรวจก่อน 4.8 ขั้น 2.3: จอมือถือ ชื่อบัตรเชิญต้องอ่านได้ (เคยเหลือ "บัญ...")
test('มือถือ 375: ชื่อบัตรเชิญไม่ถูกตัดจนอ่านไม่ออก', async (b) => {
  await api('POST', '/admin/invites', { label: 'บัญชีรองของฉัน' })
  await b.size(375, 812)
  await b.load('#/admin')
  const label = `[...document.querySelectorAll('li span')].find((x) => x.textContent === 'บัญชีรองของฉัน')`
  await b.until(`!!${label}`)
  assert.equal(await b.run(`${label}.scrollWidth <= ${label}.clientWidth`), true)
})

test('ข้อตกลงและบัญชีของฉัน (4.7): เปิดได้ แจ้งเราส่งได้', async (b) => {
  await b.load('#/terms')
  await b.see('ข้อตกลงการใช้')
  await b.load('#/account')
  await b.see('ดาวน์โหลดงานของฉัน')
  await b.click('แจ้งเรา')
  await b.until(`!!document.querySelector('dialog[open] textarea')`)
  await b.fill('dialog[open] textarea', 'ปุ่มนี้ไม่ทำงาน')
  await b.click('ส่ง', 'dialog[open]')
  await b.see('ส่งแล้ว')
  const open = await api('GET', '/admin/feedback')
  assert.ok(open.some((f) => f.message === 'ปุ่มนี้ไม่ทำงาน' && f.kind === 'bug' && f.page === '#/account'))
})

test('เกลาเบื้องหลัง (4.9): ข้อเสนอขึ้นทีละข้อระหว่างรอ · ออกจากหน้าแล้ว AI ยังตรวจต่อ · เสร็จแล้วแจ้งพร้อมลิงก์กลับไปดู', async (b) => {
  const { series, chapters } = await story(1, { done: true })
  await b.load('#/')
  await b.mode('translator')
  await b.go(`#/s/${series.id}/desk?ch=${chapters[0].id}`)
  await b.click('เกลาบทนี้')
  // ข้อแรกขึ้นก่อน AI ตอบจบ (ข้อสองยังไม่มา) และยังกดรับไม่ได้
  await b.see('คำแปลย่อหน้า 1 ฉบับเกลา')
  await b.see('รอ AI ตรวจจบทั้งบทก่อน')
  if (await b.run(`document.body.innerText.includes('คำแปลย่อหน้า 2 ฉบับเกลา')`)) throw new Error('ข้อสองต้องยังไม่มา')
  if (!(await b.run(`Boolean(document.querySelector('[role=progressbar][aria-label="เวลารอเกลา"]'))`))) throw new Error('ต้องมีแถบรอ')
  // ออกไปหน้าเรื่องระหว่างรอ → เสร็จแล้วแจ้งที่หน้านั้น
  await b.go(`#/s/${series.id}`)
  await b.see('เกลาบทที่ 1 เสร็จ: AI เสนอแก้ 2 ย่อหน้า')
  await b.click('ไปดู')
  await b.see('AI เสนอแก้ 2 ย่อหน้า')
  await b.see('คำแปลย่อหน้า 2 ฉบับเกลา')
  await b.click('รับทั้งหมด')
  await b.see('รับข้อเสนอ 2 ย่อหน้าแล้ว')
})

test('เปลี่ยนหน้าเร็ว (4.9): กลับหน้าเดิม = ขึ้นทันทีจากความจำ แล้วอัปเดตเป็นข้อมูลล่าสุดเอง · บทถัดไปโหลดไว้ก่อน', async (b) => {
  const { series } = await story(3, { done: true })
  await b.load('#/')
  await b.mode('translator')
  await b.see(series.name)
  // จำลองเน็ตแบบเว็บจริง (Render + Supabase) ทุกคำขอช้า 300 ms
  await b.cdp('Network.enable')
  await b.cdp('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: -1, uploadThroughput: -1 })
  await b.go(`#/s/${series.id}`)
  await b.until(`${row(2)}.length > 0`)
  await b.go(`#/s/${series.id}/ch/1`)
  await b.see('บทที่ 1')
  await wait(1500) // ระหว่างอ่านบท 1 บทถัดไปโหลดเสร็จเบื้องหลัง
  // เปิดหน้าเดิมซ้ำ: ภายใน 2 เฟรมต้องเห็นรายการตอนแล้ว (ไม่ต้องรอ server)
  const instant = (hash, check) =>
    b.run(`(async () => {
      location.hash = ${JSON.stringify(hash)}
      for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r))
      return ${check}
    })()`)
  assert.ok(await instant(`#/s/${series.id}`, `${row(2)}.length > 0`), 'หน้าเรื่องที่เคยเปิดต้องขึ้นทันที')
  assert.ok(await instant('#/', `document.body.innerText.includes(${JSON.stringify(series.name)})`), 'ห้องสมุดที่เคยเปิดต้องขึ้นทันที')
  // บทถัดไป (บท 2) ถูกโหลดไว้ตอนเปิดบท 1 → ขึ้นทันที
  assert.ok(await instant(`#/s/${series.id}/ch/2`, `document.body.innerText.includes('บทที่ 2')`), 'บทถัดไปต้องขึ้นทันที')
  // ข้อมูลเปลี่ยนจากที่อื่น (อีกเครื่อง) → โชว์ของเดิมก่อน แล้วเปลี่ยนเป็นของใหม่เอง
  await api('PUT', `/series/${series.id}`, { name: `${series.name} ใหม่` })
  await b.go(`#/s/${series.id}`)
  await b.see(`${series.name} ใหม่`)
})

test('ตั้งค่ารวมหน้าเดียว + แถบล่างบนมือถือ (4.9 แบบ ค+ก)', async (b) => {
  await b.size(375, 812)
  await b.load('#/')
  const nav = `document.querySelector('nav[aria-label="เมนูหลัก"]')`
  await b.until(`!!${nav} && getComputedStyle(${nav}).display !== 'none'`)
  await b.run(`[...${nav}.querySelectorAll('a')].find((a) => a.innerText.includes('ตั้งค่า')).click()`)
  await b.until(`location.hash === '#/settings'`)
  for (const text of ['การอ่าน', 'พื้นหลัง', 'ตัวอักษร', 'งานแปล', 'โหมด']) await b.see(text)
  // พื้นหลังแตะเดียว จำไว้ใช้ในห้องอ่าน
  await b.run(`document.querySelector('[aria-label="พื้นหลัง ซีเปีย"]').click()`)
  await b.until(`JSON.parse(localStorage.getItem('nmt.reader') ?? '{}').theme === 'sepia'`)
  // โหมดสลับได้จากหน้าตั้งค่า
  await b.run(`document.querySelector('[aria-label="โหมดการใช้งาน"] button[aria-pressed="false"]').click()`)
  await b.until(`localStorage.getItem('nmt.mode') === '"reader"'`)
  const [scroll] = await b.run(`[document.documentElement.scrollWidth]`)
  assert.ok(scroll <= 375, `ล้นจอ ${scroll}`)
  // คอม: แถบล่างซ่อน ลิงก์ตั้งค่าอยู่แถบบน
  await b.size(1400, 900)
  await b.until(`getComputedStyle(${nav}).display === 'none'`)
  await b.until(`[...document.querySelectorAll('header a')].some((a) => a.innerText.includes('ตั้งค่า'))`)
})

test('มือถือ: แถบเลือกตอนและแถบบันทึกอยู่เหนือเมนูล่าง กดปุ่มได้', async (b) => {
  const { series } = await story(30)
  await b.size(375, 812)
  await b.mode('translator')
  // ปุ่มต้องเป็นชิ้นบนสุดตรงขอบบน กลาง และขอบล่าง (ไม่มีแถบอื่นทับ)
  const tappable = (label) => `(() => {
    const el = [...document.querySelectorAll('main button')].find((x) => x.innerText.trim() === '${label}')
    if (!el) return false
    const r = el.getBoundingClientRect()
    return [r.top + 4, r.top + r.height / 2, r.bottom - 4].every((y) => el.contains(document.elementFromPoint(r.left + r.width / 2, y)))
  })()`
  await b.load(`#/s/${series.id}`)
  await b.click('เลือกหลายตอน')
  await b.see('เข้าคิวแปล')
  await b.run('window.scrollTo(0, 300)')
  await wait(300)
  assert.equal(await b.run(tappable('เข้าคิวแปล')), true, 'ปุ่มเข้าคิวแปลถูกบัง')
  await b.load(`#/s/${series.id}?tab=settings`)
  await b.see('ลบเรื่องนี้')
  await b.fill('main section[aria-label="ตั้งค่าเรื่อง"] input:not([type="file"])', 'ชื่อใหม่')
  await b.see('มีการแก้ที่ยังไม่บันทึก')
  await b.run('window.scrollTo(0, 0)')
  await wait(300)
  assert.equal(await b.run(tappable('บันทึก')), true, 'ปุ่มบันทึกถูกบัง')
})

test('ห้องอ่าน: เปลี่ยนพื้นหลังและตัวอักษรได้ในแตะเดียว แผงยังเปิดอยู่', async (b) => {
  const { series } = await story(1, { done: true })
  await b.load(`#/s/${series.id}/ch/1`)
  await b.until(`!!document.querySelector('article p')`)
  await b.run(`document.querySelector('header [aria-label="ตั้งค่าการอ่าน"]').click()`)
  await b.run(`document.querySelector('[aria-label="พื้นหลัง กลางคืน"]').click()`)
  await b.until(`document.documentElement.dataset.theme === 'dark'`)
  await b.run(`document.querySelector('[aria-label="พื้นหลัง ดำ"]').click()`)
  await b.until(`document.documentElement.dataset.theme === 'black' && getComputedStyle(document.body).backgroundColor === 'rgb(0, 0, 0)'`)
  await b.run(`document.querySelector('[aria-label="ตัวอักษร Trirong"]').click()`)
  await b.until(`getComputedStyle(document.querySelector('article')).fontFamily.includes('Trirong')`)
  assert.equal(await b.run(`!!document.querySelector('[role=dialog][aria-label="ตั้งค่าการอ่าน"]')`), true, 'แผงยังเปิด เปลี่ยนต่อได้')
  // ออกจากห้องอ่าน → หน้าอื่นกลับไปใช้ธีมแอป
  await b.go(`#/s/${series.id}`)
  await b.until(`document.documentElement.dataset.theme === 'light'`)
})

let bad = 0
let b
try {
  start([path.join(ROOT, 'e2e/server.js')], ROOT, { PORT: String(API_PORT) })
  start([path.join(ROOT, 'client/node_modules/vite/bin/vite.js'), 'preview', '--port', String(WEB_PORT), '--strictPort'], path.join(ROOT, 'client'), { API_PORT: String(API_PORT) })
  await ready(`${API}/health`)
  await ready(ORIGIN)
  const only = process.argv[2]
  for (const { name, fn } of tests.filter((t) => !only || t.name.includes(only))) {
    // เบราว์เซอร์ใหม่ทุกข้อ ไม่ให้ของค้างข้ามข้อ
    b = await openBrowser(ORIGIN)
    const at = Date.now()
    try {
      await b.size(1400, 900)
      await b.load()
      await b.mode('translator')
      await fn(b)
      console.log(`✔ ${name} (${Date.now() - at} ms)`)
    } catch (error) {
      bad += 1
      console.log(`✖ ${name}\n  ${String(error.message).slice(0, 900)}${b.problems.length ? `\n  error ในหน้า: ${b.problems.slice(0, 2).join(' | ').slice(0, 300)}` : ''}`)
    } finally {
      await b.close()
    }
  }
} finally {
  started.forEach((p) => p.kill())
}
console.log(bad ? `พัง ${bad} ข้อ` : 'ผ่านทุกข้อ')
process.exit(bad ? 1 : 0)
