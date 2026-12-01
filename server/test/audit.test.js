// บัคที่เจอตอนตรวจทั้งโค้ดก่อน 4.3 (25 พ.ย. 2026) · ทุกข้อพังบนโค้ดก่อนแก้
process.env.NMT_DB_PATH = ':memory:';
process.env.GEMINI_API_KEY = 'offline-test-key';
process.env.GEMINI_MODELS = 'gemini-3.6-flash,gemini-3.8-flash';
process.env.NMT_QUEUE_RETRY_MS = '60000';
delete process.env.NMT_DISABLE_GEMINI;
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../index');
const db = require('../src/db/database');
const modelClient = require('../src/services/modelClient');
const gemini = require('../src/services/geminiTranslate');
const queue = require('../src/services/queueWorker');

let server;
let base;
const original = modelClient.callModel;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => {
  modelClient.callModel = original;
  server.close();
});
test.beforeEach(() => {
  db.exec('DELETE FROM api_usage; DELETE FROM model_state; DELETE FROM translation_cache; DELETE FROM series;');
  gemini.resetBusy();
  queue.reset();
  delete process.env.NMT_FIRST_CHUNK_MS;
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
};
const stream = async (path, signal) => (await (await fetch(base + path, { method: 'POST', signal })).text()).trim().split('\n').map((l) => JSON.parse(l));
const reply = (text) => async ({ onChunk }) => {
  onChunk?.(text);
  return { text, finishReason: 'STOP', chunksEmitted: 1 };
};
let n = 0;
async function story(...texts) {
  const series = (await call('POST', '/series', { name: `Audit ${++n}` })).data;
  const { added } = (await call('POST', `/series/${series.id}/chapters`, { items: texts.map((text) => ({ text })) })).data;
  return { series, ids: added.map((c) => c.id) };
}
const chapter = async (id) => (await call('GET', `/chapters/${id}`)).data;
const TERMS = '\n<<<NMT_TERMS>>>\n[{"source":"Arin","target":"อาริน","kind":"character","note":""}]';

test('คำแปลย่อหน้าหายไม่เข้าแคช แม้มีศัพท์ใหม่', async () => {
  const { ids } = await story('Chapter 1: A\n\nArin met Boros.\n\nTwo.');
  let calls = 0;
  modelClient.callModel = (a) => {
    calls += 1;
    return reply(`บทที่ 1: เอ\n\nอาริน${TERMS}`)(a);
  };
  const first = (await stream(`/chapters/${ids[0]}/translate/stream`)).at(-1);
  assert.equal(first.newTerms.length, 1);
  const second = (await stream(`/chapters/${ids[0]}/translate/stream`)).at(-1);
  assert.deepEqual([second.fromCache, calls], [false, 2]);
});

test('แคชเก่าที่ย่อหน้าไม่ตรงไม่ถูกใช้', async () => {
  const { ids } = await story('Chapter 1: A\n\nOne.\n\nTwo.');
  modelClient.callModel = reply('บทที่ 1: เอ\n\nหนึ่ง\n\nสอง');
  await stream(`/chapters/${ids[0]}/translate/stream`);
  db.prepare('UPDATE translation_cache SET translated_text = ?').run('ขาด');
  assert.equal((await stream(`/chapters/${ids[0]}/translate/stream`)).at(-1).fromCache, false);
});

test('กดหยุดกลางทาง: เก็บย่อหน้าที่ครบไว้แปลต่อ', async () => {
  const { ids } = await story('Chapter 1: A\n\nOne.\n\nTwo.\n\nThree.');
  const partialText = 'บทที่ 1: เอ\n\nหนึ่ง\n\nสอ';
  for (const quiet of [false, true]) {
    db.prepare('UPDATE chapters SET partial_count = NULL, partial_translation = NULL').run();
    modelClient.callModel = ({ onChunk, signal }) =>
      new Promise((resolve, reject) => {
        onChunk(partialText);
        // quiet = SDK จบเงียบๆ แทนการโยน error
        signal.addEventListener('abort', () =>
          quiet ? resolve({ text: partialText, chunksEmitted: 1 }) : reject(Object.assign(new Error('x'), { name: 'AbortError', chunksEmitted: 1, partialText }))
        );
      });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 150);
    await stream(`/chapters/${ids[0]}/translate/stream`, controller.signal).catch(() => {});
    await wait(100);
    const c = await chapter(ids[0]);
    assert.deepEqual([c.status, c.partialCount], ['draft', 2], `quiet=${quiet}`);
  }
});

