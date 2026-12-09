// ขั้นตอนแปลหนึ่งบท ใช้ร่วมกันทั้ง /api/translate (ตอบทีเดียว) และ /api/translate/stream (ทยอยส่ง)
// เรียก gemini ผ่าน object ของโมดูล (ไม่ destructure) เพื่อให้ test แทนที่ด้วย Gemini ปลอมได้
const gemini = require('./geminiTranslate');
const { authEnabled } = require('./auth');
const { MODELS } = require('../config/models');
const { getCached, saveTranslation } = require('../db/translationMemory');
const glossaryRepo = require('../db/glossaryRepo');
const { matchEntries, findMissingTerms, findAvoidHits } = require('./glossary');
const { createTermsSplitter } = require('./termExtraction');
const { collectTerms } = require('./termCollector');
const { wantedProfiles, entriesAt } = require('./characterProfile');
const { postprocessTranslation } = require('../utils/postprocess');
const { activeRules } = require('./styleRules');
const { findStyleHits } = require('../utils/styleCheck');
const { splitParagraphs } = require('../utils/paragraphs');
const { parseHeading, formatThaiTitle } = require('../utils/chapterTitle');
const { looksLikeTitle } = require('../utils/chapters');
const { features, pairCost } = require('../utils/paragraphAlign');

// ตรวจคำขอ คืน { error } (400) หรือ { input }
async function validateTranslateRequest(body) {
  const text = body?.text;
  const profile = body?.profile ?? 'novel';
  const seriesId = body?.seriesId ?? null;

  if (typeof text !== 'string' || !text.trim()) return { error: 'กรุณาส่งข้อความที่จะแปล' };
  if (!gemini.PROFILE_NAMES.includes(profile)) return { error: 'profile ไม่ถูกต้อง' };

  let series = null;
  if (seriesId !== null) {
    series = Number.isInteger(seriesId) ? await glossaryRepo.getSeries(seriesId) : null;
    if (!series) return { error: 'ไม่พบเรื่องที่เลือก' };
    if (series.suspendedAt) return { error: `เรื่องนี้ถูกผู้ดูแลระงับ: ${series.suspendReason || 'ไม่ได้ระบุเหตุผล'}` };
  }
  // เฟส 3 ก้อน D: model = 'auto' | id · ไม่ส่ง = โมเดลประจำเรื่อง (ถ้ามี) ไม่งั้นอัตโนมัติ
  const model = body?.model;
  if (model !== undefined && model !== 'auto' && model !== '' && !MODELS[model]) return { error: 'ไม่รู้จักโมเดลที่เลือก' };
  const modelId = model === 'auto' ? null : model || series?.modelPref || null;
  return { input: { text, profile, series, modelId } };
}

// systemInstruction + คีย์แคช จากสถานะ Glossary ตอนนี้
// previousSummary = สรุปของตอนก่อนหน้า (เฟส 3) แนบเป็นบริบท · ขอสรุปตอนนี้ + โน้ตสไตล์ (ครั้งแรก) เฉพาะตอนเลือกเรื่อง
// continuationOf = คำแปลส่วนต้นของตอนเดียวกัน (แปลต่อ/บทยาว) · wantSummary = ขอสรุป (ส่วนกลางของบทยาวไม่ขอ) · allowStyle = ขอโน้ตสไตล์ได้ (ส่วนแรกเท่านั้น)
async function buildContext({ text, profile, series, previousSummary = '', continuationOf = '', wantSummary = true, allowStyle = true, chapterNumber = null }) {
  const allEntries = series ? await glossaryRepo.listEntries(series.id) : [];
  const glossaryEntries = matchEntries(text, entriesAt(allEntries, chapterNumber)); // กันสปอยล์ตามบทที่แปล
  const collectStyle = allowStyle && wantsStyleSuggestion(series);
  const systemInstruction = gemini.buildSystemInstruction(profile, {
    glossaryEntries,
    styleNote: series?.styleNote ?? '',
    genres: series?.genres ?? [],
    pronounRule: series?.pronounRule ?? null,
    collectTerms: Boolean(series), // จดศัพท์อัตโนมัติเฉพาะตอนเลือกเรื่อง
    profileWanted: series ? wantedProfiles(glossaryEntries) : [],
    previousSummary: series ? previousSummary : '',
    summaryParts: series && wantSummary ? 1 : 0,
    collectStyle,
    continuationOf,
    paragraphCount: splitParagraphs(text).length,
  });
  return {
    allEntries,
    glossaryEntries,
    collectStyle,
    systemInstruction,
    contextHash: gemini.contextHashFor(systemInstruction),
    // คีย์แบบก่อนมีโมเดลสำรอง ใช้ค้นแคชเก่าเท่านั้น
    legacyHash: gemini.legacyContextHashFor(systemInstruction),
  };
}

