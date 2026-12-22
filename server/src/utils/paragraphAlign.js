// จับคู่ย่อหน้าต้นฉบับ ↔ คำแปล เมื่อ AI ตกหล่น/รวม/แตก/เติมย่อหน้า (2 ธ.ค. 2026)
// เดิมนับจำนวนอย่างเดียว: ไม่เท่า = ไม่แสดงต้นฉบับเลย และไม่รู้ว่าผิดตรงไหน (ผู้ใช้ต้องกดแปลใหม่ทั้งบท)
// วิธี: หาเส้นทางจับคู่ที่ "แปลกน้อยที่สุด" (dynamic programming แบบเดียวกับการจับคู่ประโยคของงานแปลหลายภาษา)
//   ทางเดินแต่ละก้าว: 1:1 ปกติ · 1:0 AI ตกหล่น · 0:1 AI เติมเอง · 2:1 AI รวมสองย่อหน้า · 1:2 AI แตกเป็นสอง
//   ความแปลกของคู่ดูจาก: ความยาวเทียบกับอัตราส่วนไทย/อังกฤษของบทนี้, บทพูด (มีเครื่องหมายคำพูด), ?, !, ตัวเลข, [ข้อความระบบ], เส้นคั่น
// เป็นการเดาจากเบาะแส ไม่ใช่ความจริงแน่นอน → หน้าเว็บต้องบอกว่า "น่าจะ" และให้ผู้ใช้ตัดสิน ไม่แก้เองเงียบๆ
const { splitParagraphs } = require('./paragraphs');

// ค่าน้ำหนักปรับจากการวัดกับบทจริง 156 บทที่ทำให้เสียเอง (2 ธ.ค. 2026: scratchpad align-eval.js)
// "ตกหล่น" กับ "รวมย่อหน้า" แยกกันยากโดยธรรมชาติ (ดูจากความยาวกับเครื่องหมายเท่านั้น) → เลือกค่าที่ตกหล่นแม่นก่อน เพราะเจอบ่อยกว่า
const COST = {
  drop: 3.0, // ต้นฉบับย่อหน้าหนึ่งไม่มีคำแปล
  extra: 4.2, // คำแปลบรรทัดหนึ่งไม่มีต้นฉบับ
  merge: 3.5, // บวกเพิ่มจากความแปลกของคู่ (รวม 2 → 1)
  split: 3.5,
  length: 3.5, // น้ำหนักของความยาวที่ไม่สมกัน
};