test('คิว: ทุกโมเดลตอบ 500/502/504 หรือเงียบ = รอแล้วลองใหม่ ไม่ตีว่าล้ม', async () => {
  for (const mode of [500, 502, 504, 'silent']) {
    gemini.resetBusy();
    queue.reset();
    const { series, ids } = await story(`Chapter 1: A\n\nOne ${mode}.`);
    if (mode === 'silent') process.env.NMT_FIRST_CHUNK_MS = '40';
    modelClient.callModel =
      mode === 'silent'
        ? ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { name: 'AbortError' }))))
        : async () => {
            throw Object.assign(new Error('upstream'), { status: mode });
          };
    await call('POST', `/series/${series.id}/queue`, {});
    await queue.whenIdle();
    assert.equal((await chapter(ids[0])).status, 'queued', String(mode));
    await call('DELETE', `/series/${series.id}/queue`);
  }
});

test('แปลด่วนแล้วเก็บเป็นตอน: มีเลขบท เรียงถูกที่', async () => {
  const { series } = await story('Chapter 1: A\n\nOne.', 'Chapter 9: Z\n\nNine.');
  modelClient.callModel = reply('บทที่ 5: อี\n\nห้า');
  await call('POST', '/translate', { text: 'Chapter 5: E\n\nFive.', seriesId: series.id });
  const list = (await call('GET', `/series/${series.id}/chapters`)).data;
  assert.deepEqual(list.map((c) => [c.number, c.title]), [[1, 'Chapter 1: A'], [5, 'Chapter 5: E'], [9, 'Chapter 9: Z']]);
});

