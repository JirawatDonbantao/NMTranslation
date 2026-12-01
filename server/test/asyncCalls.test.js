// กันลืม await (เฟส 4.3a): เรียกฟังก์ชันฐานข้อมูล/บริการที่เป็น async โดยไม่รอ = เขียนไม่เสร็จหรือ error หายเงียบ
// อ่านโค้ดเป็นข้อความ: เรียกที่ใช้ได้ = มี await / return / => นำหน้า หรืออยู่ใน Promise.all · อย่างอื่นถือว่าลืม
// ตั้งใจไม่รอจริงๆ ให้เขียน // ไม่รอ: เหตุผล ท้ายบรรทัด
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const sources = [...files(path.join(ROOT, 'src')), path.join(ROOT, 'index.js'), ...files(path.join(ROOT, 'test')).filter((f) => !f.endsWith('asyncCalls.test.js'))];

// ชื่อฟังก์ชัน async ทั้งหมดใน src (ประกาศแบบ async function หรือ const x = async … หรือ function ที่คืน db.tx / db.all / db.get)
function asyncNames() {
  const names = new Set();
  for (const file of files(path.join(ROOT, 'src'))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/async function (\w+)\(/g)) names.add(m[1]);
    for (const m of text.matchAll(/const (\w+) = async\b/g)) names.add(m[1]);
    for (const m of text.matchAll(/function (\w+)\([^)]*\) \{\r?\n\s*return (?:db\.(?:tx|all|get|run)|\(await)/g)) names.add(m[1]);
    for (const m of text.matchAll(/const (\w+) = \([^)]*\) =>\s*(?:\r?\n\s*)?db\.(?:tx|all|get|run)\(/g)) names.add(m[1]);
  }
  // ชื่อซ้ำกับฟังก์ชันธรรมดาในที่อื่น (ตัดออก ไม่งั้นเตือนผิด)
  for (const common of ['run', 'get', 'all', 'start', 'call', 'send', 'stream', 'load', 'find', 'reset', 'put', 'block', 'id', 'check', 'fetchLinks', 'whenIdle', 'status', 'cancel', 'resolve', 'reject', 'query', 'exec', 'ready', 'migrate']) names.delete(common);
  return names;
}

const OK_BEFORE = /(?:\bawait\s*\(?|\breturn\s+|=>\s*\(?|Promise\.all\(\[?[^\]]*|\.then\(|async function\s+|function\s+|\bnew\s+|assert\.rejects\(|(?:\breturn\b|=>)[^;]*[?:]\s*)$/;

test('ทุกที่ที่เรียกฟังก์ชัน async ต้องรอผล (await) หรือส่งต่อ (return)', () => {
  const names = asyncNames();
  assert.ok(names.size > 80, `เจอฟังก์ชัน async ${names.size}`);
  assert.ok(['getSeries', 'saveTranslation', 'listEntries', 'chapterView', 'enqueue'].every((n) => names.has(n)));
  const pattern = new RegExp(`(?<![\\w$])((?:\\w+\\.)?(?:${[...names].join('|')}))\\(`, 'g');
  const missing = [];
  for (const file of sources) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (/ไม่รอ:/.test(line) || /^\s*\/\//.test(line)) return;
      for (const m of line.matchAll(pattern)) {
        const before = line.slice(0, m.index);
        if (OK_BEFORE.test(before)) continue;
        if (!before.trim() && /=>\s*$/.test(lines[i - 1] ?? '')) continue; // คืนค่าจาก arrow ที่ขึ้นบรรทัดใหม่
        if (/\b(?:module\.exports|exports)\b|^\s*\w+,?\s*$/.test(line)) continue;
        // ชื่อเป็น property ของ object อื่นที่ไม่ใช่ async (เช่น assert.equal, res.json, b.run)
        if (m[1].includes('.') && !/^(?:chapterRepo2?|seriesRepo|glossaryRepo|repo|usageRepo|flagRepo|memory|queue|queueWorker|survey|gemini|db)\./.test(m[1])) continue;
        missing.push(`${path.relative(ROOT, file)}:${i + 1}  ${line.trim().slice(0, 120)}`);
      }
    });
  }
  assert.deepEqual(missing, []);
});

test('ตัวตรวจจับการลืม await ได้จริง', () => {
  const names = new Set(['getSeries']);
  const pattern = new RegExp(`(?<![\\w$])((?:\\w+\\.)?(?:${[...names].join('|')}))\\(`, 'g');
  const bad = (line) => [...line.matchAll(pattern)].some((m) => !OK_BEFORE.test(line.slice(0, m.index)));
  assert.equal(bad('  if (!repo.getSeries(id)) return;'), true);
  assert.equal(bad('  repo.getSeries(id);'), true);
  assert.equal(bad('  const s = repo.getSeries(id).name;'), true);
  assert.equal(bad('  const s = await repo.getSeries(id);'), false);
  assert.equal(bad('  return repo.getSeries(id);'), false);
  assert.equal(bad('  const f = () => repo.getSeries(id);'), false);
  assert.equal(bad('  if (!(await repo.getSeries(id))) return;'), false);
});
