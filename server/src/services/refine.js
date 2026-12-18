// เฟส 3 ก้อน B: ปุ่ม "เกลาบทนี้" (+1 คำขอต่อการกด)
// ส่งต้นฉบับ + คำแปลปัจจุบันเป็นคู่รายย่อหน้า + Glossary + โน้ตสไตล์ + สรุปตอนก่อน ให้ AI ตรวจแบบบรรณาธิการ
// AI ตอบเป็น JSON รายการแก้รายย่อหน้า (ไม่ส่งทั้งบทกลับ → ประหยัดโทเคน ไม่ทำย่อหน้าหาย) → ผู้ใช้กดรับ/ไม่รับทีละข้อ
const gemini = require('./geminiTranslate');
const glossaryRepo = require('../db/glossaryRepo');
const { matchEntries, buildGlossaryBlock } = require('./glossary');
const { entriesAt } = require('./characterProfile');
const { PREVIOUS_SUMMARY_LABEL } = require('./termExtraction');
const { splitParagraphs } = require('../utils/paragraphs');
const { postprocessTranslation } = require('../utils/postprocess');

const { makeError } = require('../utils/errors');

// เกณฑ์เดียวกับที่ใช้ตรวจบท 7 ด้วยมือ (docs/style-guide-novel.md)
const REFINE_RULES = [
  'You are a senior Thai literary editor (REFINE task). You receive a web-novel chapter as numbered pairs: the source paragraph (SRC) and its current Thai translation (TH).',
  'Find only paragraphs whose Thai has a real problem, in this order of importance:',
  '1) mistranslation: the Thai says something different from the source, or drops/adds meaning. Check hardest the Thai that reads smoothly but means something else: idioms and figurative phrases turned into a Thai idiom with a different meaning, abstract nouns given a near-synonym that is wrong (e.g. irony = ตลกร้าย, not ประชดประชัน which means sarcasm), flipped polarity (the Thai says the opposite: still worried vs. shook off the worry), wrong degree (temporary vs. permanent, a little vs. completely), and English set phrases translated word by word. For every idiom or figurative phrase in SRC, ask: would a Thai reader understand the same thing from TH?;',
  '1b) unclear: a Thai reader cannot picture the action or tell who does what to whom on the first read (vague or abstract word for a concrete thing, literal English movement words, missing subject/object). Fix it with plain concrete Thai; you may make explicit what the source or story already established, never invent details;',
  '2) translationese: stiff, literal English structure that a Thai reader would notice (overused มัน, passive ถูก..., ซึ่ง, ของ chains, ประสบกับ/ทำการ/ได้รับการ, needless เขา/พวกเขา);',
  '3) glossary: a term in the MANDATORY GLOSSARY is translated differently, or a "never write" word is used. Apply a glossary term only when its English source word actually appears in that SRC paragraph. Nicknames the narrator uses (e.g. "Hero") are not how other characters address that person: forms of address in dialogue must translate what the SRC says (e.g. "your lordship" → ใต้เท้า/ท่าน, not the nickname);',
  '4) pronouns and register: a character\'s pronouns or particles do not match the glossary notes, the style note, earlier chapters, or the relationship. The glossary notes and style note win over general rules: never change pronouns they already fix (e.g. a modern-world character keeps ฉัน even when speaking to an ancient-world character), and do not add polite particles such as ขอรับ to lines that are fine without them;',
  '5) leftover English words, wrong punctuation (dialogue must use “ ”, no full stops at sentence ends, no colon before dialogue).',
  'Balance: a direct, literal-looking translation is fine when a Thai reader understands it correctly and it reads naturally; leave it. Fix only what is wrong or confusing, and keep fixes minimal (change the wrong words, not the whole sentence). Read every SRC paragraph against its TH before deciding. Only propose a change you are confident fixes a real error; when unsure, leave the paragraph alone. Never replace a correct word with a synonym, and never introduce a word whose meaning differs from the SRC. Do not rewrite paragraphs that are already fine, and do not change style for taste alone. Keep the author\'s tone, sentence length, and paragraph structure; do not embellish. Keep names and terms consistent with the glossary.',
  'For each paragraph you fix, give the full corrected Thai paragraph as one line (no line breaks) and a short reason in Thai (under 15 words).',
  'Reply with JSON only, no Markdown fences or other text: an array of objects {"index": <paragraph number>, "text": "<corrected Thai paragraph>", "reason": "<short Thai reason>"}. Reply [] if nothing needs fixing. At most 40 items, most important first.',
].join('\n');