// เรื่องที่ยังไม่มีโน้ตสไตล์ และยังไม่เคยขอข้อเสนอ → ขอให้ AI เสนอโน้ตสไตล์มาด้วย (ครั้งเดียวต่อเรื่อง)
const wantsStyleSuggestion = (series) => Boolean(series && !series.styleNote?.trim() && !series.styleSuggested);

// บันทึกข้อเสนอโน้ตสไตล์ที่ได้มา (ถ้าขอไว้) · ไม่ได้มา = ไม่บันทึก รอบหน้าจะขอใหม่
async function saveStyleSuggestion(series, style) {
  if (!wantsStyleSuggestion(series) || !style) return null;
  console.log('🎨 ได้โน้ตสไตล์ที่ระบบเสนอ รอผู้ใช้กดใช้/ทิ้ง');
  await glossaryRepo.setStyleSuggestion(series.id, style);
  return style;
}

// จำนวนย่อหน้าต้นฉบับ/คำแปล · missing > 0 = AI ตกย่อหน้า (เกิดได้โดยไม่มี error)
function paragraphCounts(sourceText, translation) {
  const sourceCount = splitParagraphs(sourceText).length;
  const translationCount = splitParagraphs(translation).length;
  return { sourceCount, translationCount, missing: Math.max(0, sourceCount - translationCount), extra: Math.max(0, translationCount - sourceCount) };
}

// allEntries = ศัพท์ทั้งเรื่อง ใช้ตรวจคำต้องห้าม (ไม่ส่ง = ไม่ตรวจ)
function buildResult(sourceText, translation, fromCache, glossaryEntries, newTerms, model = null, allEntries = [], styleRules = undefined) {
  const { text, leftovers, questionMarksRestored } = postprocessTranslation(translation, sourceText);
  return {
    translation: text,
    fromCache,
    leftovers,
    questionMarksRestored,
    glossaryUsed: glossaryEntries.length,
    glossaryMissing: findMissingTerms(text, glossaryEntries),
    avoidHits: findAvoidHits(text, allEntries),
    styleHits: findStyleHits(text, styleRules, allEntries.map((e) => e.target)),
    summary: '', // สรุปตอนนี้ (มีเมื่อแปลใหม่และเลือกเรื่องไว้)
    styleSuggestion: null,
    newTerms,
    termsConfirmed: 0,
    model, // { id, label, fallback } หรือ null (แคชเก่าที่ไม่รู้ว่าแปลด้วยอะไร)
    paragraphs: paragraphCounts(sourceText, text),
  };
}

const modelInfo = (id) => (id ? { id, label: MODELS[id]?.label ?? id, fallback: false } : null);

// ---------- บทยาว / แปลต่อจากที่ค้าง (เฟส 3 ก้อน C) ----------
// โมเดลตอบได้ราว 65,536 โทเคน · คำแปลไทยใช้ราว 1 โทเคนต่ออักษรต้นฉบับ + โทเคนคิด + ส่วนท้าย → แบ่งเมื่อเกิน 30,000 ตัว
// Shadow Slave หนึ่งบท ≈ 10,000–15,000 ตัว จึงไม่ถูกแบ่ง · ปรับได้ด้วย env NMT_MAX_PART_CHARS
const MAX_PART_CHARS = 30_000;
const maxPartChars = () => Number(process.env.NMT_MAX_PART_CHARS) || MAX_PART_CHARS;

// แบ่งย่อหน้า [from, จบ) เป็นช่วงความยาวใกล้เคียงกัน ไม่เกินเพดาน (ย่อหน้าเดียวยาวเกินก็ไม่ตัดกลางย่อหน้า) → [[start, end], ...]
function planParts(paragraphs, from, limit = maxPartChars()) {
  const rest = paragraphs.slice(from);
  if (!rest.length) return [];
  const total = rest.reduce((sum, p) => sum + p.text.length + 1, 0);
  const target = Math.ceil(total / Math.ceil(total / limit));
  const parts = [];
  let start = from;
  let size = 0;
  for (let i = from; i < paragraphs.length; i++) {
    const length = paragraphs[i].text.length + 1;
    if (i > start && size + length > target) {
      parts.push([start, i]);
      start = i;
      size = 0;
    }
    size += length;
  }
  parts.push([start, paragraphs.length]);
  return parts;
}

