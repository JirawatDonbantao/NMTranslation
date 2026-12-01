// Unit test ของ logic Glossary (ไม่แตะฐานข้อมูล ไม่เรียก Gemini)
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchEntries, buildGlossaryBlock, parseImport, findMissingTerms } = require('../src/services/glossary');

const entries = [
  { source: 'Spell', target: 'มนต์ฝันร้าย', kind: 'term', note: '' },
  { source: 'Nightmare Spell', target: 'มนต์ฝันร้าย', kind: 'term', note: '' },
  { source: 'Echo', target: 'เสียงสะท้อน', kind: 'term', note: '' },
  { source: 'Sunny', target: 'ซันนี่', kind: 'character', note: 'ผู้ชาย พูดสุภาพกับผู้ใหญ่' },
  { source: 'Aspect', target: 'แอสเปกต์', kind: 'term', note: '' },
];

test('เลือกเฉพาะศัพท์ที่อยู่ในบท และเรียงคำยาวก่อน', async () => {
  const result = matchEntries('Sunny heard about the Nightmare Spell.', entries).map((e) => e.source);
  assert.equal(result[0], 'Nightmare Spell');
  assert.deepEqual([...result].sort(), ['Nightmare Spell', 'Spell', 'Sunny']);
});

test('จับพหูพจน์ แต่ไม่จับคำที่แค่ขึ้นต้นเหมือนกัน', async () => {
  assert.equal(matchEntries('Two Echoes appeared.', entries).length, 1);
  assert.equal(matchEntries('The Aspects were rare.', entries).length, 1);
  assert.equal(matchEntries('An echoing hall.', entries).length, 0);
  assert.equal(matchEntries('Sunnyside', entries).length, 0);
});

test('บล็อก Glossary มีศัพท์ ประเภท โน้ต และโน้ตสไตล์', async () => {
  const block = buildGlossaryBlock([entries[3]], 'ผู้เล่าประชดประชัน');
  assert.match(block, /SERIES STYLE NOTE \(follow it\): ผู้เล่าประชดประชัน/);
  assert.match(block, /- Sunny → ซันนี่ \[ตัวละคร\] — ผู้ชาย พูดสุภาพกับผู้ใหญ่/);
  assert.equal(buildGlossaryBlock([], ''), '');
});

test('นำเข้าหลายบรรทัด: ประเภทไทย/อังกฤษ โน้ต คอมเมนต์ และบรรทัดผิด', async () => {
  const { entries: parsed, errors } = parseImport(
    [
      '# Shadow Slave',
      'Nightmare Spell = มนต์ฝันร้าย',
      'Sunny = ซันนี่ | ตัวละคร | ผู้ชาย | ใช้ ผม/ครับ',
      'Dream Realm = โลกแห่งความฝัน | place',
      '',
      'บรรทัดผิด',
      'Echo =  ',
    ].join('\n')
  );
  assert.deepEqual(parsed, [
    { source: 'Nightmare Spell', target: 'มนต์ฝันร้าย', kind: 'term', note: '' },
    { source: 'Sunny', target: 'ซันนี่', kind: 'character', note: 'ผู้ชาย | ใช้ ผม/ครับ' },
    { source: 'Dream Realm', target: 'โลกแห่งความฝัน', kind: 'place', note: '' },
  ]);
  assert.deepEqual(errors.map((e) => e.line), [6, 7]);
});

test('หาศัพท์ที่ Gemini ไม่ได้ใช้ตาม Glossary', async () => {
  const used = [entries[1], entries[4]];
  assert.deepEqual(findMissingTerms('มนต์ฝันร้ายเริ่มทำงาน แง่มุมของเขา', used), [
    { source: 'Aspect', target: 'แอสเปกต์' },
  ]);
});

test('ชื่อตัวละครเทียบแบบตรงตัวพิมพ์ (Rain ≠ rain)', async () => {
  const rain = [{ source: 'Rain', target: 'เรน', kind: 'character', note: '' }];
  assert.equal(matchEntries('It started to rain.', rain).length, 0);
  assert.equal(matchEntries('His sister Rain smiled.', rain).length, 1);
});

