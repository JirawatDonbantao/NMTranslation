// เปิด Chrome จริงแบบไม่มีหน้าจอ สั่งผ่าน DevTools Protocol (ไม่ใช้ไลบรารี)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CANDIDATES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// เปิด Chrome 1 ครั้ง · ได้ null ถ้าไม่ขึ้นใน 10 วิ (DevToolsActivePort ไม่มา)
async function launch(exe) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nmt-e2e-'))
  const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1400,900']
  if (process.platform === 'linux') flags.push('--no-sandbox')
  const chrome = spawn(exe, [...flags, 'about:blank'], { stdio: 'ignore' })
  chrome.on('error', () => {}) // เปิดไม่ได้เลย = ถือว่าไม่ขึ้น
  const portFile = path.join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await wait(100)
  if (fs.existsSync(portFile)) return { chrome, profile, port: fs.readFileSync(portFile, 'utf8').split('\n')[0] }
  const gone = new Promise((resolve) => chrome.once('exit', resolve))
  chrome.kill()
  await Promise.race([gone, wait(3000)])
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  return null
}

export async function openBrowser(origin) {
  const exe = CANDIDATES.find((p) => p && fs.existsSync(p))
  if (!exe) throw new Error('ไม่พบ Chrome (ตั้ง env CHROME)')
  // CI บางครั้ง Chrome เปิดไม่ขึ้น (#38) → ลองเปิดใหม่อีก 1 ครั้ง · ลองใหม่เฉพาะตอนเปิดเบราว์เซอร์ ไม่ลองเทสซ้ำ
  let opened = await launch(exe)
  if (!opened) {
    console.log('Chrome เปิดไม่ขึ้นใน 10 วิ ลองเปิดใหม่อีก 1 ครั้ง')
    opened = await launch(exe)
  }
  if (!opened) throw new Error('Chrome เปิดไม่ขึ้น 2 ครั้ง (ไม่มี DevToolsActivePort)')
  const { chrome, profile, port } = opened
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve) => (ws.onopen = resolve))

  let id = 0
  const waiting = new Map()
  const listeners = []
  const problems = [] // error ในหน้าเว็บ
  const failed = [] // คำขอที่ตอบ >= 400
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
      ws.send(JSON.stringify({ id, method, params }))
    })
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data)
    if (m.id) {
      waiting.get(m.id)?.(m)
      waiting.delete(m.id)
      return
    }
    if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
    // CSP บล็อกอะไร (4.6) = ปัญหา · Chrome แจ้งผ่าน Log ไม่ใช่ console.error
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && m.params.entry.source === 'security') problems.push(`CSP: ${m.params.entry.text}`)
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) failed.push(`${m.params.response.status} ${m.params.response.url.replace(origin, '')}`)
    if (m.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
    listeners.forEach((fn) => fn(m))
  }
  for (const domain of ['Runtime', 'Page', 'Network', 'DOM', 'Log']) await cdp(`${domain}.enable`)

  const run = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  // รอจนเงื่อนไขในหน้าเป็นจริง
  const until = async (expression, ms = 8000) => {
    const end = Date.now() + ms
    for (;;) {
      const value = await run(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`รอไม่เจอ: ${expression}\nหน้าจอ: ${(await run('document.body.innerText').catch(() => '')).slice(0, 400)}`)
      await wait(100)
    }
  }
  // ปุ่ม/ลิงก์ที่มองเห็น ข้อความหรือ aria-label ขึ้นต้นด้วย text · กล่องที่เปิดอยู่มาก่อน
  const find = (text, scope = '') =>
    `(() => { const all = [...document.querySelectorAll(${JSON.stringify(`${scope} button, ${scope} a, ${scope} [role=menuitem]`)})].filter((x) => x.getClientRects().length && !x.disabled); const hit = all.filter((x) => x.textContent.trim().startsWith(${JSON.stringify(text)}) || (x.getAttribute('aria-label') ?? '').startsWith(${JSON.stringify(text)})); return hit.find((x) => x.closest('dialog[open]')) ?? hit[0] })()`
  const click = async (text, scope) => {
    await until(`!!${find(text, scope)}`)
    await run(`${find(text, scope)}.click()`)
  }
  const has = (text) => run(`document.body.innerText.includes(${JSON.stringify(text)})`)
  const see = (text, ms) => until(`document.body.innerText.includes(${JSON.stringify(text)})`, ms)
  const go = async (hash) => {
    await run(`location.hash = ${JSON.stringify(hash)}`)
    await wait(150)
  }
  const load = async (hash = '#/') => {
    await cdp('Page.navigate', { url: `${origin}/${hash}` })
    await until(`document.querySelector('#root')?.innerText.length > 5`)
  }
  const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })
  const mode = async (name) => {
    await run(`localStorage.setItem('nmt.mode', '"${name}"')`)
    await cdp('Page.reload')
    await wait(400)
    await until(`document.querySelector('#root')?.innerText.length > 5`)
  }
  // พิมพ์ลงช่อง (ให้ React รู้)
  const fill = (selector, value) =>
    run(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  const key = async (name) => {
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: name === 'Escape' ? 27 : 13 })
  }
  const close = async () => {
    ws.close()
    const gone = new Promise((resolve) => chrome.once('exit', resolve))
    chrome.kill()
    await Promise.race([gone, wait(3000)])
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { cdp, run, until, click, has, see, go, load, size, mode, fill, key, close, problems, failed, on: (fn) => listeners.push(fn) }
}