// ต้นฉบับช่วงย่อหน้า [start, end) (รวมบรรทัดว่างระหว่างย่อหน้า)
function sourceSlice(lines, paragraphs, start, end) {
  const to = end < paragraphs.length ? paragraphs[end].index : lines.length;
  return lines.slice(paragraphs[start].index, to).join('\n').trim();
}

// ตัวคั่นระหว่างย่อหน้า k-1 กับ k = จำนวนขึ้นบรรทัดเท่าต้นฉบับ
const gapBefore = (paragraphs, k) => '\n'.repeat(k > 0 && k < paragraphs.length ? Math.max(1, paragraphs[k].index - paragraphs[k - 1].index) : 2);

// ต่อคำแปลส่วนใหม่ (เริ่มที่ย่อหน้า k) ท้ายส่วนเดิม
function joinParts(done, next, paragraphs, k) {
  if (!done) return next.trim();
  return `${done.trimEnd()}${gapBefore(paragraphs, k)}${next.trim()}`;
}

// จากคำแปลที่ขาดกลางทาง เก็บเฉพาะย่อหน้าที่ครบ (ย่อหน้าสุดท้ายอาจขาดกลางประโยค → ทิ้ง)
// ถ้าคำแปลจบแล้ว (เจอเส้นแบ่งส่วนท้าย) แต่มาถูกบล็อกตอนเขียนสรุป/ศัพท์ → เก็บได้ทุกย่อหน้า
// AI ตกบรรทัดชื่อบท (ต้นฉบับขึ้นต้นด้วย "Chapter N ..." แต่คำแปลขึ้นต้นด้วยเนื้อเรื่องเลย) → ใส่ "บทที่ N" กลับไป
// ไม่งั้นนับย่อหน้าเลื่อนไปหนึ่ง: แปลต่อแล้วย่อหน้าซ้ำ + ชื่อบทหาย (เจอจริง 18 พ.ย. Shadow Slave บท 10)
// opening = [ย่อหน้าแรก, ย่อหน้าที่สอง] ของต้นฉบับ (ส่งเฉพาะส่วนที่เริ่มต้นบท ไม่งั้น null)
// 2 ธ.ค. 2026 บท 156: เดิมดูแค่ว่าบรรทัดแรกของคำแปล "สั้นและไม่ลงท้ายด้วยจุด = เป็นชื่อบทอยู่แล้ว" แต่ประโยคไทยไม่มีจุดท้ายอยู่แล้ว
//   AI ข้ามชื่อบท "Free Lunch" แต่ระบบไม่เติมให้ ทุกบรรทัดเลื่อนขึ้นหนึ่งช่อง และเอาประโยคแรกไปเป็นชื่อบท
//   ตอนนี้เทียบเพิ่มว่าบรรทัดแรกของคำแปลเข้าคู่กับ "ชื่อบท" หรือ "ย่อหน้าแรกของเนื้อเรื่อง" มากกว่า (ความยาว/บทพูด/เครื่องหมาย แบบตัวจับคู่ย่อหน้า)
const THAI_HEADING = /^\s*(?:บทที่|ตอนที่)\s*\d+/;
const TITLE_RATIO = 0.9; // ความยาวไทย/อังกฤษโดยประมาณ (วัดจาก Shadow Slave 158 บท: เนื้อเรื่อง 0.88 ชื่อบท 0.95)
function headingDropped(first, heading, sourceFirst, sourceNext) {
  if (!sourceNext) return false;
  const line = features(first);
  const asTitle = pairCost(features(heading.name || sourceFirst), line, TITLE_RATIO);
  const asBody = pairCost(features(sourceNext), line, TITLE_RATIO);
  return asBody + 1.0 < asTitle;
}
function restoreMissingHeading(translation, opening) {
  const [sourceFirst = '', sourceNext = ''] = Array.isArray(opening) ? opening : [opening ?? ''];
  const heading = sourceFirst ? parseHeading(sourceFirst) : null;
  if (!heading || !translation) return translation;
  const first = translation.split(/\r?\n/).find((line) => line.trim())?.trim() ?? '';
  if (!first || parseHeading(first) || THAI_HEADING.test(first)) return translation;
  if (looksLikeTitle(first) && !headingDropped(first, heading, sourceFirst, sourceNext.trim())) return translation;
  console.log(`🩹 AI ตกชื่อบท ${heading.number} → ใส่ชื่อบทกลับให้ย่อหน้าตรงกับต้นฉบับ`);
  // ใส่ชื่อบทภาษาอังกฤษไว้ด้วย (18 พ.ย. บท 11 "Crossroads" หายเงียบ) → ตัวตรวจคำหลุดเตือน ผู้ใช้แก้ชื่อบทได้ทันที
  return `${formatThaiTitle(heading.number, heading.name)}\n\n${translation.replace(/^\s+/, '')}`;
}

