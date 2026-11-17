// ขั้นตอนแปลหนึ่งบท ใช้ร่วมกันทั้ง /api/translate (ตอบทีเดียว) และ /api/translate/stream (ทยอยส่ง)
// เรียก gemini ผ่าน object ของโมดูล (ไม่ destructure) เพื่อให้ test แทนที่ด้วย Gemini ปลอมได้
const gemini = require('./geminiTranslate');
const { MODELS } = require('../config/models');
const { getCached, saveTranslation } = require('../db/translationMemory');
const glossaryRepo = require('../db/glossaryRepo');
const { matchEntries, findMissingTerms, findAvoidHits } = require('./glossary');
const { createTermsSplitter, parseTermsJson, validateNewTerms } = require('./termExtraction');
const { postprocessTranslation } = require('../utils/postprocess');
const { splitParagraphs } = require('../utils/paragraphs');

// ตรวจคำขอ คืน { error } (400) หรือ { input }
function validateTranslateRequest(body) {
  const text = body?.text;
  const profile = body?.profile ?? 'novel';
  const seriesId = body?.seriesId ?? null;

  if (typeof text !== 'string' || !text.trim()) return { error: 'กรุณาส่งข้อความที่จะแปล' };
  if (!gemini.PROFILE_NAMES.includes(profile)) return { error: 'profile ไม่ถูกต้อง' };

  let series = null;
  if (seriesId !== null) {
    series = Number.isInteger(seriesId) ? glossaryRepo.getSeries(seriesId) : null;
    if (!series) return { error: 'ไม่พบเรื่องที่เลือก' };
  }
  return { input: { text, profile, series } };
}

