// แปลงฟอนต์ .woff2 ของหน้าเว็บเป็น .ttf สำหรับทำ PDF (fontkit ฝัง woff2 ที่มี glyph ประกอบไม่ได้) · ใช้ครั้งเดียวเมื่อเปลี่ยนฟอนต์
// รัน: node scripts/woff2-to-ttf.js <เข้า.woff2> <ออก.ttf>
const fs = require('fs');
const fontkit = require('fontkit');

const [input, output] = process.argv.slice(2);
const font = fontkit.create(fs.readFileSync(input));
const encoder = font.createSubset().glyphEncoder;

const glyphs = [];
const loca = [0];
const hmtx = Buffer.alloc(font.numGlyphs * 4);
let size = 0;
for (let id = 0; id < font.numGlyphs; id++) {
  const glyph = font.getGlyph(id);
  const { path } = glyph; // glyph ประกอบถูกรวมเป็นเส้นเดียว
  const data = path.commands.length ? Buffer.from(encoder.encodeSimple(path)) : Buffer.alloc(0);
  const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
  glyphs.push(padded);
  size += padded.length;
  loca.push(size);
  hmtx.writeUInt16BE(Math.round(glyph.advanceWidth), id * 4);
  hmtx.writeInt16BE(path.commands.length ? Math.round(path.cbox.minX) : 0, id * 4 + 2);
}
const raw = (tag) => {
  const stream = font._getTableStream(tag);
  return stream ? Buffer.from(stream.readBuffer(font.directory.tables[tag].length)) : null;
};
const tables = {};
for (const tag of ['GDEF', 'GPOS', 'GSUB', 'OS/2', 'cmap', 'head', 'hhea', 'maxp', 'name', 'post']) {
  const data = raw(tag);
  if (data) tables[tag] = data;
}
tables.glyf = Buffer.concat(glyphs);
tables.loca = Buffer.alloc(loca.length * 4);
loca.forEach((offset, i) => tables.loca.writeUInt32BE(offset, i * 4));
tables.hmtx = hmtx;
tables.head.writeInt16BE(1, 50); // loca แบบยาว
tables.hhea.writeUInt16BE(font.numGlyphs, 34);

const checksum = (data) => {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum = (sum + (((data[i] << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0)) >>> 0)) >>> 0;
  }
  return sum;
};
const tags = Object.keys(tables).sort();
const power = 2 ** Math.floor(Math.log2(tags.length));
const header = Buffer.alloc(12 + tags.length * 16);
header.writeUInt32BE(0x00010000, 0);
header.writeUInt16BE(tags.length, 4);
header.writeUInt16BE(power * 16, 6);
header.writeUInt16BE(Math.log2(power), 8);
header.writeUInt16BE((tags.length - power) * 16, 10);
let at = header.length;
const body = [];
tables.head.writeUInt32BE(0, 8);
tags.forEach((tag, i) => {
  const data = tables[tag];
  const entry = 12 + i * 16;
  header.write(tag, entry, 'latin1');
  header.writeUInt32BE(checksum(data), entry + 4);
  header.writeUInt32BE(at, entry + 8);
  header.writeUInt32BE(data.length, entry + 12);
  const pad = Buffer.alloc((4 - (data.length % 4)) % 4);
  body.push(data, pad);
  at += data.length + pad.length;
});
const total = (0xb1b0afba - checksum(Buffer.concat([header, ...body]))) >>> 0;
tables.head.writeUInt32BE(total, 8);
fs.writeFileSync(output, Buffer.concat([header, ...body]));
console.log(output, at, 'ไบต์', font.numGlyphs, 'glyph');
