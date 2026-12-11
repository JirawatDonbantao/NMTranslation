// เฟส 3.7 ก้อน C: ดึงเนื้อหาตอนจากลิงก์ (เฉพาะเรื่อง "ส่วนตัว" และต้องเปิด NMT_LINK_IMPORT=1 · บนเว็บเฉพาะแอดมิน)
// หลัก (วัฒน์อนุมัติ 19 พ.ย. 2026): ทีละลิงก์ที่ผู้ใช้วางเอง ไม่ไล่ตอนถัดไปเอง · เว็บที่กันบอท = บอกให้ก๊อปวางแทน
// ไม่ลง package: fetch ของ Node + ตัวแยก HTML แบบเบา (หาก้อนเนื้อเรื่อง → ข้อความ → cleanWebText)
const dns = require('dns').promises;
const net = require('net');
const { cleanWebText } = require('../utils/webText');

const MAX_LINKS = 20;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_BYTES = 3 * 1024 * 1024;
const DELAY_MS = 1_000; // เว้นระหว่างลิงก์ ไม่ยิงเว็บต้นทางรัว
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

// เปิดด้วย NMT_LINK_IMPORT=1 · ในเครื่องใช้ได้เลย · บนเว็บใช้ได้เฉพาะแอดมิน (วัฒน์ตัดสิน 11 ธ.ค.: ไว้ดึงตอนอ่านเอง)
// สมาชิกบนเว็บใช้ไม่ได้ (4.6: server บนเน็ตไม่ไปดึงเว็บอื่นตามคำสั่งคนทั่วไป · กันใช้เป็นตัวยิงเว็บอื่น/ลิขสิทธิ์)
const linkImportEnabled = (user = null) =>
  process.env.NMT_LINK_IMPORT === '1' && (!require('./auth').onWeb() || user?.role === 'admin');
const allowLocal = () => process.env.NMT_LINK_ALLOW_LOCAL === '1'; // test เท่านั้น

const { makeError } = require('../utils/errors');

// ---------- ความปลอดภัย: ไม่ให้ลิงก์ชี้เข้าเครื่องตัวเอง/วงแลน ----------
function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const lower = address.toLowerCase();
  // ::ffff: = IPv4 แฝงใน IPv6 (เขียนเป็นเลขฐานสิบหกก็ได้ เช่น ::ffff:7f00:1 = 127.0.0.1) เว็บจริงไม่ใช้แบบนี้ → ไม่รับทั้งหมด
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower.startsWith('::ffff:') || lower.startsWith('64:ff9b:');
}

async function checkUrl(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw makeError('ลิงก์ไม่ถูกต้อง', 'BAD_URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw makeError('รับเฉพาะลิงก์ http/https', 'BAD_URL');
  if (url.username || url.password) throw makeError('ลิงก์ที่มีชื่อผู้ใช้/รหัสผ่านไม่รองรับ', 'BAD_URL');
  if (!allowLocal()) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw makeError('ลิงก์ชี้เข้าเครื่องตัวเอง/วงแลน ไม่อนุญาต', 'PRIVATE_URL');
    const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
    if (!addresses.length) throw makeError('หาเว็บไซต์นี้ไม่เจอ (ชื่อโดเมนผิด หรือเน็ตหลุด)', 'DNS');
    if (addresses.some((a) => isPrivateAddress(a.address))) throw makeError('ลิงก์ชี้เข้าเครื่องตัวเอง/วงแลน ไม่อนุญาต', 'PRIVATE_URL');
  }
  return url;
}

// ---------- แปลง HTML → ข้อความ ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©' };
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const DROP_BLOCKS = /<(script|style|noscript|svg|template|iframe|nav|header|footer|aside|form|button|select)\b[\s\S]*?<\/\1\s*>/gi;

// HTML ก้อนหนึ่ง → ข้อความ: ขึ้นบรรทัดใหม่ที่แท็กบล็อก, ย่อหน้าคั่นด้วยบรรทัดว่าง
function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(DROP_BLOCKS, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|blockquote|section|article|tr)\s*>/gi, '\n\n')
      .replace(/<(p|div|h[1-6]|li|blockquote|section|article|tr)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t ]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// หา inner HTML ของแท็กที่เปิดที่ตำแหน่ง start (นับแท็กชื่อเดียวกันที่ซ้อนกัน)
function innerOf(html, start, tag) {
  const openEnd = html.indexOf('>', start);
  if (openEnd === -1) return '';
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = openEnd + 1;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(openEnd + 1, m.index);
  }
  return html.slice(openEnd + 1);
}