test('พหูพจน์: แปลง Memories/Echoes/Gateways เป็นเอกพจน์ และ Memory จับ "Memories" ในบทได้', async () => {
  const { singularize } = require('../src/services/glossary');
  const text = 'He held two Memories. One Gateway stood near many Gateways. Echoes followed.';
  assert.equal(singularize('Memories', text), 'Memory');
  assert.equal(singularize('Echoes', text), 'Echo');
  assert.equal(singularize('Gateways', text), 'Gateway');
  assert.equal(singularize('Soul Shards', 'a Soul Shard'), 'Soul Shard');
  assert.equal(singularize('Atlas', 'Atlas'), 'Atlas');
  assert.equal(singularize('Sunless', 'Sunless'), 'Sunless');
  assert.equal(matchEntries('He held two Memories.', [{ source: 'Memory', target: 'ความทรงจำ', kind: 'item' }]).length, 1);
});

test('ศัพท์ที่มีตัวพิมพ์ใหญ่ ไม่บังคับคำธรรมดาตัวเล็ก (Great Tyrant ≠ a great idea)', async () => {
  const ranks = [
    { source: 'Great', target: 'ยิ่งใหญ่', kind: 'term', note: '' },
    { source: 'Echo', target: 'เสียงสะท้อน', kind: 'term', note: '' },
  ];
  assert.equal(matchEntries('That was a great idea, and the echo faded.', ranks).length, 0);
  assert.deepEqual(matchEntries('A Great Tyrant summoned an Echo.', ranks).map((e) => e.source).sort(), ['Echo', 'Great']);
  // ศัพท์ที่ผู้ใช้จดเป็นตัวเล็ก ยังจับได้ทุกรูปแบบ
  assert.equal(matchEntries('The Sword Saint drew.', [{ source: 'sword saint', target: 'นักบุญดาบ', kind: 'term' }]).length, 1);
});

test('บล็อก Glossary บอกให้ใช้ศัพท์เฉพาะตอนเป็นคำในโลกนิยาย', async () => {
  assert.match(buildGlossaryBlock([entries[0]], ''), /ordinary lowercase uses/);
});

// ---------- เฟส 3: คำต้องห้าม ----------
const { parseAvoid, normalizeAvoid, findAvoidHits } = require('../src/services/glossary');

test('คำต้องห้าม: แยกด้วย , ตัดซ้ำ · prompt มี never write เฉพาะศัพท์ที่ตั้งไว้', async () => {
  assert.deepEqual(parseAvoid(' คาราวาน, ,กองคาราวาน，คาราวาน '), ['คาราวาน', 'กองคาราวาน']);
  assert.equal(normalizeAvoid('a,b\nc'), 'a, b, c');
  assert.deepEqual(parseAvoid(undefined), []);
  const block = buildGlossaryBlock([
    { source: 'caravan', target: 'ขบวนทาส', kind: 'term', note: '', avoid: 'คาราวาน' },
    { source: 'Echo', target: 'เสียงสะท้อน', kind: 'term', note: '', avoid: '' },
  ]);
  assert.match(block, /caravan → ขบวนทาส \[[^\]]+\] \(never write: คาราวาน\)/);
  assert.doesNotMatch(block, /Echo[^\n]*never write/);
});

test('หาคำต้องห้ามในคำแปล นับจำนวนครั้ง', async () => {
  const hits = findAvoidHits('คาราวานเดินไป คาราวานหยุด รถม้า', [
    { source: 'caravan', target: 'ขบวนทาส', avoid: 'คาราวาน' },
    { source: 'wagon', target: 'เกวียน', avoid: 'รถม้า, วากอน' },
  ]);
  assert.deepEqual(hits.map((h) => [h.source, h.word, h.count]), [['caravan', 'คาราวาน', 2], ['wagon', 'รถม้า', 1]]);
  assert.deepEqual(findAvoidHits('', [{ avoid: 'x' }]), []);
});

test('นำเข้า: ช่อง ห้ามใช้: อยู่ตรงไหนก็ได้หลัง target', async () => {
  const { entries, errors } = parseImport('monster = อสูร | ห้ามใช้: อสุรกาย, สัตว์ประหลาด\nwagon = เกวียน | term | ล้อไม้ | ห้ามใช้: รถม้า');
  assert.deepEqual(errors, []);
  assert.equal(entries[0].avoid, 'อสุรกาย, สัตว์ประหลาด');
  assert.equal(entries[1].avoid, 'รถม้า');
  assert.equal(entries[1].note, 'ล้อไม้');
});