function completeParagraphs(raw, maxCount, opening = null) {
  if (!raw) return { text: '', count: 0 };
  const splitter = createTermsSplitter();
  splitter.push(raw);
  const { termsRaw, summaries, translation: rawTranslation } = splitter.finish();
  const translation = restoreMissingHeading(rawTranslation, opening);
  const finished = termsRaw !== null || summaries.size > 0;
  const paragraphs = splitParagraphs(translation);
  const keep = Math.min(maxCount, finished ? paragraphs.length : paragraphs.length - 1);
  if (keep <= 0) return { text: '', count: 0 };
  const lines = translation.split(/\r?\n/);
  return { text: lines.slice(0, paragraphs[keep - 1].index + 1).join('\n').trimEnd(), count: keep };
}

// ถูกบล็อกกลางทางแล้วแปลต่ออัตโนมัติได้กี่ครั้งต่อการกดแปลหนึ่งครั้ง (ครั้งละ 1 คำขอ) · เกินนี้ = เก็บคำแปลค้าง ให้ผู้ใช้ตัดสินเอง
const MAX_AUTO_RESUMES = 2;
const maxAutoResumes = () => (process.env.NMT_AUTO_RESUMES !== undefined ? Number(process.env.NMT_AUTO_RESUMES) : MAX_AUTO_RESUMES);