// กล่องเนื้อเรื่องที่เว็บนิยายใช้บ่อย (id/class) เรียงจากเจาะจงไปกว้าง
const CONTENT_HINTS = [
  'chapter-content',
  'chapter_content',
  'chr-content',
  'chapter-c',
  'reading-content',
  'read-content',
  'text-content',
  'novel-content',
  'chapter-body',
  'entry-content',
  'post-content',
  'content-area',
];
const countWords = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);
const MIN_WORDS = 150;

function extractContent(html) {
  // 1) กล่องที่รู้จัก
  for (const hint of CONTENT_HINTS) {
    const re = new RegExp(`<(div|article|section|main)\\b[^>]*(?:id|class)\\s*=\\s*["'][^"']*\\b${hint}\\b[^"']*["'][^>]*>`, 'i');
    const m = re.exec(html);
    if (!m) continue;
    const text = htmlToText(innerOf(html, m.index, m[1]));
    if (countWords(text) >= MIN_WORDS) return text;
  }
  // 2) <article> หรือ <main>
  for (const tag of ['article', 'main']) {
    const m = new RegExp(`<${tag}\\b[^>]*>`, 'i').exec(html);
    if (!m) continue;
    const text = htmlToText(innerOf(html, m.index, tag));
    if (countWords(text) >= MIN_WORDS) return text;
  }
  // 3) รวมทุก <p> ตามลำดับ (เว็บนิยายส่วนใหญ่ใช้ <p> ต่อย่อหน้า)
  const paragraphs = [...html.replace(DROP_BLOCKS, '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)]
    .map((m) => htmlToText(m[1]))
    .filter(Boolean);
  const joined = paragraphs.join('\n\n');
  if (countWords(joined) >= MIN_WORDS) return joined;
  // 4) ทั้งหน้า
  const body = /<body\b[^>]*>/i.exec(html);
  return htmlToText(body ? innerOf(html, body.index, 'body') : html);
}

function extractTitle(html) {
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(html);
  if (h1) return htmlToText(h1[1]).replace(/\s+/g, ' ').trim();
  const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  return title ? htmlToText(title[1]).replace(/\s+/g, ' ').trim() : '';
}

const CHAPTER_LINE = /^\s*(?:chapter|ch\.?|episode|ep\.?|บทที่|บท|ตอนที่|ตอน)\s*\d+/i;
const CHAPTER_ANYWHERE = /\b(?:chapter|ch\.|episode)\s*\d+.*$/i;
const HEAD_LINES = 3;

// หัวตอนที่อยู่กลางบรรทัด ("Shadow Slave Chapter 11 - 11: X") → ตัดชื่อเรื่องข้างหน้าออก ("Chapter 11 - 11: X")
const asHeading = (line) => {
  const trimmed = line.trim();
  if (CHAPTER_LINE.test(trimmed)) return trimmed;
  const match = trimmed.length <= 160 ? CHAPTER_ANYWHERE.exec(trimmed) : null;
  return match ? match[0].trim() : null;
};

// HTML หนึ่งหน้า → ข้อความตอน มีหัวตอนบรรทัดเดียวบนสุด
// หัวตอนอาจมาจาก <h1> หรือบรรทัดต้นๆ ของเนื้อหา (บางเว็บมีทั้งคู่) → ใช้อันที่ยาวสุด (มีชื่อตอนครบกว่า) แล้วทิ้งที่เหลือ
function pageToChapterText(html) {
  const lines = cleanWebText(extractContent(html)).split('\n');
  const candidates = [];
  const title = extractTitle(html);
  if (title && asHeading(title)) candidates.push(asHeading(title));
  let seen = 0;
  let cut = 0;
  for (let i = 0; i < lines.length && seen < HEAD_LINES; i++) {
    if (!lines[i].trim()) continue;
    seen++;
    const heading = asHeading(lines[i]);
    if (!heading) break;
    candidates.push(heading);
    cut = i + 1;
  }
  const body = lines.slice(cut).join('\n').trim();
  if (!candidates.length) return body;
  const best = candidates.reduce((a, b) => (b.length > a.length ? b : a));
  return `${best}\n\n${body}`;
}

// ---------- ดึงจริง ----------
const looksBlocked = (status, html) =>
  status === 403 ||
  status === 429 ||
  status === 503 ||
  /cf-chl|challenge-platform|Just a moment\.\.\.|Attention Required|Checking your browser/i.test(html.slice(0, 20_000));
// หน้าตอนปกติก็มีสคริปต์ captcha (ช่องคอมเมนต์) → นับว่ากันบอทเมื่อไม่มีเนื้อเรื่องด้วยเท่านั้น
const asksCaptcha = (html) => /captcha/i.test(html.slice(0, 20_000));

// ต่อเว็บหลุดเป็นพักๆ (เจอจริง 19 พ.ย. shadowslave.space ล้ม 1 ใน 3 ครั้ง) → ลองใหม่เองสูงสุด 2 ครั้ง
const NETWORK_RETRIES = 2;
const RETRY_DELAY_MS = 1_500;

async function request(url, signal) {
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    try {
      return await fetch(url, {
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.8' },
      });
    } catch (error) {
      if (signal?.aborted) throw makeError('ยกเลิกแล้ว', 'ABORTED');
      if (error.name === 'TimeoutError') throw makeError('เว็บไม่ตอบภายใน 20 วินาที', 'TIMEOUT');
      if (attempt >= NETWORK_RETRIES) {
        const cause = error.cause?.code ? ` · ${error.cause.code}` : '';
        throw makeError(`ต่อเว็บไม่ได้ (ลองแล้ว ${NETWORK_RETRIES + 1} ครั้ง เน็ตหลุด หรือเว็บล่ม${cause}) → ลองกดดึงอีกครั้ง หรือก๊อปวางแทน`, 'NETWORK');
      }
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    }
  }
}

const MAX_REDIRECTS = 5;

// รหัสอักษรตามที่เว็บบอก (เว็บเก่าไม่ใช่ utf-8) · ไม่รู้จัก = utf-8
function decoderFor(type) {
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1];
  try {
    return new TextDecoder(charset || 'utf-8');
  } catch {
    return new TextDecoder();
  }
}