test('ย่อหน้าเกินต้นฉบับ: เตือน นับในเรื่อง ไม่เข้าแคช · แก้ให้ตรงแล้วหาย', async () => {
  const { series, ids } = await story('Chapter 1: A\n\nOne.');
  modelClient.callModel = reply('บทที่ 1: เอ\n\nหนึ่ง\n\nเกิน');
  await stream(`/chapters/${ids[0]}/translate/stream`);
  assert.match((await chapter(ids[0])).error, /^ย่อหน้าเกิน 1/);
  assert.equal((await call('GET', `/series/${series.id}`)).data.warnCount, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM translation_cache').get().n, 0);
  assert.equal((await call('PUT', `/chapters/${ids[0]}/translation`, { text: 'บทที่ 1: เอ\n\nหนึ่ง' })).data.error, null);
});

test('เปลี่ยนชื่อต้นฉบับ: ชื่อที่ผูก/สังกัด/ไม่ใช่คนเดียวกัน ตามไปด้วย · ชนชื่อที่มีเจ้าของ = ไม่ยอม', async () => {
  const { series } = await story('Chapter 1: A\n\nOne.');
  const add = async (source, kind = 'character') => (await call('POST', `/series/${series.id}/glossary`, { source, target: `ท${source}`, kind })).data;
  const [sunny, sunless, clan, rain] = [await add('Sunny'), await add('Sunless'), await add('Flame', 'group'), await add('Rain')];
  await call('POST', `/glossary/${sunny.id}/merge`, { otherId: sunless.id });
  await call('POST', `/glossary/${sunny.id}/not-same`, { otherId: rain.id });
  const profile = (await call('GET', `/series/${series.id}/glossary`)).data.find((e) => e.id === sunny.id).profile;
  await call('PUT', `/glossary/${sunny.id}`, { profile: { ...profile, groups: ['Flame'], groupFrom: { flame: 3 } } });
  for (const [entry, source] of [[sunless, 'Sunles'], [clan, 'Immortal Flame'], [rain, 'Rainy']]) assert.equal((await call('PUT', `/glossary/${entry.id}`, { source })).status, 200);
  const after = (await call('GET', `/series/${series.id}/glossary`)).data.find((e) => e.id === sunny.id).profile;
  assert.deepEqual([after.aliases[0].name, after.groups, after.groupFrom, after.notSame], ['Sunles', ['Immortal Flame'], { 'immortal flame': 3 }, ['Rainy']]);
  assert.equal((await call('PUT', `/glossary/${rain.id}`, { source: 'Sunles' })).status, 409);
  assert.equal((await call('PUT', `/glossary/${rain.id}`, { source: 'Sunny' })).status, 409);
  // ล้มกลางทาง = ไม่มีอะไรเปลี่ยน
  assert.deepEqual((await call('GET', `/series/${series.id}/glossary`)).data.find((e) => e.id === sunny.id).profile, after);
});

test('แก้เลขบท: หัวตอนในไฟล์ดาวน์โหลดตรงกับรายการ', async () => {
  const { series, ids } = await story('Chapter 1: A\n\nOne.');
  modelClient.callModel = reply('บทที่ 1: เอ\n\nหนึ่ง');
  await stream(`/chapters/${ids[0]}/translate/stream`);
  await call('PUT', `/chapters/${ids[0]}`, { number: 2 });
  const [saved] = (await call('GET', `/series/${series.id}/book`)).data.chapters;
  assert.deepEqual([saved.heading, saved.paragraphs], ['บทที่ 2: เอ', ['หนึ่ง']]);
});

test('ลบเรื่อง/ตอนระหว่างแปล: หยุดคำขอ AI (หน้าเว็บและคิว) ไม่มี error ฐานข้อมูล', async () => {
  for (const what of ['series', 'chapter', 'queue']) {
    const { series, ids } = await story(`Chapter 1: A\n\nArin met Boros ${what}.`);
    let aborted = false;
    modelClient.callModel = ({ signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => {
        aborted = true;
        reject(Object.assign(new Error('x'), { name: 'AbortError' }));
      }));
    const running = what === 'queue' ? call('POST', `/series/${series.id}/queue`, {}) : stream(`/chapters/${ids[0]}/translate/stream`);
    await wait(80);
    assert.equal((await call('DELETE', what === 'chapter' ? `/chapters/${ids[0]}` : `/series/${series.id}`)).status, 204);
    const events = await running;
    if (what === 'queue') await queue.whenIdle();
    else assert.equal(events.at(-1).error, 'ยกเลิกการแปลแล้ว');
    assert.equal(aborted, true, what);
  }
});

test('AI ตอบมาพอดีกับที่เรื่องถูกลบ: ไม่มี FOREIGN KEY error', async () => {
  const { series, ids } = await story('Chapter 1: A\n\nArin met Boros.');
  modelClient.callModel = async (a) => {
    db.prepare('DELETE FROM series WHERE id = ?').run(series.id);
    return reply(`บทที่ 1: เอ\n\nอาริน${TERMS}`)(a);
  };
  assert.equal((await stream(`/chapters/${ids[0]}/translate/stream`)).at(-1).error, 'ยกเลิกการแปลแล้ว');
});

test('ข้อมูลผิดชนิดหรือยาวเกิน = 400 ไม่ใช่ 500', async () => {
  const { series, ids } = await story('Chapter 1: A\n\nOne.');
  const bad = [
    ['PUT', `/series/${series.id}`, { styleNote: { a: 1 } }],
    ['PUT', `/series/${series.id}`, { styleNote: 'x'.repeat(10_001) }],
    ['PUT', `/series/${series.id}`, { name: 'x'.repeat(201) }],
    ['POST', '/series', { name: 'ok', styleNote: 5 }],
    ['PUT', `/chapters/${ids[0]}`, { title: 'x'.repeat(201) }],
    ['POST', `/series/${series.id}/glossary`, { source: 'x'.repeat(101), target: 'ก' }],
    ['POST', `/series/${series.id}/glossary`, { source: 'x', target: 'ก', note: 'x'.repeat(2001) }],
  ];
  for (const [method, path, body] of bad) assert.equal((await call(method, path, body)).status, 400, `${method} ${path}`);
});

test('ชื่อตอนที่มี $& ไม่ถูกแทนผิด', async () => {
  const { ids } = await story('Chapter 1: A\n\nOne.');
  modelClient.callModel = reply('บท 1: ราคา $& แพง\n\nหนึ่ง');
  await stream(`/chapters/${ids[0]}/translate/stream`);
  assert.equal((await chapter(ids[0])).text.split('\n')[0], 'บทที่ 1: ราคา $& แพง');
});

test('ยกเลิกคิวพอดีกับที่รวดตอบกลับ: ตอนที่ไม่ผ่านไม่กลับเข้าคิว', async () => {
  const { series, ids } = await story('Chapter 1: A\n\nOne.', 'Chapter 2: B\n\nTwo.');
  let calls = 0;
  modelClient.callModel = async (a) => {
    calls += 1;
    if (calls === 1) await call('DELETE', `/series/${series.id}/queue`);
    return reply('<<<NMT_PART 1>>>\nบทที่ 1: เอ\n\nหนึ่ง')(a);
  };
  await call('POST', `/series/${series.id}/queue`, {});
  await queue.whenIdle();
  assert.deepEqual([calls, (await chapter(ids[1])).status], [1, 'draft']);
});

test('เริ่มแปลเองไม่ได้ขณะอยู่ในคิวหรือกำลังแปล', async () => {
  const { ids } = await story('Chapter 1: A\n\nOne.');
  for (const status of ['queued', 'translating']) {
    db.prepare('UPDATE chapters SET status = ? WHERE id = ?').run(status, ids[0]);
    const r = await call('POST', `/chapters/${ids[0]}/manual`);
    assert.equal(r.status, 409);
    assert.match(r.data.error, /คิว/);
  }
});

// ---------- รอบ 6 ----------
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { normalizeAvoid, parseImport } = require('../src/services/glossary');
const lib = (name) => import(pathToFileURL(path.join(__dirname, '../../client/src/lib', name)).href);

test('คำต้องห้ามยาวเกิน: ตัดทั้งคำ ไม่ตัดกลางคำ', async () => {
  const words = Array.from({ length: 40 }, (_, i) => `คาราวาน${i}`);
  const kept = normalizeAvoid(words.join(',')).split(', ');
  assert.ok(kept.length < 40 && kept.every((w) => words.includes(w)), kept.at(-1));
});

test('ส่งออกคลังศัพท์แล้วนำกลับเข้าได้ครบ (โน้ตหลายบรรทัด มี |)', async () => {
  const { glossaryText } = await lib('glossaryList.js');
  const entries = [
    { source: 'Sunny', target: 'ซันนี่', kind: 'character', note: 'บรรทัดหนึ่ง\nบรรทัดสอง | สาม', avoid: 'ซันนี' },
    { source: 'caravan', target: 'ขบวน', kind: 'term', note: '', avoid: '' },
  ];
  const back = parseImport(glossaryText('เรื่อง\nชื่อ', entries));
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.entries, [
    { source: 'Sunny', target: 'ซันนี่', kind: 'character', note: 'บรรทัดหนึ่ง บรรทัดสอง | สาม', avoid: 'ซันนี' },
    { source: 'caravan', target: 'ขบวน', kind: 'term', note: '' },
  ]);
  assert.equal(parseImport(`a = ${'ก'.repeat(101)}`).errors.length, 1);
});