// แปลหนึ่งบท onChunk (ถ้ามี) จะถูกเรียกด้วยคำแปลที่ทยอยมา (ไม่มีส่วนรายการศัพท์ปน) · signal = AbortSignal สำหรับยกเลิก
// onChunk(null) = เริ่มใหม่ (โมเดลก่อนหน้าถูกบล็อกกลางทาง) ผู้รับต้องล้างข้อความที่ขึ้นจอไปแล้ว
// onEvent(event): สถานะระหว่างแปล เช่น { type: 'attempt', model, previous } (เปลี่ยนโมเดล), { type: 'part', index, total } (บทยาว)
// input.resume = { text, count, skip? }: แปลต่อจากคำแปลค้าง (count ย่อหน้าแรกแปลแล้ว) · skip = ย่อหน้าถัดไปแปลไม่ได้ ใส่ต้นฉบับไว้แล้วข้ามไป
// input.modelId = ผู้ใช้เลือกโมเดลเอง (ไม่สลับ)
// ล้มกลางทาง: error.partial = { text, count, total, skipped } (ย่อหน้าที่แปลครบแล้ว ผู้เรียกเก็บไว้แปลต่อ)
async function translateChapter(input, onChunk, signal, onEvent) {
  const { text, profile, series } = input;
  const paragraphs = splitParagraphs(text);
  const lines = text.split(/\r?\n/);
  const resume = input.resume ?? null;
  let doneText = resume?.text?.trimEnd() ?? '';
  let doneCount = Math.min(resume?.count ?? 0, paragraphs.length);
  const skipped = [...(resume?.skipped ?? [])];
  if (resume?.skip && doneCount < paragraphs.length) {
    // ย่อหน้าที่แปลไม่ได้จริงๆ (ถูกบล็อกทุกโมเดลตรงนี้) → ใส่ต้นฉบับไว้ แล้วแปลต่อจากย่อหน้าถัดไป
    doneText = joinParts(doneText, paragraphs[doneCount].text, paragraphs, doneCount);
    skipped.push(doneCount);
    doneCount += 1;
  }
  let parts = planParts(paragraphs, doneCount);
  let whole = !resume && parts.length <= 1;
  let autoResumes = 0;

  // แคช: เฉพาะการแปลทั้งบทในคำขอเดียว (prompt เหมือนเดิมทุกตัวอักษร คีย์แคชเดิมยังใช้ได้)
  // input.force = ผู้ใช้กด "แปลใหม่" → ข้ามแคช
  const firstContext = whole ? await buildContext(input) : null;
  const cached = whole && !input.force ? await getCached(text, profile, [firstContext.contextHash, firstContext.legacyHash]) : null;
  // แคชที่ย่อหน้าไม่ตรงต้นฉบับ (เก็บไว้ก่อนแก้บัค 25 พ.ย.) = ไม่ใช้
  if (cached !== null && paragraphCounts(text, cached.text).sourceCount === paragraphCounts(text, cached.text).translationCount) {
    console.log('✅ ดึงจาก Cache');
    return buildResult(text, cached.text, true, firstContext.glossaryEntries, [], modelInfo(cached.model), firstContext.allEntries, activeRules(series?.styleRules));
  }

  // ส่งขึ้นจอ + จำว่าท้ายสุดที่ส่งไปมีขึ้นบรรทัดกี่ตัว (ตัวคั่นระหว่างส่วนจะได้ไม่เว้นบรรทัดเกิน)
  let trailing = 0;
  const emit = (piece) => {
    onChunk(piece);
    const newlines = /\n*$/.exec(piece)[0].length;
    trailing = newlines === piece.length ? trailing + newlines : newlines;
  };
  // แปลต่อ: ให้จอเห็นส่วนที่แปลแล้วก่อน แล้วส่วนใหม่ทยอยต่อท้าย
  let shownPrefix = doneText;
  if (onChunk && doneText) emit(doneText);

  let usedModel = null;
  let summary = '';
  let styleSuggestion = null;
  const newTerms = [];
  let profilesSuggested = 0; // เฟส 3.10 E: ตัวละครเดิมที่ AI เสนอข้อมูลให้
  const glossaryUsed = new Map();
  if (parts.length > 1) console.log(`✂️ บทยาว ${text.length} ตัว แบ่งแปล ${parts.length} ส่วน`);

  for (let i = 0; i < parts.length; i++) {
    const [start, end] = parts[i];
    // ส่วนที่เริ่มต้นบท: ตรวจว่า AI ไม่ตกบรรทัดชื่อบท (ดู restoreMissingHeading)
    const headingSource = start === 0 ? [paragraphs[0]?.text ?? '', paragraphs[1]?.text ?? ''] : null;
    const isLast = i === parts.length - 1;
    const segment = sourceSlice(lines, paragraphs, start, end);
    const continuing = Boolean(doneText);
    const context = whole
      ? firstContext
      : await buildContext({ ...input, text: segment, continuationOf: doneText, wantSummary: isLast, allowStyle: !continuing });
    context.glossaryEntries.forEach((e) => glossaryUsed.set(e.source, e));
    if (parts.length > 1) onEvent?.({ type: 'part', index: i + 1, total: parts.length });
    console.log(
      `🔄 ยิง Gemini ใหม่ (Glossary ${context.glossaryEntries.length} คำ${series ? ', จดศัพท์ใหม่' : ''}${
        continuing ? `, ต่อจากย่อหน้า ${start + 1}/${paragraphs.length}` : ''
      })`
    );

    // ระหว่างแปล ส่วนที่ขึ้นจอ = ส่วนที่แปลแล้ว + ตัวคั่น + ส่วนใหม่
    const separator = continuing ? gapBefore(paragraphs, start) : '';
    let separatorSent = false;
    const show = (visible) => {
      if (!visible) return;
      const body = separatorSent ? visible : visible.replace(/^\n+/, '');
      if (!body) return;
      if (!separatorSent && separator.length > trailing) emit(separator.slice(trailing));
      separatorSent = true;
      emit(body);
    };
    let splitter = createTermsSplitter();
    let raw;
    try {
      raw = await gemini.translateText(segment, profile, {
        systemInstruction: context.systemInstruction,
        signal,
        modelId: input.modelId ?? null,
        hiddenStream: Boolean(input.hiddenStream), // คิวแปล: ไม่มีใครเห็นข้อความระหว่างทาง สลับโมเดลกลางทางได้
        onModel: (model) => {
          usedModel = model;
        },
        onAttempt: onEvent ? (info) => onEvent({ type: 'attempt', ...info }) : undefined,
        onRestart: () => {
          splitter = createTermsSplitter();
          separatorSent = false;
          onChunk?.(null);
          trailing = 0;
          if (onChunk && shownPrefix) emit(shownPrefix);
        },
        onChunk: onChunk ? (piece) => show(splitter.push(piece)) : undefined,
        // ถูกบล็อกกลางทางแต่ได้ย่อหน้าครบมาบ้าง → หยุด แล้วแปลต่ออัตโนมัติจากตรงนั้น (ไม่ให้โมเดลถัดไปเริ่มใหม่ทั้งบท)
        canContinueFrom:
          autoResumes < maxAutoResumes() ? (rawText) => completeParagraphs(rawText, end - start, headingSource).count > 0 : undefined,
      });
    } catch (error) {
      // เก็บย่อหน้าที่ครบไว้ (ทั้งของส่วนก่อนๆ และของส่วนนี้ที่ขาดกลางทาง)
      const piece = completeParagraphs(error.partialText, end - start, headingSource);
      if (error.blockedMidway && piece.count > 0) {
        autoResumes += 1;
        doneText = joinParts(doneText, piece.text, paragraphs, start);
        doneCount = start + piece.count;
        shownPrefix = doneText;
        if (onChunk) {
          onChunk(null);
          trailing = 0;
          emit(doneText);
        }
        console.log(`↪️ ถูกบล็อกที่ย่อหน้า ${doneCount + 1}/${paragraphs.length} → แปลต่ออัตโนมัติ (ครั้งที่ ${autoResumes})`);
        onEvent?.({ type: 'resume', count: doneCount, total: paragraphs.length });
        parts = planParts(paragraphs, doneCount);
        whole = false;
        i = -1;
        continue;
      }
      const partialText = piece.count ? joinParts(doneText, piece.text, paragraphs, start) : doneText;
      const count = doneCount + piece.count;
      if (count > 0 && partialText) {
        const sourceDone = count < paragraphs.length ? sourceSlice(lines, paragraphs, 0, count) : text;
        error.partial = { text: postprocessTranslation(partialText, sourceDone).text, count, total: paragraphs.length, skipped };
      }
      throw error;
    }
    if (!onChunk) splitter.push(raw);
    const finished = splitter.finish();
    if (onChunk) show(finished.rest);

    if (series) {
      if (isLast) summary = finished.summary;
      if (context.collectStyle) styleSuggestion = await saveStyleSuggestion(series, finished.style);
      const collected = await collectTerms({ series, termsRaw: finished.termsRaw, sourceText: segment, translation: finished.translation, allEntries: context.allEntries });
      newTerms.push(...collected.newTerms);
      profilesSuggested += collected.suggested;
      if (finished.termsRaw === null) console.log('ℹ️ Gemini ไม่ได้ส่งรายการศัพท์มา');
    }
    doneText = joinParts(doneText, restoreMissingHeading(finished.translation, headingSource), paragraphs, start);
    doneCount = end;
    shownPrefix = doneText;
  }

  const allEntries = series ? await glossaryRepo.listEntries(series.id) : [];
  const result = buildResult(text, doneText, false, [...glossaryUsed.values()], [], usedModel, allEntries, activeRules(series?.styleRules));
  result.skipped = skipped;
  result.parts = parts.length;
  result.resumed = Boolean(resume);

  if (series) {
    result.summary = summary;
    if (!summary) console.log('ℹ️ Gemini ไม่ได้ส่งสรุปตอนมา');
    result.styleSuggestion = styleSuggestion;
    // ชั้นที่ 2 (เดิม: ยืนยันอัตโนมัติเมื่อ AI ใช้คำเดิมซ้ำ) ถูกยกเลิก 17 พ.ย. — ศัพท์ทดลองเป็น "ยืนยันแล้ว" ได้เมื่อผู้ใช้กด ✓ หรือแก้เอง
    // Glossary อัตโนมัติ: ตรวจศัพท์ที่ Gemini เสนอ (ชั้นที่ 1 + 3) แล้วบันทึกเฉพาะคำใหม่เป็น "ทดลอง" (ทำทีละส่วนข้างบน)
    result.newTerms = newTerms;
    console.log(`📝 จดศัพท์ใหม่ ${newTerms.length} คำ (ทดลอง รอผู้ใช้ตรวจ)`);
  }

  // แคชเฉพาะการแปลทั้งบทในคำขอเดียว · ย่อหน้าหาย → ไม่เก็บ (กดแปลอีกครั้งจะได้ยิงใหม่ ไม่ได้ฉบับที่ขาดกลับมา)
  if (!whole) return result;
  if (result.paragraphs.missing > 0 || result.paragraphs.extra > 0) {
    console.log(`⚠️ ย่อหน้าไม่ตรงต้นฉบับ (${result.paragraphs.sourceCount} → ${result.paragraphs.translationCount}) ไม่เก็บลงแคช`);
    return result;
  }
  await saveTranslation(text, profile, firstContext.contextHash, result.translation, usedModel?.id);
  // พอจดศัพท์ใหม่แล้ว Glossary เปลี่ยน → คีย์แคชของการแปลบทเดิมรอบหน้าจะเปลี่ยนตาม
  // บันทึกคำแปลนี้ไว้ใต้คีย์ใหม่ด้วย (คำแปลนี้ใช้ศัพท์ชุดนั้นอยู่แล้ว) กันการเสียโควตาแปลบทเดิมซ้ำ
  if (result.newTerms.length || profilesSuggested) {
    await saveTranslation(text, profile, (await buildContext(input)).contextHash, result.translation, usedModel?.id);
  }
  return result;
}

