// ตัวอ่านไฟล์ของหน้าเพิ่มตอน (client/src/lib/importFiles.js): docx / odt / epub / html / zip ไม่ใช้ไลบรารี
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const lib = import(pathToFileURL(path.join(__dirname, '../../client/src/lib/importFiles.js')).href);

// สร้าง zip จริงแบบเล็กที่สุด · store = ไม่บีบ · flags 1 = ใส่รหัส
function zip(files, { store = false, flags = 0 } = {}) {
  const locals = [];
  const central = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const data = store ? raw : zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(store ? 0 : 8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(at, 42);
    locals.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    at += 30 + nameBytes.length + data.length;
  }
  const end = Buffer.alloc(22);
  const dir = Buffer.concat(central);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, dir, end]);
}
const file = (name, content) => new File([content], name);
const read = async (...files) => (await lib).readImportFiles(files);
const DOC = '<w:document><w:body><w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>Chapter 1: A &amp; B</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">“Hello </w:t></w:r><w:r><w:t>there.”</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p><w:p><w:r><w:t>One</w:t><w:br/><w:t>Two</w:t></w:r></w:p></w:body></w:document>';

test('docx: ย่อหน้า ข้อความต่อกันข้าม run ขึ้นบรรทัด ไม่เอาข้อความที่ลบ', async () => {
  const r = await read(file('Chapter 1.docx', zip({ 'word/document.xml': DOC })));
  assert.deepEqual(r.problems, []);
  assert.equal(r.items[0].text, 'Chapter 1: A & B\n\n“Hello there.”\n\nOne\nTwo');
  assert.equal(r.items[0].name, 'Chapter 1.docx');
});

test('odt และ html: ได้ย่อหน้า ไม่เอาสคริปต์/เมนู/โน้ต แปลง entity', async () => {
  const odt = '<o><office:body><office:text><text:h>Chapter 2</text:h><text:p>A<text:s/>b<text:note>x</text:note></text:p></office:text></office:body></o>';
  const html = '<html><head><title>T</title></head><body><nav>Menu</nav><script>if (a < b) {}</script><h1>Chapter 3</h1><p>Line\n one&mdash;&#8220;hi&#x201D;</p><p>a<br/>b &lt;3</p></body></html>';
  const r = await read(file('2.odt', zip({ 'content.xml': odt }, { store: true })), file('3.html', html));
  assert.deepEqual(r.items.map((i) => i.text), ['Chapter 2\n\nA b', 'Chapter 3\n\nLine one—“hi”\n\na\nb <3']);
});

const epub = (extra = {}) =>
  zip({
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="x"/></rootfiles></container>',
    'OEBPS/book.opf':
      '<package><manifest><item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="b" href="text/c%202.xhtml" media-type="application/xhtml+xml"/><item media-type="application/xhtml+xml" href="text/0001.xhtml" id="a"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="cover"/><itemref idref="n"/><itemref idref="a"/><itemref idref="b"/></spine></package>',
    'OEBPS/nav.xhtml': '<p>Contents</p>',
    'OEBPS/cover.xhtml': '<html><body><img src="x.jpg"/></body></html>',
    'OEBPS/text/0001.xhtml': '<html><head><title/></head><body><h1>Chapter 1</h1><h2>The Cave</h2><p>It was dark.</p></body></html>',
    'OEBPS/text/c 2.xhtml': '<html><body><h1>Chapter 2: Out</h1><p>It was light.</p></body></html>',
    ...extra,
  });

test('epub: เรียงตาม spine ข้ามปก/สารบัญ ชื่อจากหัวข้อ · แยกเป็นตอนได้เลขถูก', async () => {
  const r = await read(file('book.epub', epub()));
  assert.deepEqual(r.items.map((i) => i.name), ['Chapter 1 The Cave', 'Chapter 2: Out']);
  const { splitItems } = require('../src/utils/chapters');
  const chapters = splitItems(r.items);
  assert.deepEqual(chapters.map((c) => c.number), [1, 2]);
  assert.equal(chapters[0].title, 'Chapter 1: The Cave');
  assert.ok(chapters[0].text.includes('It was dark.'));
});