const MAX_ITEMS = 40;
const MAX_REASON = 200;

// คู่ต้นฉบับ/คำแปลรายย่อหน้า · จำนวนย่อหน้าไม่เท่ากัน = จับคู่ไม่ได้ (ต้องแก้ให้ครบก่อนเกลา)
function pairParagraphs(sourceText, translation) {
  const source = splitParagraphs(sourceText);
  const target = splitParagraphs(translation);
  if (!source.length || source.length !== target.length) return null;
  return source.map((s, i) => ({ index: i, source: s.text.trim(), thai: target[i].text.trim() }));
}

async function buildRefineRequest({ pairs, series, previousSummary = '', chapterNumber = null }) {
  const sourceText = pairs.map((p) => p.source).join('\n');
  const entries = series ? matchEntries(sourceText, entriesAt(await glossaryRepo.listEntries(series.id), chapterNumber)) : [];
  const parts = [REFINE_RULES];
  const block = buildGlossaryBlock(entries, series?.styleNote ?? '', series?.genres ?? [], series?.pronounRule ?? null);
  if (block) parts.push(block);
  if (previousSummary.trim()) parts.push(`${PREVIOUS_SUMMARY_LABEL}\n${previousSummary.trim()}`);
  const text = pairs.map((p) => `[${p.index}]\nSRC: ${p.source}\nTH: ${p.thai}`).join('\n\n');
  return { systemInstruction: parts.join('\n\n'), text, glossaryCount: entries.length };
}

// แปลงคำตอบของ AI เป็นรายการแก้ที่ใช้ได้ · ทิ้งรายการที่เลขย่อหน้าผิด/ว่าง/ไม่ต่างจากเดิม/ซ้ำ
function parseRefineResponse(raw, pairs) {
  const cleaned = String(raw ?? '')
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/, '');
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end < start) throw makeError('AI ไม่ได้ตอบเป็นรายการแก้ (JSON)', 'REFINE_BAD_RESPONSE', { status: 502 });
  let list;
  try {
    list = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw makeError('อ่านรายการแก้จาก AI ไม่ได้ (JSON ไม่สมบูรณ์)', 'REFINE_BAD_RESPONSE', { status: 502 });
  }
  if (!Array.isArray(list)) throw makeError('AI ไม่ได้ตอบเป็นรายการแก้ (JSON)', 'REFINE_BAD_RESPONSE', { status: 502 });

  const seen = new Set();
  const items = [];
  for (const entry of list) {
    const item = toItem(entry, pairs, seen);
    if (item) items.push(item);
    if (items.length >= MAX_ITEMS) break;
  }
  return items.sort((a, b) => a.index - b.index);
}

// ข้อเสนอหนึ่งข้อจาก AI → ข้อที่ใช้ได้ หรือ null (เลขย่อหน้าผิด/ว่าง/ไม่ต่างจากเดิม/ซ้ำ)
function toItem(entry, pairs, seen) {
  const index = Number(entry?.index);
  const pair = Number.isInteger(index) ? pairs[index] : null;
  if (!pair || seen.has(index) || typeof entry.text !== 'string') return null;
  const oneLine = entry.text.replace(/\s*\r?\n\s*/g, ' ').trim();
  if (!oneLine) return null;
  const text = postprocessTranslation(oneLine, pair.source).text.trim();
  if (!text || text === pair.thai) return null;
  seen.add(index);
  const reason = typeof entry.reason === 'string' ? entry.reason.trim().slice(0, MAX_REASON) : '';
  return { index, original: pair.thai, text, reason };
}