const OPEN_QUOTE = /^[\s([{]*["“'‘«]/;
const CLOSE_QUOTE = /["”'’»][\s)\]}]*$/;
const SEPARATOR = /^\s*(?:[-–—_*=~•·#]\s*){3,}$/;
const BRACKET = /^\s*[[【]/;
const DIGITS = /\d+/g;
// บรรทัดจบ/ยังมีต่อ ที่ AI ชอบเติม: ไม่ใช่ครึ่งหนึ่งของย่อหน้าที่ถูกแตก
const MARKER = /^\s*[([【]?\s*(?:จบ(?:ตอน|บท)?|the\s+end|end|ต่อ(?:ตอนหน้า)?|มีต่อ|ยังมีต่อ|to\s+be\s+continued)\s*[)\]】]?\s*[.!…]*$/i;

// ข้อมูลสรุปของย่อหน้าหนึ่ง (คำนวณครั้งเดียว)
function features(text) {
  const t = text.trim();
  return {
    length: t.length,
    quote: OPEN_QUOTE.test(t) || CLOSE_QUOTE.test(t),
    question: t.includes('?'),
    exclaim: t.includes('!'),
    bracket: BRACKET.test(t),
    separator: SEPARATOR.test(t),
    marker: MARKER.test(t),
    digits: new Set(t.match(DIGITS) ?? []),
  };
}

function joinFeatures(a, b) {
  return {
    length: a.length + b.length + 1,
    quote: a.quote || b.quote,
    question: a.question || b.question,
    exclaim: a.exclaim || b.exclaim,
    bracket: a.bracket || b.bracket,
    separator: false,
    marker: a.marker || b.marker,
    digits: new Set([...a.digits, ...b.digits]),
  };
}

// ความแปลกของการจับคู่ต้นฉบับ s กับคำแปล t · ratio = ความยาวไทย/อังกฤษโดยรวมของบทนี้
function pairCost(s, t, ratio) {
  let cost = Math.abs(Math.log((t.length + 12) / (s.length * ratio + 12))) * COST.length;
  if (s.separator !== t.separator) cost += 3;
  if (s.marker !== t.marker) cost += 3;
  if (s.bracket !== t.bracket) cost += 1.6;
  if (s.quote !== t.quote) cost += 1.4;
  if (s.question !== t.question) cost += 0.9;
  if (s.exclaim !== t.exclaim) cost += 0.4;
  for (const d of s.digits) if (!t.digits.has(d)) cost += 0.8;
  return cost;
}

// ตารางความแปลกน้อยสุด: cost[i][j] = จับคู่ S[0..i) กับ T[0..j) · step = ก้าวสุดท้ายของทางที่ดีที่สุด
function bestPaths(fs, ft, ratio) {
  const n = fs.length;
  const m = ft.length;
  const INF = Number.POSITIVE_INFINITY;
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(INF));
  const step = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const here = cost[i][j];
      if (here === INF) continue;
      const relax = (ni, nj, add, kind) => {
        if (ni > n || nj > m) return;
        const next = here + add;
        if (next < cost[ni][nj]) {
          cost[ni][nj] = next;
          step[ni][nj] = { kind, from: [i, j] };
        }
      };
      if (i < n && j < m) relax(i + 1, j + 1, pairCost(fs[i], ft[j], ratio), 'ok');
      if (i < n) relax(i + 1, j, COST.drop, 'missing');
      if (j < m) relax(i, j + 1, COST.extra, 'extra');
      if (i + 1 < n && j < m) relax(i + 2, j + 1, pairCost(joinFeatures(fs[i], fs[i + 1]), ft[j], ratio) + COST.merge, 'merged');
      if (i < n && j + 1 < m) relax(i + 1, j + 2, pairCost(fs[i], joinFeatures(ft[j], ft[j + 1]), ratio) + COST.split, 'split');
    }
  }
  return { cost, step };
}

// ความมั่นใจของจุด "ตกหล่น" (2 ธ.ค. 2026 ต่อ): ถ้าสมมุติว่าตกหล่นที่ย่อหน้าอื่นแล้วคะแนนแทบเท่ากัน = ไม่แน่ใจว่าตรงไหน
// บทสั้น/บรรทัดหน้าตาคล้ายกันหมด (เจอใน test เบราว์เซอร์) ตัวจับคู่เคยชี้ผิดแบบมั่นใจ → ตอนนี้บอกเป็นช่วงแทน
// ทางที่ดีที่สุดที่มีการตกหล่นที่ d = min over j ของ (ต้น→(d,j)) + drop + ((d+1,j)→ปลาย) · ปลายคำนวณจากตารางของลำดับกลับด้าน
const UNSURE_MARGIN = 1.0;
function dropCandidates(forward, backward, n, m, margin = UNSURE_MARGIN) {
  const best = forward[n][m];
  const out = [];
  for (let d = 0; d < n; d++) {
    let cheapest = Number.POSITIVE_INFINITY;
    let before = 0;
    for (let j = 0; j <= m; j++) {
      const total = forward[d][j] + COST.drop + backward[n - d - 1][m - j];
      if (total < cheapest) [cheapest, before] = [total, j];
    }
    // before = ใส่คำแปลของย่อหน้า d ก่อนบรรทัดคำแปลที่ before (ตำแหน่งที่ทางนั้นใช้)
    if (cheapest <= best + margin) out.push({ sourceIndex: d, before });
  }
  return out;
}

// คืน { aligned, ops, rows, problems, sourceCount, translationCount }
// rows เรียงตามต้นฉบับ: { kind, sourceIndexes, translationIndexes, source, translation }
//   kind: ok | missing (AI ตกหล่น) | extra (AI เติมเอง) | merged (AI รวม) | split (AI แตก)
//   missing มีเพิ่ม: candidates (ย่อหน้าที่อาจเป็นจุดตกหล่นได้พอๆ กัน) · unsure = ชี้จุดเดียวไม่ได้ · span = [ต้น, ท้าย] ของช่วง
// problems: แถวที่ไม่ใช่ ok (เลขย่อหน้าเริ่มที่ 0)
function alignChapter(sourceText, translation) {
  const S = splitParagraphs(sourceText).map((p) => p.text.trim());
  const T = splitParagraphs(translation).map((p) => p.text.trim());
  const n = S.length;
  const m = T.length;
  const fs = S.map(features);
  const ft = T.map(features);
  const total = (list) => list.reduce((sum, f) => sum + f.length, 0);
  const ratio = n && m ? Math.max(0.3, Math.min(3, total(ft) / Math.max(1, total(fs)))) : 1;

  const { cost, step } = bestPaths(fs, ft, ratio);

  // ย้อนเส้นทาง
  const ops = [];
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const s = step[i][j];
    ops.push({ kind: s.kind, sourceIndexes: range(s.from[0], i), translationIndexes: range(s.from[1], j) });
    [i, j] = s.from;
  }
  ops.reverse();

  const missing = ops.filter((op) => op.kind === 'missing');
  if (missing.length) {
    const backward = bestPaths([...fs].reverse(), [...ft].reverse(), ratio).cost;
    const candidates = dropCandidates(cost, backward, n, m);
    // จับแต่ละจุดตกหล่นกับผู้สมัครที่อยู่ระหว่างจุดตกหล่นข้างเคียง (ตกหล่นหลายจุดไม่ปนกัน)
    missing.forEach((op, index) => {
      const k = op.sourceIndexes[0];
      const low = index > 0 ? Math.floor((missing[index - 1].sourceIndexes[0] + k) / 2) + 1 : 0;
      const high = index < missing.length - 1 ? Math.floor((k + missing[index + 1].sourceIndexes[0]) / 2) : n - 1;
      const mine = candidates.filter((c) => c.sourceIndex >= low && c.sourceIndex <= high);
      if (!mine.some((c) => c.sourceIndex === k)) mine.push({ sourceIndex: k, before: null });
      mine.sort((a, b) => a.sourceIndex - b.sourceIndex);
      op.candidates = mine;
      op.span = [mine[0].sourceIndex, mine[mine.length - 1].sourceIndex];
      op.unsure = op.span[1] > op.span[0];
    });
  }

  const rows = ops.map((op) => ({
    ...op,
    source: op.sourceIndexes.length ? op.sourceIndexes.map((k) => S[k]).join('\n') : null,
    translation: op.translationIndexes.length ? op.translationIndexes.map((k) => T[k]).join('\n') : null,
  }));
  const problems = ops.filter((op) => op.kind !== 'ok');
  return { aligned: problems.length === 0 && n === m, ops, rows, problems, sourceCount: n, translationCount: m, S };
}

function range(from, to) {
  const out = [];
  for (let k = from; k < to; k++) out.push(k);
  return out;
}

// ข้อความสรุปสำหรับคำเตือน · เลขย่อหน้าเริ่มที่ 0 ตามที่โต๊ะนักแปลแสดง (บรรทัดชื่อบท = 0) · ไม่มีปัญหา = null
const LABEL = { missing: 'AI ตกหล่น', extra: 'AI เติมเอง', merged: 'AI รวมย่อหน้า', split: 'AI แตกย่อหน้า' };
function describeProblems(problems, limit = 4) {
  if (!problems.length) return null;
  const where = (op) => {
    if (op.unsure) return `1 ย่อหน้า ในช่วงต้นฉบับ ${op.span[0]}–${op.span[1]} (ไม่แน่ใจว่าย่อหน้าไหน)`;
    if (op.sourceIndexes.length) return `ต้นฉบับย่อหน้าที่ ${op.sourceIndexes.join('–')}`;
    return `คำแปลบรรทัดที่ ${op.translationIndexes.join('–')}`;
  };
  const shown = problems.slice(0, limit).map((op) => `${LABEL[op.kind]} ${where(op)}`);
  const more = problems.length > limit ? ` และอีก ${problems.length - limit} จุด` : '';
  return `${shown.join(' · ')}${more}`;
}

// สำหรับหน้าเว็บ (โต๊ะนักแปล/ห้องอ่าน): ต้นฉบับของทุกบรรทัดคำแปล + ช่องที่ AI ตกหล่น
// คืนแบบเดิม { aligned, pairs, sourceCount, translationCount } (aligned = จับคู่ 1:1 ได้แน่) และเพิ่ม
//   pairs[i].kind / sourceIndexes · gaps = ต้นฉบับที่ไม่มีคำแปล [{ before (ใส่ก่อนบรรทัดคำแปลที่), sourceIndexes, source }]
//   problems (เลขเริ่ม 0) · summary (ข้อความไทย) · guessed = จับคู่จากการเดา (ไม่ใช่ 1:1 แน่นอน)
function alignForView(sourceText, translation) {
  const result = alignChapter(sourceText, translation);
  const lines = splitParagraphs(translation).map((p) => p.text.trim());
  const pairs = [];
  const gaps = [];
  for (const row of result.rows) {
    if (!row.translationIndexes.length) {
      const gap = { before: pairs.length, sourceIndexes: row.sourceIndexes, source: row.source };
      // ไม่แน่ใจ: ส่งย่อหน้าที่อาจเป็นจุดตกหล่นทั้งหมด ให้ผู้ใช้เลือกเอง (ไม่เดาใส่ให้)
      if (row.unsure) {
        gap.unsure = true;
        gap.span = row.span;
        gap.candidates = row.candidates.map((c) => ({ ...c, before: c.before ?? pairs.length, source: result.S[c.sourceIndex] }));
      }
      gaps.push(gap);
      continue;
    }
    for (const t of row.translationIndexes) {
      pairs.push({ source: row.source, translation: lines[t] ?? '', kind: row.kind, sourceIndexes: row.sourceIndexes });
    }
  }
  return {
    aligned: result.aligned,
    guessed: !result.aligned,
    pairs,
    gaps,
    problems: result.problems,
    summary: describeProblems(result.problems),
    sourceCount: result.sourceCount,
    translationCount: result.translationCount,
  };
}

module.exports = { alignChapter, alignForView, describeProblems, pairCost, features, COST };