test('epub ล็อก DRM / zip ใส่รหัส / ไฟล์เสีย / ชนิดที่ไม่รองรับ → บอกเหตุผล ไม่ล้มทั้งชุด', async () => {
  const locked = epub({ 'META-INF/encryption.xml': '<e><CipherReference URI="OEBPS/text/0001.xhtml"/></e>' });
  const r = await read(
    file('drm.epub', locked),
    file('pass.zip', zip({ 'a.txt': 'hi there' }, { flags: 1 })),
    file('broken.docx', 'not a zip'),
    file('cut.zip', zip({ 'a.txt': 'hello' }).subarray(5)),
    file('novel.pdf', '%PDF'),
    file('old.doc', 'x'),
    file('a.exe', 'x'),
    file('empty.txt', '  \n'),
    file('empty.zip', zip({ 'pic.jpg': 'x' })),
    file('ok.txt', 'Fine.')
  );
  assert.deepEqual(r.items.map((i) => i.label), ['ok.txt']);
  const why = Object.fromEntries(r.problems.map((p) => [p.file, p.reason]));
  assert.match(why['drm.epub'], /DRM/);
  assert.match(why['pass.zip › a.txt'], /รหัสผ่าน/);
  assert.ok(why['broken.docx'] && why['a.exe'] && why['empty.txt'] && why['empty.zip']);
  assert.match(why['novel.pdf'], /PDF/);
  assert.match(why['old.doc'], /\.docx/);
  assert.ok(r.problems.some((p) => p.file.startsWith('cut.zip')));
});

test('zip: เรียงชื่อแบบตัวเลข ข้ามขยะ ชื่อซ้ำคนละโฟลเดอร์ไม่ทับกัน มี docx ข้างในได้ ไฟล์ข้างในเสียไม่ล้มทั้ง zip', async () => {
  const r = await read(
    file(
      'all.zip',
      zip({
        'v/Chapter 10.txt': 'Ten.',
        'v/Chapter 2.txt': 'Two.',
        'w/Chapter 2.txt': 'Two again.',
        '__MACOSX/v/._Chapter 2.txt': 'junk',
        'v/.DS_Store': 'junk',
        'v/Chapter 3.docx': zip({ 'word/document.xml': DOC }),
        'v/bad.docx': 'x',
        'v/pic.png': 'x',
      })
    )
  );
  assert.deepEqual(r.items.map((i) => i.name), ['Chapter 2.txt', 'Chapter 3.docx', 'Chapter 10.txt', 'Chapter 2.txt']);
  assert.equal(new Set(r.items.map((i) => i.id)).size, 4);
  assert.deepEqual(r.problems.map((p) => p.file), ['all.zip › bad.docx']);
});

test('กัน zip bomb: แตกแล้วใหญ่เกินเพดานหยุดทันที', async () => {
  const { openZip } = await lib;
  const bomb = new Uint8Array(zip({ 'a.txt': Buffer.alloc(3_000_000) }));
  await assert.rejects(openZip(bomb, { left: 100_000 }).read('a.txt'), /ใหญ่เกินไป/);
});

test('ตัวอักษร: UTF-16 และ windows-1252 อ่านถูก · ไฟล์ไบนารีไม่รับ', async () => {
  const r = await read(
    file('u.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('“Hi”', 'utf16le')])),
    file('w.txt', Buffer.from([0x93, 0x48, 0x69, 0x94])),
    file('b.txt', Buffer.from([0x41, 0, 0x42]))
  );
  assert.deepEqual(r.items.map((i) => i.text), ['“Hi”', '“Hi”']);
  assert.equal(r.problems[0].file, 'b.txt');
});

test('ทั้งเล่มไฟล์เดียวยาวเกินเพดาน → ตัดที่หัวตอน ไม่หายสักตัวอักษร · ไม่มีหัวตอน = บอกให้แบ่ง', async () => {
  const { splitLong } = await lib;
  const text = Array.from({ length: 30 }, (_, i) => `Chapter ${i + 1}: X\n${'word '.repeat(40)}`).join('\n');
  const parts = splitLong({ id: 'a', label: 'a', name: 'a', text }, 1000);
  assert.ok(parts.length > 1 && parts.every((p) => p.text.length <= 1000 && p.text.startsWith('Chapter ')));
  assert.equal(parts.map((p) => p.text).join('\n'), text);
  assert.throws(() => splitLong({ id: 'a', label: 'a', name: 'a', text: 'x'.repeat(2000) }, 1000), /หัวตอน/);
});
