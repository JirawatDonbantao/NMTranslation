// จุดที่ต้องตรวจ + ตำแหน่ง (ย่อหน้า + ช่วงตัวอักษร) ให้หน้าเว็บเลื่อนไปและระบายสีคำได้ · 0 คำขอ ไม่เก็บลงฐานข้อมูล
// ตัวตรวจเดิมนับทั้งบทอย่างเดียว ผู้ใช้หาไม่เจอ (25 พ.ย. 2026 บท 29 “ทั้้ง”)
const { splitParagraphs } = require('./paragraphs');
const { STYLE_RULES, TYPO_RULES, findStyleMatches } = require('./styleCheck');
const { findLeftoverMatches, isThoughtSource } = require('./postprocess');
const { parseAvoid, sourcePattern } = require('../services/glossary');

const MAX_PLACES = 50; // ต่อเรื่องที่เตือน
const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
const SPEECH = /“[^”]*”|‘[^’]*’/g;

// ช่วงของคำไทยทั้งคำที่คร่อมจุดผิด (ระบายแค่วรรณยุกต์ = ตัวอักษรแยกจากกัน)
function wordAround(text, start, end) {
  let from = start;
  let to = end;
  for (const { segment, index, isWordLike } of segmenter.segment(text)) {
    const stop = index + segment.length;
    if (!isWordLike || stop <= start || index >= end) continue;
    from = Math.min(from, index);
    to = Math.max(to, stop);
  }
  return [from, to];
}

// บอกให้ชัดว่าผิดยังไง
function typoTitle(hint, match) {
  if (hint !== 'สระหรือวรรณยุกต์ลอย') return hint;
  if (/[่-๋]{2}/.test(match)) return 'วรรณยุกต์ซ้ำ';
  if (/[ิ-ื]{2}/.test(match)) return 'สระซ้ำ';
  return hint;
}

function occurrences(text, word) {
  const list = [];
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) list.push([at, at + word.length]);
  return list;
}

// 17 ธ.ค. 2026: คำต้นฉบับเดียวที่มีคำไทยสองแบบ (Saint = นักบุญ ระดับ / เซนต์ ชื่อเล่นของนักบุญหิน)
// เกิดเมื่อผู้ใช้กรอกคำไทยให้ชื่อเรียกอื่นเอง และมีศัพท์อื่นสะกดเหมือนกันแต่คำไทยต่างกัน · ไม่กรอก = ไม่มี
function senseWords(entries) {
  const list = [];
  for (const entry of entries) {
    if (entry.kind !== 'character') continue;
    for (const alias of entry.profile?.aliases ?? []) {
      if (!alias.target) continue;
      const name = alias.name.toLowerCase();
      const others = entries.filter((e) => e !== entry && e.source.toLowerCase() === name && e.target && e.target !== alias.target);
      if (others.length) list.push({ name: alias.name, thai: [...others.map((e) => e.target), alias.target] });
    }
  }
  return list;
}

// ต้นฉบับมีคำนี้เดี่ยวๆ ไหม (ไม่นับที่เป็นส่วนของชื่อยาวกว่าที่รู้จัก เช่น Stone Saint)
function sourceHas(source, name, entries) {
  const lower = name.toLowerCase();
  const longer = entries
    .flatMap((e) => [e.source, ...(e.profile?.aliases ?? []).map((a) => a.name)])
    .filter((n) => n.length > name.length && n.toLowerCase().includes(lower));
  let rest = source;
  for (const n of longer) rest = rest.replace(new RegExp(sourcePattern(n).source, 'gi'), ' ');
  return sourcePattern(name, true).test(rest);
}