test('ดึงลิงก์: หน้าตอนที่มีสคริปต์ captcha ไม่ถูกนับว่ากันบอท · หน้า captcha จริงยังบอก · รหัสอักษรเก่าอ่านถูก', async () => {
  const http = require('node:http');
  const { fetchPage } = require('../src/services/linkImport');
  const story = Array.from({ length: 60 }, () => '<p>The old hero walked into the caf\u00e9.</p>').join('');
  const site = http.createServer((req, res) => {
    if (req.url === '/wall') return res.end('<title>x</title><div class="g-recaptcha"></div>');
    if (req.url === '/latin') return res.writeHead(200, { 'content-type': 'text/html; charset=windows-1252' }).end(Buffer.from(story, 'latin1'));
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<script src="recaptcha.js"></script><body>${story}</body>`);
  });
  await new Promise((resolve) => site.listen(0, resolve));
  process.env.NMT_LINK_ALLOW_LOCAL = '1';
  const url = `http://127.0.0.1:${site.address().port}`;
  try {
    assert.match((await fetchPage(`${url}/ok`)).text, /café/);
    assert.match((await fetchPage(`${url}/latin`)).text, /café/);
    await assert.rejects(fetchPage(`${url}/wall`), { code: 'BLOCKED' });
  } finally {
    delete process.env.NMT_LINK_ALLOW_LOCAL;
    site.close();
  }
});

test('เพิ่มศัพท์จากหน้าเว็บ (onlyNew) ไม่ทับคำเดิม · API เดิมยังทับได้', async () => {
  const { series } = await story('Chapter 1: A\n\nOne.');
  const add = (body) => call('POST', `/series/${series.id}/glossary`, body);
  await add({ source: 'Echo', target: 'เสียงสะท้อน', kind: 'term', note: 'n' });
  assert.equal((await add({ source: 'Echo', target: 'เอคโค', kind: 'character', onlyNew: true })).status, 409);
  assert.equal((await call('GET', `/series/${series.id}/glossary`)).data[0].target, 'เสียงสะท้อน');
  assert.equal((await add({ source: 'Echo', target: 'เอคโค' })).status, 201);
});

test('จับศัพท์ในต้นฉบับ: หน้าเว็บตรงกับ server', async () => {
  const { termInSource } = await import(pathToFileURL(path.join(__dirname, '../../client/src/glossaryKinds.js')).href);
  const { isCaseSensitive, sourcePattern } = require('../src/services/glossary');
  const entries = [['Memory', 'term'], ['Echo', 'term'], ['Rain', 'character'], ['great', 'term'], ['Key', 'item'], ['Café', 'place'], ['夜', 'term'], ["Sunny's", 'character']].map(([source, kind]) => ({ source, kind }));
  const texts = ['Her Memories', 'Memorys', 'Echoes ran', 'echo', "Rain's cup", 'rain fell', 'Raining', 'Greatest', 'a great day', 'Keys', 'Keies', 'The Café', '夜空', 'Memory.', "Sunny's"];
  for (const e of entries) for (const text of texts) assert.equal(termInSource(e, text), sourcePattern(e.source, isCaseSensitive(e)).test(text), `${e.source} / ${text}`);
});
