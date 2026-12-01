// ศัพท์คำหนึ่งเจอในบทที่แปลแล้วกี่บท + ประโยคแรกที่เจอ (0 คำขอ · กันสปอยล์: ไม่ดูตอนที่ยังไม่แปล)
const chapterRepo = require('../db/chapterRepo');
const { parseHeading } = require('../utils/chapterTitle');
const { isCaseSensitive, sourcePattern } = require('./glossary');

const BEFORE = 70;
const AFTER = 130;

function excerptOf(line, at) {
  // ตัดที่ช่องว่าง ไม่ตัดกลางคำ
  const from = Math.max(0, at - BEFORE);
  const start = from && line.lastIndexOf(' ', from) !== -1 ? line.lastIndexOf(' ', from) + 1 : 0;
  const to = line.indexOf(' ', at + AFTER);
  const end = to === -1 ? line.length : to;
  return `${start > 0 ? '…' : ''}${line.slice(start, end).trim()}${end < line.length ? '…' : ''}`;
}

async function termUsage(entry) {
  const pattern = sourcePattern(entry.source, isCaseSensitive(entry));
  const chapters = await chapterRepo.listTranslatedSources(entry.seriesId);
  let count = 0;
  let first = null;
  for (const chapter of chapters) {
    if (!pattern.test(chapter.sourceText)) continue;
    count += 1;
    if (first) continue;
    const lines = chapter.sourceText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // ประโยคในเนื้อเรื่องก่อน ถ้ามีแค่ในชื่อตอนจึงใช้ชื่อตอน
    const body = lines.length && parseHeading(lines[0]) ? lines.slice(1) : lines;
    const line = body.find((l) => pattern.test(l)) ?? lines.find((l) => pattern.test(l)) ?? '';
    first = { chapterId: chapter.id, number: chapter.number, excerpt: line ? excerptOf(line, pattern.exec(line).index) : '' };
  }
  return { count, translated: chapters.length, first };
}

module.exports = { termUsage };
