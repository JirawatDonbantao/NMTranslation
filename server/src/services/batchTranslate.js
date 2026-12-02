// แปลหลายตอนในคำขอเดียว (Q2 ตัวคูณโควตา: Google นับ "คำขอ" ไม่ใช่ความยาว)
// ส่งไป:   <<<NMT_PART 1>>> ต้นฉบับตอนแรก <<<NMT_PART 2>>> ต้นฉบับตอนถัดไป ...
// ได้กลับ: <<<NMT_PART 1>>> คำแปล ... <<<NMT_PART 2>>> คำแปล ... <<<NMT_TERMS>>> [ศัพท์ใหม่ของทุกตอนรวมกัน]
// ตรวจทีละตอน: ส่วนที่หาย หรือย่อหน้าไม่ครบ = ไม่ผ่าน → ตัวทำงานคิวส่งตอนนั้นกลับไปแปลเดี่ยว ตอนที่ผ่านเก็บไว้ (สะดุดก็ไม่เสียทั้งคำขอ)
// เรียก gemini ผ่าน object ของโมดูล (ไม่ destructure) เพื่อให้ test แทนที่ด้วย Gemini ปลอมได้
const gemini = require('./geminiTranslate');
const glossaryRepo = require('../db/glossaryRepo');
const chapterRepo = require('../db/chapterRepo');
const { matchEntries } = require('./glossary');
const { entriesAt } = require('./characterProfile');
const { createTermsSplitter } = require('./termExtraction');
const { collectTerms } = require('./termCollector');
const { wantedProfiles } = require('./characterProfile');
const { activeRules } = require('./styleRules');
const { splitParagraphs } = require('../utils/paragraphs');
const { alignChapter } = require('../utils/paragraphAlign');
const { buildResult, wantsStyleSuggestion, saveStyleSuggestion, restoreMissingHeading } = require('./translationService');

const PART_MARKER = (n) => `<<<NMT_PART ${n}>>>`;
const PART_LINE = /^[ \t]*<<<NMT_PART (\d+)>>>[ \t]*$/gm;

const multiPartInstruction = (count) =>
  [
    `The input contains ${count} consecutive chapters of the same story. Each chapter starts with its own line ${PART_MARKER(1)}, ${PART_MARKER(2)}, and so on.`,
    'Translate every chapter completely and in order, applying all the rules above to each one, and keep names, terms, and each character\'s pronouns consistent across the chapters.',
    `In your output, put the same marker line (for example ${PART_MARKER(1)}) on its own line right before each translated chapter. Copy the markers exactly; never translate, merge, renumber, or skip them, and output nothing before the first marker.`,
  ].join(' ');

// จำนวนย่อหน้าของแต่ละตอน (กันโมเดลเติม "(จบ)" / "---" หรือรวมย่อหน้า · 2 ธ.ค. 2026 บท 155 เกินมา 1 ย่อหน้าในรวด)
const partCountsInstruction = (chapters) =>
  `Paragraph counts (non-empty lines, not counting the marker line): ${chapters
    .map((c, i) => `${PART_MARKER(i + 1)} = ${splitParagraphs(c.sourceText).length}`)
    .join(', ')}. Each translated chapter must have exactly that many non-empty lines, one for each source line, and nothing added such as "(จบ)", "(End)", or separator lines.`;

const TERMS_ONCE =
  'Output the term list only once, after the last chapter, covering all chapters together, then the per-chapter summaries. ' +
  'Every chapter must be fully in Thai: never leave an English word untranslated in the middle of a Thai sentence, and do not add a colon (:) inside Thai narration.';

// รวมต้นฉบับหลายตอนเป็นข้อความเดียว
function buildBatchInput(chapters) {
  return chapters.map((chapter, i) => `${PART_MARKER(i + 1)}\n${chapter.sourceText.trim()}`).join('\n\n');
}

// แยกคำแปลตามเส้นแบ่ง คืน Map(เลขส่วน → ข้อความ) · ส่วนที่ซ้ำ ใช้อันแรก
function splitParts(translation) {
  const parts = new Map();
  const matches = [...translation.matchAll(PART_LINE)];
  matches.forEach((match, i) => {
    const n = Number(match[1]);
    const end = i + 1 < matches.length ? matches[i + 1].index : translation.length;
    const text = translation.slice(match.index + match[0].length, end).trim();
    if (!parts.has(n) && text) parts.set(n, text);
  });
  return parts;
}