// อ่านไม่เกิน MAX_BYTES (เว็บที่ไม่บอกขนาดส่งข้อมูลไม่รู้จบ = หยุดเอง)
async function readLimited(res) {
  if (!res.body) return '';
  const decoder = decoderFor(res.headers.get('content-type') ?? '');
  let text = '';
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    text += decoder.decode(chunk, { stream: true });
    if (size >= MAX_BYTES) break;
  }
  return text.slice(0, MAX_BYTES);
}

async function fetchPage(rawUrl, { signal } = {}) {
  const url = await checkUrl(rawUrl);
  // ตาม redirect เอง ตรวจที่อยู่ก่อนยิงทุกครั้ง (ไม่ให้เว็บพาไปเรียกเครื่องในวงแลน)
  let res = await request(url, signal);
  for (let hop = 0; [301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location'); hop++) {
    if (hop >= MAX_REDIRECTS) throw makeError('เว็บส่งต่อไปมาหลายครั้งเกินไป', 'HTTP');
    const target = await checkUrl(new URL(res.headers.get('location'), res.url || url).href);
    await res.body?.cancel();
    res = await request(target, signal);
  }
  const type = res.headers.get('content-type') ?? '';
  if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) throw makeError('ลิงก์นี้ไม่ใช่หน้าเว็บ', 'NOT_HTML');
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) throw makeError('หน้าเว็บใหญ่เกินไป', 'TOO_LARGE');
  const html = await readLimited(res);
  const blocked = () => makeError('เว็บนี้กันบอท/ต้องยืนยันตัวตน ดึงอัตโนมัติไม่ได้ → เปิดหน้าเว็บ กด Ctrl+A, Ctrl+C แล้วใช้แท็บ “วางข้อความ” แทน', 'BLOCKED');
  if (looksBlocked(res.status, html)) throw blocked();
  if (!res.ok) throw makeError(`เว็บตอบกลับว่าเปิดไม่ได้ (HTTP ${res.status})`, 'HTTP');
  const text = /text\/plain/i.test(type) ? cleanWebText(html) : pageToChapterText(html);
  if (countWords(text) < MIN_WORDS && asksCaptcha(html)) throw blocked();
  if (countWords(text) < 30) throw makeError('หาเนื้อเรื่องในหน้านี้ไม่เจอ → ลองก๊อปวางแทน', 'EMPTY');
  return { url: url.href, text };
}

// ดึงหลายลิงก์ตามลำดับ (เว้น 1 วิ) คืน [{ url, text } | { url, error }]
async function fetchLinks(urls, { signal, delayMs = DELAY_MS } = {}) {
  const results = [];
  for (const [i, url] of urls.entries()) {
    if (signal?.aborted) break;
    if (i > 0 && delayMs) await new Promise((r) => setTimeout(r, delayMs));
    try {
      results.push(await fetchPage(url, { signal }));
    } catch (error) {
      results.push({ url: String(url), error: error.message, code: error.code ?? 'ERROR' });
    }
  }
  return results;
}

module.exports = { MAX_LINKS, linkImportEnabled, fetchLinks, fetchPage, pageToChapterText, extractContent, htmlToText, isPrivateAddress, checkUrl };