// text = คำแปลเต็ม · skip = เลขย่อหน้าที่ยังไม่แปล (แปลเอง) · entries = ศัพท์ ณ บทนี้ · pronounHits = ผลจากตัวตรวจสรรพนาม
// คืน [{ key, kind, title, hint, count, places: [{ index, start, end, text }], quiet? }] · start/end นับในข้อความย่อหน้าที่ตัดช่องว่างหัวท้ายแล้ว
// styleRules = สำนวนที่ใช้ของเรื่อง (ไม่ส่ง = ชุดของระบบ) · source = ต้นฉบับ (เทียบเครื่องหมายความคิด)
function findIssues(text, { skip = [], entries = [], pronounHits = [], styleRules = STYLE_RULES, source = '' } = {}) {
  if (!text) return [];
  const skipped = new Set(skip);
  const paragraphs = splitParagraphs(text).map((p, index) => ({ index, text: p.text.trim() })).filter((p) => !skipped.has(p.index));
  const issues = new Map();
  const targets = entries.map((e) => e.target); // คำแปลที่คลังศัพท์สั่งให้ใช้ ห้ามเตือนเป็นสำนวน
  const add = (kind, id, title, hint, place) => {
    const key = `${kind}:${id}`;
    if (!issues.has(key)) issues.set(key, { key, kind, title, hint, count: 0, places: [], ...(kind === 'style' ? { word: id } : {}) });
    const issue = issues.get(key);
    issue.count += 1;
    if (issue.places.length < MAX_PLACES) issue.places.push(place);
  };

  for (const p of paragraphs) {
    const place = (start, end) => ({ index: p.index, start, end, text: p.text.slice(start, end) });
    for (const { re, hint } of TYPO_RULES) {
      for (const m of p.text.matchAll(re)) {
        const title = typoTitle(hint, m[0]);
        add('typo', title, title, '', place(...wordAround(p.text, m.index, m.index + m[0].length)));
      }
    }
    for (const entry of entries) {
      for (const word of parseAvoid(entry.avoid)) {
        for (const [start, end] of occurrences(p.text, word)) add('avoid', `${entry.source}:${word}`, `ใช้คำต้องห้าม “${word}”`, `คลังศัพท์ให้ใช้ “${entry.target}” (${entry.source})`, place(start, end));
      }
    }
    for (const m of findLeftoverMatches(p.text)) add('leftover', `${m.type}:${m.text}`, `คำหลุด (${m.type}) “${m.text}”`, '', place(m.start, m.end));
    const avoided = entries.flatMap((e) => parseAvoid(e.avoid).flatMap((w) => occurrences(p.text, w)));
    for (const rule of styleRules) {
      for (const [start, end] of findStyleMatches(p.text, rule, targets)) {
        if (avoided.some(([a, b]) => start < b && end > a)) continue; // เตือนเป็นคำห้ามใช้แล้ว ไม่เตือนซ้ำ
        add('style', rule.word, `สำนวนแปล “${rule.word}”`, rule.hint, place(start, end));
      }
    }
  }
  // สำนวน: เตือนเมื่อใช้เกินเกณฑ์ของทั้งบทเท่านั้น
  for (const { word, max } of styleRules) if (issues.get(`style:${word}`)?.count <= max) issues.delete(`style:${word}`);

  const byIndex = new Map(paragraphs.map((p) => [p.index, p]));
  for (const hit of pronounHits) {
    const p = byIndex.get(hit.index);
    if (!p) continue;
    const title = `${hit.name ? `${hit.name}อาจพูด` : 'มีคำว่า'} “${hit.word}”`;
    // ระบายเฉพาะในคำพูด · คำที่ปนกัน ("คุณ / นาย") ระบายทุกคำ
    const words = hit.word.split(' / ');
    const found = [];
    for (const quote of p.text.matchAll(SPEECH)) {
      for (const s of segmenter.segment(quote[0])) if (words.includes(s.segment)) found.push([quote.index + s.index, quote.index + s.index + s.segment.length]);
      for (const word of words.filter((w) => w.startsWith('พวก'))) for (const [a, b] of occurrences(quote[0], word)) found.push([quote.index + a, quote.index + b]);
    }
    const unique = found.filter(([a, b], i) => found.findIndex(([c, d]) => c === a && d === b) === i).sort((x, y) => x[0] - y[0]);
    if (!unique.length) add('pronoun', `${hit.index}:${hit.name}:${hit.word}`, title, hit.expected, { index: p.index, start: 0, end: 0, text: hit.word });
    for (const [start, end] of unique) add('pronoun', `${hit.index}:${hit.name}:${hit.word}`, title, hit.expected, { index: p.index, start, end, text: p.text.slice(start, end) });
  }

  // ความคิดในใจ: ต้นฉบับเป็น '…' แต่คำแปลไม่ใช่ ‘…’ (ดอกจัน / “บทพูด” / ' ตรง) · ดอกจันที่ต้นฉบับไม่มี
  const sourceParagraphs = source ? splitParagraphs(source).map((p) => p.text.trim()) : [];
  const aligned = sourceParagraphs.length === splitParagraphs(text).length;
  for (const p of paragraphs) {
    const src = aligned ? sourceParagraphs[p.index] : null;
    const wrongThought = src && isThoughtSource(src) && !/^‘[^\n]*’$/.test(p.text);
    const strayStar = src !== null && /\*/.test(p.text) && !/\*/.test(src ?? '');
    if (wrongThought || strayStar) {
      add('typo', 'thought', 'เครื่องหมายความคิดผิด', 'ความคิดในใจใช้ ‘…’ (ไม่ใช่ *…* หรือ “…”)', { index: p.index, start: 0, end: Math.min(p.text.length, 40), text: p.text.slice(0, 40) });
    }
  }

  // คำเดียวสองความหมาย: นับแต่ละคำไทยในบทนี้ + ปุ่มสลับทีละจุด (swap) · คำไทยที่เป็นส่วนของคำไทยยาวกว่า (นักบุญหิน) ไม่นับ
  if (source) {
    const allThai = entries.flatMap((e) => [e.target, ...(e.profile?.aliases ?? []).map((a) => a.target)]).filter(Boolean);
    for (const { name, thai } of senseWords(entries)) {
      if (!sourceHas(source, name, entries)) continue;
      const counts = thai.map(() => 0);
      const places = [];
      for (const p of paragraphs) {
        thai.forEach((word, k) => {
          const longer = allThai.filter((t) => t.length > word.length && t.includes(word)).flatMap((t) => occurrences(p.text, t));
          for (const [start, end] of occurrences(p.text, word)) {
            if (longer.some(([a, b]) => start >= a && end <= b)) continue;
            counts[k] += 1;
            places.push({ index: p.index, start, end, text: word, swap: thai[(k + 1) % thai.length] });
          }
        });
      }
      places.sort((a, b) => a.index - b.index || a.start - b.start);
      const title = `${name} ในบทนี้: ${thai.map((w, k) => `${w} ${counts[k]} จุด`).join(' · ')}`;
      const hint = `คำ ${name} ในต้นฉบับมีได้หลายความหมาย ดูว่าแต่ละจุดหมายถึงอะไร แล้วกดสลับเฉพาะจุดที่ผิด`;
      if (!places.length) continue;
      // มีแค่แบบเดียวในบทนี้ = quiet: ไม่ใช่คำเตือน แค่มีปุ่มให้สลับ · ส่งครบทุกจุด (ปุ่มเปลี่ยนทั้งบทใช้)
      const quiet = counts.filter((c) => c > 0).length < 2;
      issues.set(`sense:${name}`, { key: `sense:${name}`, kind: 'sense', title, hint, count: places.length, places, ...(quiet && { quiet }) });
    }
  }

  const ORDER = { typo: 0, avoid: 1, leftover: 2, pronoun: 3, sense: 4, style: 5 };
  return [...issues.values()].sort((a, b) => Number(a.quiet ?? false) - Number(b.quiet ?? false) || ORDER[a.kind] - ORDER[b.kind] || a.places[0].index - b.places[0].index);
}

module.exports = { findIssues };