// chapters: [{ id, sourceText }] เรียงตามลำดับตอน (≥ 2 ตอน) · series: เรื่อง (ต้องมี เพราะคิวทำงานในเรื่อง)
// คืน { model, newTerms, results: [{ id, ok, result?, reason? }] }
async function translateBatch(chapters, series, signal) {
  const text = buildBatchInput(chapters);
  const allEntries = await glossaryRepo.listEntries(series.id);
  // รวดหลายตอน: ใช้ความรู้ ณ ตอนแรกของรวด (ตอนหลังรู้ช้าไปหน่อย ดีกว่าตอนแรกรู้ก่อนเวลา)
  const glossaryEntries = matchEntries(text, entriesAt(allEntries, chapters[0].id ? await chapterRepo.numberAt(chapters[0].id) : null));
  const collectStyle = wantsStyleSuggestion(series);
  const systemInstruction = [
    gemini.buildSystemInstruction('novel', {
      glossaryEntries,
      styleNote: series.styleNote ?? '',
      genres: series.genres ?? [],
      pronounRule: series.pronounRule ?? null,
      collectTerms: true,
      profileWanted: wantedProfiles(glossaryEntries),
      // สรุปของตอนก่อนตอนแรกในรวด (ตอนอื่นในรวดอยู่ในคำขอเดียวกันอยู่แล้ว)
      previousSummary: chapters[0].id ? await chapterRepo.previousSummaryFor(chapters[0].id) : '',
      summaryParts: chapters.length,
      collectStyle,
    }),
    TERMS_ONCE,
    multiPartInstruction(chapters.length),
    partCountsInstruction(chapters),
  ].join('\n\n');

  console.log(`🔄 แปลรวด ${chapters.length} ตอนในคำขอเดียว (Glossary ${glossaryEntries.length} คำ)`);
  let usedModel = null;
  const raw = await gemini.translateText(text, 'novel', {
    systemInstruction,
    signal,
    // ใช้แบบ stream แม้ไม่ได้แสดงบนจอ: แบบตอบทีเดียว Node ตัดการเชื่อมต่อที่ 300 วิถ้ายังไม่ได้ข้อมูลกลับ
    // (เจอจริง 17 พ.ย.: Hydrogen แปลรวด 3 ตอนนานเกิน 300 วิ → "fetch failed") · stream มีข้อมูลไหลมาเรื่อยๆ จึงไม่โดนตัด
    onChunk: () => {},
    hiddenStream: true,
    stopOnBlock: true, // ถูกบล็อก → คิวแยกแปลเดี่ยว (มีแปลต่ออัตโนมัติ) แทนลองรวดกับทุกโมเดล
    modelId: series.modelPref || null, // เฟส 3 ก้อน D: โมเดลประจำเรื่อง ('' = อัตโนมัติ)
    onModel: (model) => {
      usedModel = model;
    },
  });

  const splitter = createTermsSplitter();
  splitter.push(raw);
  const { translation, termsRaw, summaries, style } = splitter.finish();
  const parts = splitParts(translation);

  const results = chapters.map((chapter, i) => {
    const part = parts.get(i + 1);
    if (!part) return { id: chapter.id, ok: false, reason: 'missing' };
    // เส้นแบ่งของส่วนถัดไปหลุดเข้ามาในคำแปล (เช่น โมเดลแปลเส้นแบ่ง) = เชื่อไม่ได้
    if (part.includes('NMT_PART')) return { id: chapter.id, ok: false, reason: 'marker' };
    const matched = glossaryEntries.filter((entry) => matchEntries(chapter.sourceText, [entry]).length);
    // AI ข้ามชื่อบทในรวด → เติมกลับก่อนตรวจย่อหน้า (เดิมมีแค่แปลเดี่ยว · ไม่เติม = ตอนนี้ไม่ผ่านแล้วต้องแปลเดี่ยวใหม่ เสียคำขอ)
    const opening = splitParagraphs(chapter.sourceText).slice(0, 2).map((p) => p.text);
    const result = buildResult(chapter.sourceText, restoreMissingHeading(part, opening), false, matched, [], usedModel, allEntries, activeRules(series.styleRules));
    result.summary = summaries.get(i + 1) ?? '';
    // ย่อหน้าไม่ตรง (หาย / เกิน / จำนวนเท่าแต่คู่เลื่อน) → ไม่รับ ให้คิวแปลตอนนั้นใหม่แบบเดี่ยว (เดิมรับไว้ถ้าเกิน เจอจริงบท 155)
    const shifted = !result.paragraphs.missing && !result.paragraphs.extra && alignChapter(chapter.sourceText, result.translation).problems.length > 0;
    if (result.paragraphs.missing > 0 || result.paragraphs.extra > 0 || shifted) return { id: chapter.id, ok: false, reason: 'paragraphs', result };
    return { id: chapter.id, ok: true, result };
  });

  // ศัพท์ใหม่: ตรวจกับต้นฉบับ/คำแปลของตอนที่ผ่านเท่านั้น (ตอนที่ไม่ผ่านจะถูกแปลใหม่และจดศัพท์เองอีกรอบ)
  const passed = results.filter((r) => r.ok);
  let newTerms = [];
  if (passed.length) {
    ({ newTerms } = await collectTerms({
      series,
      termsRaw,
      allEntries,
      single: false,
      sourceText: chapters.filter((c) => passed.some((r) => r.id === c.id)).map((c) => c.sourceText).join('\n\n'),
      translation: passed.map((r) => r.result.translation).join('\n\n'),
    }));
  }
  if (collectStyle && passed.length) await saveStyleSuggestion(series, style);
  console.log(`📦 แปลรวดผ่าน ${passed.length}/${chapters.length} ตอน · ศัพท์ใหม่ ${newTerms.length} คำ`);
  return { model: usedModel, newTerms, results };
}

module.exports = { translateBatch, buildBatchInput, splitParts, PART_MARKER };
