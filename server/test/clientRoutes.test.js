// ทุกเส้นทางที่หน้าเว็บเรียกต้องมีจริงใน server (25 พ.ย. 2026: ลบ /hello แล้วหน้าแปลด่วนพังเงียบๆ)
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.NMT_DISABLE_GEMINI = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '../../client/src');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.jsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

// เส้นทางจริงจาก express (ไม่อ่านจากข้อความ จึงรวมที่สร้างในลูปด้วย)
function serverRoutes() {
  const app = require('../index');
  const list = [];
  const walk = (layers, prefix) => {
    for (const layer of layers) {
      if (layer.route) for (const method of Object.keys(layer.route.methods)) list.push({ method: method.toUpperCase(), path: prefix + layer.route.path });
      else if (layer.handle?.stack) walk(layer.handle.stack, '/api');
    }
  };
  walk(app.router.stack, '');
  return list;
}

// อ่านข้อความหรือ template ที่ตำแหน่ง at · \${…} = X (ซ้อน \${} กับ template ข้างในได้)
function readPath(text, at) {
  const quote = text[at];
  let out = '';
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === quote) return out;
    if (quote === '`' && text.startsWith('${', i)) {
      let depth = 1;
      const start = i + 2;
      for (i += 2; depth; i++) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') depth -= 1;
      }
      const inner = text.slice(start, i - 1);
      i -= 1;
      // ส่วนท้ายที่เป็น query (มี ? หรือชื่อตัวแปร query/qs) ไม่ใช่ส่วนของเส้นทาง
      out += /\?['"`]|^(?:query|qs)\b|['"`]\?|['"`]\/accept/.test(inner) ? (inner.includes('/accept') ? '' : '?') : 'X';
    } else out += text[i];
  }
  return out;
}

function clientCalls() {
  const calls = [];
  for (const file of files(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    const add = (at, kind) => {
      const raw = readPath(text, at);
      calls.push({ where: `${path.basename(file)}:${text.slice(0, at).split('\n').length}`, path: raw.split('?')[0], kind });
    };
    for (const m of text.matchAll(/\b(?:apiRequest|streamRequest|apiBlob)\(\s*(?=['"`]\/)/g)) add(m.index + m[0].length, m[0]);
    for (const m of text.matchAll(/(?=`\$\{API_BASE\}\/)/g)) {
      const raw = readPath(text, m.index);
      calls.push({ where: `${path.basename(file)}:${text.slice(0, m.index).split('\n').length}`, path: raw.replace(/^X/, '').split('?')[0] });
    }
  }
  return calls;
}

test('ทุก API ที่หน้าเว็บเรียก มีใน server', async () => {
  const routes = serverRoutes();
  assert.ok(routes.length > 50, `เจอเส้นทาง server ${routes.length}`);
  const patterns = [...new Set(routes.map((r) => r.path))].map((p) => new RegExp(`^${p.replace(/:\w+/g, '[^/]+').replace(/\./g, '\\.')}$`));
  const calls = clientCalls();
  assert.ok(calls.length > 50, `เจอการเรียก ${calls.length}`);
  // ส่วนท้ายที่เป็นตัวแปรทั้งก้อน เช่น /chapters/X/X (merge|unmerge) ตรงกับเส้นทางไหนก็ได้ที่มีจำนวนชั้นเท่ากัน
  const fits = (p) => patterns.some((re) => re.test(`/api${p}`)) || (p.endsWith('/X') && routes.some((r) => r.path.replace(/:\w+/g, 'X').split('/').length === `/api${p}`.split('/').length && r.path.startsWith(`/api${p.split('/X')[0]}/`)));
  const missing = calls.filter((c) => !fits(c.path)).map((c) => `${c.where} → ${c.path}`);
  assert.deepEqual(missing, []);
});

test('ตัวเทียบจับเส้นทางที่ไม่มีได้จริง', async () => {
  assert.equal(readPath("'/hello'", 0), '/hello');
  assert.equal(readPath('`/chapters/${id}/translate/stream${qs ? `?${qs}` : ``}`', 0).split('?')[0], '/chapters/X/translate/stream');
  assert.equal(readPath('`/series/${s}/book${query}`', 0).split('?')[0], '/series/X/book');
  assert.ok(!serverRoutes().some((r) => r.path === '/api/hello'));
});