const timeText = (ms) => new Date(ms).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
const SKIP_REASON = {
  exhausted: 'โควตาหมด',
  daily: 'ใช้ครบโควตาของวันนี้แล้ว',
  minute: 'ส่งคำขอถี่เกินลิมิตต่อนาที',
  busy: 'เพิ่งตอบว่าคนใช้เยอะ/ไม่ตอบ ระบบพักไว้',
};

// แปลง error เป็น { status, error } สำหรับตอบผู้ใช้ (ภาษาไทย + บอกว่าควรทำอะไรต่อ)
// มีคำแปลค้างที่เก็บไว้แล้ว (partialSaved) → ต่อท้ายว่าแปลได้กี่ย่อหน้า และให้กด "แปลต่อ" · ส่ง partial { count, total } ให้หน้าเว็บ
function toErrorResponse(error) {
  const response = baseErrorResponse(error);
  if (error.partial && error.partialSaved) {
    const { count, total } = error.partial;
    response.error += ` · เก็บส่วนที่แปลแล้ว ${count}/${total} ย่อหน้าไว้ให้แล้ว กด “แปลต่อ” เพื่อแปลเฉพาะส่วนที่เหลือ`;
    response.partial = { count, total };
  }
  return response;
}

function baseErrorResponse(error) {
  if (error.code === 'ABORTED') return { status: 499, error: 'ยกเลิกการแปลแล้ว' };
  if (error.code === 'GEMINI_DISABLED') return { status: 503, error: 'ปิดการเรียก Gemini ไว้ (NMT_DISABLE_GEMINI=1) แปลไม่ได้จนกว่าจะเปิด' };
  // คีย์ส่วนตัว (เฟส 4.5): ไม่มี/ใช้ไม่ได้ → บอกให้ไปใส่คีย์ (needsKey = หน้าเว็บแสดงลิงก์)
  if (['NO_API_KEY', 'API_KEY_INVALID', 'KEY_UNREADABLE', 'KEY_SECRET_MISSING'].includes(error.code)) {
    return { status: error.status ?? 400, error: error.message, needsKey: true };
  }
  if (error.code === 'UNKNOWN_MODEL') return { status: 400, error: 'ไม่รู้จักโมเดลที่เลือก ลองเลือกใหม่หรือใช้ “อัตโนมัติ”' };
  // ผู้ใช้เลือกโมเดลเอง แต่ตัวนั้นใช้ไม่ได้ → ไม่สลับเอง ให้ผู้ใช้ตัดสิน
  if (error.code === 'MODEL_NOT_AVAILABLE') {
    const why = SKIP_REASON[error.reason] ?? 'ใช้ไม่ได้ตอนนี้';
    const when = error.until ? ` (ใช้ได้อีกครั้งราว ${timeText(error.until)} น.)` : '';
    return {
      status: 429,
      error: `${error.model.label} ${why}${when} — เลือก “อัตโนมัติ” ให้ระบบสลับโมเดลให้ หรือเลือกโมเดลอื่น`,
      modelUnavailable: error.model.id,
    };
  }
  // เกลาบท (ก้อน B): ข้อความไทยพร้อมใช้อยู่แล้ว
  if (['REFINE_BAD_RESPONSE', 'NO_TRANSLATION', 'PARAGRAPH_MISMATCH', 'TERMS_BAD_RESPONSE'].includes(error.code) || error.code?.startsWith?.('SURVEY_')) {
    return { status: error.status ?? 500, error: error.message };
  }
  if (error.code === 'MODEL_TIMEOUT') {
    return { status: 504, error: `${error.message} — ลองใหม่อีกครั้ง หรือเลือกโมเดลอื่น` };
  }
  if (error.code === 'ALL_EXHAUSTED') {
    return { status: 429, error: `โควตาฟรีของทุกโมเดลหมดแล้ว ใช้ได้อีกครั้งราว ${timeText(error.resetAt)} น. (เพิ่มเข้าคิวไว้ได้ ระบบจะแปลต่อเองเมื่อโควตากลับมา)` };
  }
  if (error.code === 'ALL_BUSY') {
    const minutes = Math.max(1, Math.ceil((error.busyUntil - Date.now()) / 60_000));
    return { status: 503, error: `ทุกโมเดลที่ยังมีโควตากำลังมีคนใช้เยอะ (พักไว้ไม่ให้เปลืองโควตา) ลองใหม่ในอีกราว ${minutes} นาที` };
  }
  if ([500, 502, 503, 504].includes(error.status) && !error.code) return { status: 503, error: 'Gemini คนใช้เยอะ ให้ลองใหม่ในสักครู่' };
  // โควตาหมด: Google บอกเวลาที่ต้องรอใน message เช่น "Please retry in 5h32m16s"
  // โควตาฟรีรายวันรีเซ็ตตอนเที่ยงคืนเวลาแปซิฟิก (ราว 14:00–15:00 เวลาไทย)
  if (error.status === 429) {
    const wait = /retry in ((?:\d+h)?(?:\d+m)?)/i.exec(error.message ?? '')?.[1];
    const daily = /per day|PerDay/i.test(error.message ?? '');
    const when = wait ? ` (Google ให้รออีกประมาณ ${wait.replace('h', ' ชม. ').replace('m', ' นาที').trim()})` : '';
    return {
      status: 429,
      error: daily
        ? `โควตา Gemini ฟรีของวันนี้หมดแล้ว${when}`
        : `ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่${when}`,
    };
  }
  // ถูกบล็อกได้ทั้งก่อนเริ่ม (EMPTY) และกลางทาง (INCOMPLETE) — เจอจริงกลางทางกับข้อความที่เขียนเอง แปลซ้ำแล้วผ่าน
  if (
    (error.code === 'EMPTY_RESPONSE' || error.code === 'INCOMPLETE_RESPONSE') &&
    /PROHIBITED|SAFETY|BLOCK/i.test(error.finishReason ?? error.message)
  ) {
    return { status: 502, error: 'Gemini ปฏิเสธการแปลบทนี้ (ระบบกรองเนื้อหาของ Google ทุกโมเดลที่ลอง)' };
  }
  if (error.code === 'EMPTY_RESPONSE' || error.code === 'INCOMPLETE_RESPONSE') {
    return { status: 502, error: 'Gemini ส่งคำแปลกลับมาไม่ครบ ลองกดแปลใหม่อีกครั้ง' };
  }
  // stream ขาดกลางทาง (เจอจริงตอน Gemini คนใช้เยอะ: SDK โยน "Incomplete JSON segment at the end")
  if (/Incomplete JSON|ECONNRESET|fetch failed|terminated|socket/i.test(error.message ?? '')) {
    return { status: 502, error: 'การเชื่อมต่อกับ Gemini ขาดกลางทาง (มักเกิดตอนคนใช้เยอะ หรือเน็ตหลุด) ลองใหม่อีกครั้ง' };
  }
  if (error.status === 400 || error.status === 403) {
    // บนเว็บแต่ละคนใส่คีย์เองที่เมนูบัญชี → "คีย์ Gemini" · ในเครื่องใช้คีย์ในไฟล์ .env (ตรวจก่อน 4.8: เดิมบอก .env ทุกที่)
    const where = authEnabled() ? 'ตรวจคีย์ที่เมนูบัญชี → “คีย์ Gemini”' : 'ตรวจ GEMINI_API_KEY ในไฟล์ .env ของ server';
    return { status: 502, error: `Gemini ไม่รับคำขอ (คีย์ไม่ถูกต้อง หรือไม่มีสิทธิ์ใช้โมเดลนี้) ${where}` };
  }
  // error ที่ไม่รู้จัก: บอกเหตุผลได้เฉพาะข้อความไทยที่ระบบเราตั้งเอง · ข้อความภายใน (ฐานข้อมูล/ไลบรารี เป็นอังกฤษ) ไม่ส่งให้ผู้ใช้ ดูใน log ของ server แทน
  const own = /[\u0E00-\u0E7F]/.test(String(error.message ?? ''));
  if (own) return { status: 500, error: `แปลไม่สำเร็จ (${String(error.message).slice(0, 120)}) ลองใหม่อีกครั้ง` };
  // ปุ่ม "แจ้งเรา" มีเฉพาะบนเว็บ (เมนูบัญชี) · ในเครื่องดูสาเหตุได้ในหน้าต่าง server
  const next = authEnabled() ? 'ถ้ายังไม่ได้ กด “แจ้งเรา” ในเมนูบัญชี พร้อมบอกว่าทำอะไรอยู่' : 'ดูสาเหตุในหน้าต่าง server';
  return { status: 500, error: `แปลไม่สำเร็จ ลองใหม่อีกครั้ง (${next})` };
}

module.exports = {
  validateTranslateRequest,
  translateChapter,
  toErrorResponse,
  buildResult,
  modelInfo,
  wantsStyleSuggestion,
  saveStyleSuggestion,
  restoreMissingHeading,
};