// อ่านคำตอบระหว่างสตรีม (4.9): ทุกครั้งที่วัตถุ {...} ในรายการปิดครบ → แปลงเป็นข้อเสนอแล้วส่ง onItem ทันที
// ข้ามเครื่องหมายในข้อความ ("..." และ \") · ผลสุดท้ายยังใช้ parseRefineResponse กับคำตอบเต็มตามเดิม
function createRefineItemStream(pairs, onItem) {
  const seen = new Set();
  let started = false; // เจอ [ แล้ว
  let depth = 0;
  let inString = false;
  let escaped = false;
  let current = '';
  let count = 0;
  return {
    push(chunk) {
      for (const ch of String(chunk ?? '')) {
        if (!started) {
          if (ch === '[') started = true;
          continue;
        }
        if (depth > 0) current += ch;
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = depth > 0;
        else if (ch === '{') {
          if (depth === 0) current = '{';
          depth += 1;
        } else if (ch === '}' && depth > 0) {
          depth -= 1;
          if (depth === 0) {
            let entry = null;
            try {
              entry = JSON.parse(current);
            } catch {
              entry = null;
            }
            const item = entry && count < MAX_ITEMS ? toItem(entry, pairs, seen) : null;
            if (item) {
              count += 1;
              onItem(item);
            }
          }
        }
      }
    },
  };
}

// เกลาหนึ่งตอน · chapter = getChapter() · คืน { createdAt, model, items }
async function refineChapter({ chapter, series, previousSummary = '', chapterNumber = null, modelId = null, signal, onEvent }) {
  const current = chapter.editedTranslation ?? chapter.aiTranslation;
  if (!current) throw makeError('ตอนนี้ยังไม่มีคำแปลให้เกลา', 'NO_TRANSLATION', { status: 409 });
  const pairs = pairParagraphs(chapter.sourceText, current);
  if (!pairs) {
    throw makeError('จำนวนย่อหน้าคำแปลไม่เท่าต้นฉบับ เกลารายย่อหน้าไม่ได้ (แก้ให้ครบในโต๊ะนักแปลก่อน)', 'PARAGRAPH_MISMATCH', {
      status: 409,
    });
  }
  const { systemInstruction, text, glossaryCount } = await buildRefineRequest({ pairs, series, previousSummary, chapterNumber });
  console.log(`🪄 เกลาตอน ${chapter.id} (${pairs.length} ย่อหน้า, Glossary ${glossaryCount} คำ)`);
  let usedModel = null;
  const emit = (item) => onEvent?.({ type: 'item', item });
  let live = createRefineItemStream(pairs, emit);
  const raw = await gemini.translateText(text, 'novel', {
    systemInstruction,
    signal,
    // stream: ข้อเสนอที่ครบแล้วส่งขึ้นจอทันที (4.9) · โมเดลก่อนหน้าขาดกลางทาง → เริ่มใหม่ ล้างข้อเสนอที่ส่งไปแล้ว
    onChunk: (chunk) => live.push(chunk),
    onRestart: () => {
      live = createRefineItemStream(pairs, emit);
      onEvent?.({ type: 'restart' });
    },
    hiddenStream: true,
    thinking: 'MEDIUM', // งานตรวจทาน ต้องเทียบความหมายทีละย่อหน้า คิดมากกว่าตอนแปล (โทเคนเพิ่ม แต่ยังเป็น 1 คำขอ)
    // คิดก่อนตอบนาน (ทดสอบจริงบท 9: 3.6 Flash คิด ~5,000 โทเคน รวม 84 วิ) → รอข้อความแรกได้ถึง 3 นาที
    firstChunkMs: 180_000,
    modelId,
    onAttempt: (event) => onEvent?.({ type: 'attempt', ...event }),
    onModel: (model) => {
      usedModel = model;
    },
  });
  const items = parseRefineResponse(raw, pairs);
  console.log(`🪄 ได้ข้อเสนอแก้ ${items.length} ย่อหน้า`);
  return { createdAt: Date.now(), model: usedModel, items };
}

module.exports = { refineChapter, parseRefineResponse, createRefineItemStream, pairParagraphs, buildRefineRequest, REFINE_RULES };
