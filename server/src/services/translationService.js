// ขั้นตอนแปลหนึ่งบท ใช้ร่วมกันทั้ง /api/translate (ตอบทีเดียว) และ /api/translate/stream (ทยอยส่ง)
// เรียก gemini ผ่าน object ของโมดูล (ไม่ destructure) เพื่อให้ test แทนที่ด้วย Gemini ปลอมได้
const gemini = require('./geminiTranslate');
const { getCached, saveTranslation } = require('../db/translationMemory');
const glossaryRepo = require('../db/glossaryRepo');
const { matchEntries, findMissingTerms } = require('./glossary');
const { createTermsSplitter, parseTermsJson, validateNewTerms } = require('./termExtraction');
const { postprocessTranslation } = require('../utils/postprocess');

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
function buildContext({ text, profile, series }) {
  const allEntries = series ? glossaryRepo.listEntries(series.id) : [];
  const glossaryEntries = matchEntries(text, allEntries);
  const systemInstruction = gemini.buildSystemInstruction(profile, {
    glossaryEntries,
    styleNote: series?.styleNote ?? '',
    collectTerms: Boolean(series), // จดศัพท์อัตโนมัติเฉพาะตอนเลือกเรื่อง
  });
  return { allEntries, glossaryEntries, systemInstruction, contextHash: gemini.contextHashFor(systemInstruction) };
}

function buildResult(sourceText, translation, fromCache, glossaryEntries, newTerms) {
  const { text, leftovers, questionMarksRestored } = postprocessTranslation(translation, sourceText);
  return {
    translation: text,
    fromCache,
    leftovers,
    questionMarksRestored,
    glossaryUsed: glossaryEntries.length,
    glossaryMissing: findMissingTerms(text, glossaryEntries),
    newTerms,
    termsConfirmed: 0,
  };
}

// แปลหนึ่งบท onChunk (ถ้ามี) จะถูกเรียกด้วยคำแปลที่ทยอยมา (ไม่มีส่วนรายการศัพท์ปน)
async function translateChapter(input, onChunk) {
  const { text, profile, series } = input;
  const context = buildContext(input);

  const cached = getCached(text, profile, context.contextHash);
  if (cached !== null) {
    console.log('✅ ดึงจาก Cache');
    return buildResult(text, cached, true, context.glossaryEntries, []);
  }

  console.log(`🔄 ยิง Gemini ใหม่ (Glossary ${context.glossaryEntries.length} คำ${series ? ', จดศัพท์ใหม่' : ''})`);
  const splitter = createTermsSplitter();
  const raw = await gemini.translateText(text, profile, {
    systemInstruction: context.systemInstruction,
    onChunk: onChunk
      ? (piece) => {
          const visible = splitter.push(piece);
          if (visible) onChunk(visible);
        }
      : undefined,
  });
  if (!onChunk) splitter.push(raw);
  const { rest, translation: rawTranslation, termsRaw } = splitter.finish();
  if (onChunk && rest) onChunk(rest);

  const result = buildResult(text, rawTranslation, false, context.glossaryEntries, []);

  if (series) {
    // ชั้นที่ 2: ศัพท์ "ทดลอง" ที่บทนี้ใช้ตรงตาม Glossary (บทใหม่ ไม่ใช่แคช) → ยืนยันอัตโนมัติ
    const missing = new Set(result.glossaryMissing.map((m) => m.source));
    const provenIds = context.glossaryEntries
      .filter((e) => e.status === 'trial' && !missing.has(e.source))
      .map((e) => e.id);
    result.termsConfirmed = glossaryRepo.confirmEntries(provenIds);

    // Glossary อัตโนมัติ: ตรวจศัพท์ที่ Gemini เสนอ (ชั้นที่ 1 + 3) แล้วบันทึกเฉพาะคำใหม่เป็น "ทดลอง"
    const candidates = validateNewTerms(parseTermsJson(termsRaw), {
      sourceText: text,
      translation: result.translation,
      existingSources: context.allEntries.map((e) => e.source),
      rejectedSources: glossaryRepo.listRejected(series.id),
    });
    result.newTerms = glossaryRepo.addAutoEntries(series.id, candidates);
    if (termsRaw === null) console.log('ℹ️ Gemini ไม่ได้ส่งรายการศัพท์มา');
    else console.log(`📝 จดศัพท์ใหม่ ${result.newTerms.length} คำ · ยืนยันอัตโนมัติ ${result.termsConfirmed} คำ`);
  }

  saveTranslation(text, profile, context.contextHash, result.translation);
  // พอจดศัพท์ใหม่แล้ว Glossary เปลี่ยน → คีย์แคชของการแปลบทเดิมรอบหน้าจะเปลี่ยนตาม
  // บันทึกคำแปลนี้ไว้ใต้คีย์ใหม่ด้วย (คำแปลนี้ใช้ศัพท์ชุดนั้นอยู่แล้ว) กันการเสียโควตาแปลบทเดิมซ้ำ
  if (result.newTerms.length) {
    saveTranslation(text, profile, buildContext(input).contextHash, result.translation);
  }
  return result;
}

// แปลง error เป็น { status, error } สำหรับตอบผู้ใช้
function toErrorResponse(error) {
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

module.exports = { validateTranslateRequest, translateChapter, toErrorResponse };