// systemInstruction + คีย์แคช จากสถานะ Glossary ตอนนี้
// previousSummary = สรุปของตอนก่อนหน้า (เฟส 3) แนบเป็นบริบท · ขอสรุปตอนนี้ + โน้ตสไตล์ (ครั้งแรก) เฉพาะตอนเลือกเรื่อง
function buildContext({ text, profile, series, previousSummary = '' }) {
  const allEntries = series ? glossaryRepo.listEntries(series.id) : [];
  const glossaryEntries = matchEntries(text, allEntries);
  const collectStyle = wantsStyleSuggestion(series);
  const systemInstruction = gemini.buildSystemInstruction(profile, {
    glossaryEntries,
    styleNote: series?.styleNote ?? '',
    genres: series?.genres ?? [],
    collectTerms: Boolean(series), // จดศัพท์อัตโนมัติเฉพาะตอนเลือกเรื่อง
    previousSummary: series ? previousSummary : '',
    summaryParts: series ? 1 : 0,
    collectStyle,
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
function saveStyleSuggestion(series, style) {
  if (!wantsStyleSuggestion(series) || !style) return null;
  console.log('🎨 ได้โน้ตสไตล์ที่ระบบเสนอ รอผู้ใช้กดใช้/ทิ้ง');
  glossaryRepo.setStyleSuggestion(series.id, style);
  return style;
}

// จำนวนย่อหน้าต้นฉบับ/คำแปล · missing > 0 = AI ตกย่อหน้า (เกิดได้โดยไม่มี error)
function paragraphCounts(sourceText, translation) {
  const sourceCount = splitParagraphs(sourceText).length;
  const translationCount = splitParagraphs(translation).length;
  return { sourceCount, translationCount, missing: Math.max(0, sourceCount - translationCount) };
}

// allEntries = ศัพท์ทั้งเรื่อง ใช้ตรวจคำต้องห้าม (ไม่ส่ง = ไม่ตรวจ)
function buildResult(sourceText, translation, fromCache, glossaryEntries, newTerms, model = null, allEntries = []) {
  const { text, leftovers, questionMarksRestored } = postprocessTranslation(translation, sourceText);
  return {
    translation: text,
    fromCache,
    leftovers,
    questionMarksRestored,
    glossaryUsed: glossaryEntries.length,
    glossaryMissing: findMissingTerms(text, glossaryEntries),
    avoidHits: findAvoidHits(text, allEntries),
    summary: '', // สรุปตอนนี้ (มีเมื่อแปลใหม่และเลือกเรื่องไว้)
    styleSuggestion: null,
    newTerms,
    termsConfirmed: 0,
    model, // { id, label, fallback } หรือ null (แคชเก่าที่ไม่รู้ว่าแปลด้วยอะไร)
    paragraphs: paragraphCounts(sourceText, text),
  };
}

const modelInfo = (id) => (id ? { id, label: MODELS[id]?.label ?? id, fallback: false } : null);

// แปลหนึ่งบท onChunk (ถ้ามี) จะถูกเรียกด้วยคำแปลที่ทยอยมา (ไม่มีส่วนรายการศัพท์ปน) · signal = AbortSignal สำหรับยกเลิก
// onChunk(null) = เริ่มใหม่ (โมเดลก่อนหน้าถูกบล็อกกลางทาง) ผู้รับต้องล้างข้อความที่ขึ้นจอไปแล้ว
// onEvent(event): ข้อมูลสถานะระหว่างแปล เช่น { type: 'attempt', model, previous } (เปลี่ยนโมเดล)
async function translateChapter(input, onChunk, signal, onEvent) {
  const { text, profile, series } = input;
  const context = buildContext(input);

  // input.force = ผู้ใช้กด "แปลใหม่" → ข้ามแคช
  const cached = input.force ? null : getCached(text, profile, [context.contextHash, context.legacyHash]);
  if (cached !== null) {
    console.log('✅ ดึงจาก Cache');
    return buildResult(text, cached.text, true, context.glossaryEntries, [], modelInfo(cached.model), context.allEntries);
  }

  console.log(`🔄 ยิง Gemini ใหม่ (Glossary ${context.glossaryEntries.length} คำ${series ? ', จดศัพท์ใหม่' : ''})`);
  let splitter = createTermsSplitter();
  let usedModel = null;
  const raw = await gemini.translateText(text, profile, {
    systemInstruction: context.systemInstruction,
    signal,
    hiddenStream: Boolean(input.hiddenStream), // คิวแปล: ไม่มีใครเห็นข้อความระหว่างทาง สลับโมเดลกลางทางได้
    onModel: (model) => {
      usedModel = model;
    },
    onAttempt: onEvent ? (info) => onEvent({ type: 'attempt', ...info }) : undefined,
    onRestart: () => {
      splitter = createTermsSplitter();
      onChunk?.(null);
    },
    onChunk: onChunk
      ? (piece) => {
          const visible = splitter.push(piece);
          if (visible) onChunk(visible);
        }
      : undefined,
  });
  if (!onChunk) splitter.push(raw);
  const { rest, translation: rawTranslation, termsRaw, summary, style } = splitter.finish();
  if (onChunk && rest) onChunk(rest);

  const result = buildResult(text, rawTranslation, false, context.glossaryEntries, [], usedModel, context.allEntries);

  if (series) {
    result.summary = summary;
    if (!summary) console.log('ℹ️ Gemini ไม่ได้ส่งสรุปตอนมา');
    result.styleSuggestion = context.collectStyle ? saveStyleSuggestion(series, style) : null;
    // ชั้นที่ 2 (เดิม: ยืนยันอัตโนมัติเมื่อ AI ใช้คำเดิมซ้ำ) ถูกยกเลิก 17 พ.ย. — AI ใช้คำของตัวเองซ้ำได้เสมอ
    // แต่ไม่ได้แปลว่าคำนั้นดี (เช่น มหาเวทฝันร้าย ถูกล็อกตั้งแต่ตอน 0) → ศัพท์ทดลองยังถูกใช้ต่อเพื่อความสม่ำเสมอ
    // แต่จะเป็น "ยืนยันแล้ว" ได้ก็ต่อเมื่อผู้ใช้กด ✓ หรือแก้เอง

    // Glossary อัตโนมัติ: ตรวจศัพท์ที่ Gemini เสนอ (ชั้นที่ 1 + 3) แล้วบันทึกเฉพาะคำใหม่เป็น "ทดลอง"
    const candidates = validateNewTerms(parseTermsJson(termsRaw), {
      sourceText: text,
      translation: result.translation,
      existingSources: context.allEntries.map((e) => e.source),
      rejectedSources: glossaryRepo.listRejected(series.id),
    });
    result.newTerms = glossaryRepo.addAutoEntries(series.id, candidates);
    if (termsRaw === null) console.log('ℹ️ Gemini ไม่ได้ส่งรายการศัพท์มา');
    else console.log(`📝 จดศัพท์ใหม่ ${result.newTerms.length} คำ (ทดลอง รอผู้ใช้ตรวจ)`);
  }

  // ย่อหน้าหาย → ไม่เก็บลงแคช (กดแปลอีกครั้งจะได้ยิงใหม่ ไม่ได้ฉบับที่ขาดกลับมา)
  if (result.paragraphs.missing > 0) {
    console.log(`⚠️ ย่อหน้าหาย ${result.paragraphs.missing} ย่อหน้า (${result.paragraphs.sourceCount} → ${result.paragraphs.translationCount}) ไม่เก็บลงแคช`);
  } else {
    saveTranslation(text, profile, context.contextHash, result.translation, usedModel?.id);
  }
  // พอจดศัพท์ใหม่แล้ว Glossary เปลี่ยน → คีย์แคชของการแปลบทเดิมรอบหน้าจะเปลี่ยนตาม
  // บันทึกคำแปลนี้ไว้ใต้คีย์ใหม่ด้วย (คำแปลนี้ใช้ศัพท์ชุดนั้นอยู่แล้ว) กันการเสียโควตาแปลบทเดิมซ้ำ
  if (result.newTerms.length) {
    saveTranslation(text, profile, buildContext(input).contextHash, result.translation, usedModel?.id);
  }
  return result;
}

// แปลง error เป็น { status, error } สำหรับตอบผู้ใช้
function toErrorResponse(error) {
  if (error.code === 'ABORTED') return { status: 499, error: 'ยกเลิกการแปลแล้ว' };
  if (error.code === 'ALL_EXHAUSTED') {
    const at = new Date(error.resetAt).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
    return { status: 429, error: `โควตาฟรีของทุกโมเดลหมดแล้ว ใช้ได้อีกครั้งราว ${at} น.` };
  }
  if (error.code === 'ALL_BUSY') {
    const minutes = Math.max(1, Math.ceil((error.busyUntil - Date.now()) / 60_000));
    return { status: 503, error: `ทุกโมเดลที่ยังมีโควตากำลังมีคนใช้เยอะ (พักไว้ไม่ให้เปลืองโควตา) ลองใหม่ในอีกราว ${minutes} นาที` };
  }
  if (error.status === 503) return { status: 503, error: 'Gemini คนใช้เยอะ ให้ลองใหม่ในสักครู่' };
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
    return { status: 502, error: 'Gemini ปฏิเสธการแปลบทนี้ (ระบบกรองเนื้อหาของ Google) ลองกดแปลใหม่ หรือแบ่งบทเป็นส่วนเล็กลง' };
  }
  if (error.code === 'EMPTY_RESPONSE' || error.code === 'INCOMPLETE_RESPONSE') {
    return { status: 502, error: 'Gemini ส่งคำแปลกลับมาไม่ครบ ลองกดแปลใหม่อีกครั้ง' };
  }
  // stream ขาดกลางทาง (เจอจริงตอน Gemini คนใช้เยอะ: SDK โยน "Incomplete JSON segment at the end")
  if (/Incomplete JSON|ECONNRESET|fetch failed|terminated|socket/i.test(error.message ?? '')) {
    return { status: 502, error: 'การเชื่อมต่อกับ Gemini ขาดกลางทาง (มักเกิดตอนคนใช้เยอะ) ลองกดแปลใหม่อีกครั้ง' };
  }
  return { status: 500, error: 'แปลไม่สำเร็จ' };
}

module.exports = {
  validateTranslateRequest,
  translateChapter,
  toErrorResponse,
  buildResult,
  modelInfo,
  wantsStyleSuggestion,
  saveStyleSuggestion,
};
