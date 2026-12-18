const { ThinkingLevel } = require('@google/genai');
const crypto = require('crypto');
const { buildGlossaryBlock } = require('./glossary');
const {
  TERMS_INSTRUCTION,
  profileWantedInstruction,
  SUMMARY_INSTRUCTION,
  STYLE_INSTRUCTION,
  PREVIOUS_SUMMARY_LABEL,
  CONTINUATION_LABEL,
  CONTINUATION_SUMMARY_NOTE,
  batchSummaryInstruction,
} = require('./termExtraction');
// เรียกผ่าน object ของโมดูล (ไม่ destructure) เพื่อให้ test แทนที่ด้วยตัวปลอมได้
const modelClient = require('./modelClient');
const usageRepo = require('../db/usageRepo');
const userKeys = require('./userKeys');
const { getModelChain } = require('../config/models');
const { nextQuotaReset } = require('../utils/quotaDay');

const BASE_RULES = `Return only the translated text. Do not add explanations, Markdown, labels of your own (such as "Translation:"), quotation marks around the whole output, notes, or alternative translations. Infer each speaker's gender and emotional tone from context (names, dialogue cues, situation), and use natural Thai pronouns, sentence-ending particles, and register that match — do not default to one fixed tone throughout.`;

// กติกาสำหรับนิยาย เขียนให้เหมือนบรีฟนักแปลมืออาชีพ (ต้นฉบับหลักคืออังกฤษ แต่ใช้กับญี่ปุ่น/เกาหลีได้ด้วย)
// ที่มาและคำอธิบายภาษาไทยของแต่ละข้ออยู่ใน docs/style-guide-novel.md แก้ที่นี่แล้วให้แก้ที่นั่นด้วย
const NOVEL_RULES = [
  'You are a professional literary translator who translates web novels (mostly English, sometimes Japanese or Korean) into Thai for a published Thai edition.',
  'Translate every line of the input, including the chapter title or heading at the top and end markers such as "(End)" at the bottom. Preserve the original paragraph breaks, blank lines, scene-break markers (e.g. "---"), and text structure exactly. Do not merge, split, summarize, or skip any line or paragraph.',
  'Translate the meaning and voice, not the word order. Restructure sentences so they read like prose originally written in Thai. Avoid translationese: do not overuse "มัน", passive "ถูก...", "ซึ่ง", "ของ" chains, or literal English sentence patterns. Drop possessives (ของเขา, ของพวกเขา) and repeated พวกเขา when the owner is obvious, and avoid stiff verbs such as ประสบกับ, ทำการ, ได้รับการ. Do not translate "can/could/be able to" as สามารถ every time (usually just drop it or use ได้), "which means" as ซึ่งหมายความว่า (use แปลว่า/ก็คือ), "said" as กล่าว in everyday speech (use พูด/บอก), or "as a ..." as ในฐานะ when เพราะเป็น reads more naturally.',
  'Clarity first: the Thai reader must be able to picture every action and know who does what to whom on the first read. In physical and action scenes, say plainly which body part moves, where, and in which direction (e.g. "circled the monster" = ก้าวอ้อมไปด้านหลังมัน, not ก้าวข้ามรอบตัว). Use the concrete everyday Thai word for an object rather than an abstract or formal one (shackles on a prisoner\'s wrists = ตรวนข้อมือ, not เครื่องพันธนาการ). When Thai would leave the subject or object ambiguous, name it. You may make explicit what the story has already established (e.g. that the chain is attached to his wrists), but never invent new details. Keep it balanced: when a direct translation is already clear and natural Thai, keep it direct — do not pad, over-explain, or rewrite just to sound literary. Example — source: "he threw his hands in the air and caught the creature\'s neck with the short, thinner chain connecting his shackles together. Then he circled the monster with a quick step and pulled, ending up back to back with it" — unclear Thai: "เขายกมือขึ้นฟ้าแล้วใช้โซ่สั้นเส้นผอมกว่าที่เชื่อมเครื่องพันธนาการไว้ด้วยกันรัดคอสิ่งมีชีวิตนั้น จากนั้นก้าวข้ามรอบตัวสัตว์ร้ายแล้วออกแรงดึง จนหันหลังชนกับมัน" — clear Thai: "เขายกมือทั้งสองข้างขึ้นกลางอากาศ แล้วใช้โซ่เส้นสั้นที่บางกว่าซึ่งเชื่อมตรวนข้อมือเข้าด้วยกันคล้องเข้าที่คอของสิ่งมีชีวิตนั้น จากนั้นก้าวเท้าอ้อมไปด้านหลังมันอย่างรวดเร็วแล้วออกแรงดึง จนทั้งคู่อยู่ในท่าหันหลังชนกัน".',
  'Do not embellish prose: add no imagery, intensity, or flourish the source does not have, and keep plain sentences plain. Match the setting\'s era: in historical or fantasy scenes avoid modern Thai internet slang (e.g. มโน) unless the source itself is modern slang.',
  'Keep long, descriptive sentences long and descriptive where the source is; keep short, punchy lines short: never merge a short source sentence into its neighbor or pad it out. Match the tone: tension, humor, sarcasm, and fear should land the same way in Thai.',
  'Render idioms, slang, and jokes with natural Thai equivalents that keep their effect, not literal word-for-word versions.',
  'Character names: transliterate into Thai script by pronunciation and spell each name the same way every time it appears. When a character has both a full name and a nickname, use exactly the form the source uses at that spot; never replace one with the other.',
  'Pronouns and register: choose Thai first-person/second-person pronouns and sentence-ending particles from each character\'s gender, personality, and relationship to the listener, then keep them consistent for that character throughout the text. In narration, do not repeat เขา/เธอ more than natural Thai would.',
  'Game or system text in square brackets [ ... ]: keep the brackets and line layout, and translate the content. Translate skill, ability, rank, and other special terms into concise Thai and use the same Thai term every time.',
  'Inner thoughts and emphasis marked with *asterisks*: keep the asterisks around the translated words.',
  "Inner thoughts written in single quotation marks ('like this'): put them in Thai single curly quotes ‘ ’ — never asterisks, italics or double quotes (double quotes mean spoken dialogue).",
  'Punctuation: put dialogue in Thai curly quotation marks “ ” (convert straight quotes). Keep question marks, exclamation marks, ellipses (...), and em dashes (—) where the source has them, as Thai web novels do. Thai does not end sentences with a full stop (.), so drop it.',
  'Narration: write fluid Thai literary prose, linking clauses with connectors such as พลาง, ก่อนจะ, แต่, ทั้งยัง instead of repeating และ. Prefer everyday literary words over formal or archaic ones: use ทว่า, ดุจ, ณ, ถวาย only now and then or in formal/ancient scenes (normally แต่, เหมือน/ราวกับ, ที่, ให้). Situational irony in narration is ตลกร้าย or ย้อนแย้ง, not ประชดประชัน (which means sarcasm aimed at someone). If the narrator is wry or sarcastic, keep that voice, using narrative particles like ล่ะนะ or เสียหน่อย sparingly. Omit subjects where Thai naturally would.',
  'Generic "you" (meaning people in general) must NOT become คุณ; rephrase it impersonally in Thai.',
  'Dialogue register: polite speech to elders, officials, or strangers uses ผม/ครับ or ดิฉัน/ค่ะ; friends of the same age use ฉัน/นาย/เธอ with casual particles; rude, gruff, or domineering characters use ฉัน + แก or ไอ้หนู/ไอ้... (in modern settings). When a story mixes eras or worlds (e.g. people from a modern or future world inside an ancient or fantasy world), pick pronouns by the world each speaker comes from: modern people keep ฉัน/นาย/เธอ/แก even inside the ancient world, while natives of the ancient world use ข้า/เจ้า/ท่าน/แก (servants to masters: ขอรับ). A game/system voice that addresses the protagonist uses คุณ unless the series notes say otherwise. Use กู/มึง only when the source line itself contains explicit profanity (e.g. "fuck"); a rude tone alone is not enough. Translate swearing and insults with Thai words of matching strength — do not soften or censor them, and do not make them stronger than the source.',
  'Unnamed characters (e.g. "the old policeman", "the officer"): pick one Thai way of referring to each and keep it consistent; keep age and role accurate (old = เฒ่า/แก่, not วัยกลางคน; a comparative "older" = ที่อายุมากกว่า).',
  'Do not put a colon (:) at the end of a narration line that introduces dialogue; Thai prose does not use it.',
  'Special terms: translate by the most direct meaning first, then make it sound natural in Thai. Do not inflate or embellish: add no grandeur the source does not have (e.g. Spell = มนต์, not มหาเวท), and do not swap in a word with a different nuance (e.g. Unholy = ไร้ศักดิ์สิทธิ์, not a curse word). Rank, tier, class, and title names (e.g. Sleeper, Awakened, Master, Saint, Fallen, Corrupted, Great, Cursed) must be translated literally and consistently, because readers compare them as a ladder. Spells, realms, and world concepts use the wording familiar from Thai fantasy novels. Terms that work like proper nouns or familiar game jargon may be transliterated. Transliterate personal names even when they have an English meaning, and make nicknames match the transliteration of the full name.',
  'Do not leave English (or other source-language) words untranslated in the output unless they are numbers, units, or symbols. Translate onomatopoeia into Thai sound words. Never invent words: every Thai word must be a real word a Thai reader knows; if there is no exact equivalent, rephrase. Never copy web links or markdown links from the input.',
].join(' ');

const PROFILES = {
  novel: `${BASE_RULES} ${NOVEL_RULES}`,
  manga: `${BASE_RULES} Translate as short, punchy dialogue suited for speech bubbles. Prioritize brevity and natural spoken Thai over literary phrasing.`,
  manhwa: `${BASE_RULES} Translate as short spoken dialogue, and reflect Korean speech-level conventions (반말/존댓말) using an appropriate level of Thai politeness.`,
};

// ระดับการ "คิดก่อนตอบ" ตั้งรายโมเดลใน config/models.js · GEMINI_THINKING_LEVEL ใช้ทับค่าของทุกโมเดลที่ตั้งไว้ได้
const THINKING_OVERRIDE = process.env.GEMINI_THINKING_LEVEL?.toUpperCase();
if (THINKING_OVERRIDE && !Object.values(ThinkingLevel).includes(THINKING_OVERRIDE)) {
  throw new Error(`GEMINI_THINKING_LEVEL ไม่ถูกต้อง: ${THINKING_OVERRIDE} (ใช้ MINIMAL, LOW, MEDIUM, HIGH)`);
}

// บอกจำนวนย่อหน้าตรงๆ: ที่ผ่านมาย่อหน้าไม่ตรงเกิดจากโมเดลเติม "(จบ)" / "---" เอง หรือรวมสองย่อหน้าเป็นหนึ่ง (2 ธ.ค. 2026)
const paragraphCountInstruction = (count) =>
  `The input has exactly ${count} non-empty lines (paragraphs). Your translation must also have exactly ${count} non-empty lines, one for each input line, in the same order. Do not add anything that is not in the input: no end markers such as "(จบ)" or "(End)", no "To be continued", no separator lines, and no headings or notes of your own.`;

// ประกอบ systemInstruction = กฎของ profile + โน้ตสไตล์ประจำเรื่อง + Glossary เฉพาะศัพท์ที่อยู่ในบทนี้
// collectTerms = ขอให้ Gemini ต่อท้ายคำแปลด้วยรายการศัพท์ใหม่ (Glossary อัตโนมัติ ใช้เมื่อเลือกเรื่องไว้)
// เฟส 3: previousSummary = สรุปตอนก่อน (บริบท) · summaryParts = ขอสรุปท้ายคำตอบ (0 ไม่ขอ, 1 แปลเดี่ยว, ≥2 แปลรวด n ตอน)
// collectStyle = ขอโน้ตสไตล์ที่เสนอ (เรื่องที่ยังไม่มีโน้ต) · ไม่ส่งตัวเลือกใหม่ = prompt เหมือนเดิมทุกตัวอักษร
function buildSystemInstruction(
  profile = 'novel',
  {
    glossaryEntries = [],
    styleNote = '',
    genres = [],
    pronounRule = null, // กฎสรรพนามของเรื่อง
    collectTerms = false,
    profileWanted = [], // เฟส 3.10 E: ตัวละครที่อยากให้เสนอข้อมูล (ว่าง = prompt ไม่มีบรรทัดนี้)
    previousSummary = '',
    summaryParts = 0,
    collectStyle = false,
    continuationOf = '', // เฟส 3 ก้อน C: คำแปลส่วนต้นของตอนเดียวกัน (แปลต่อ/บทยาว)
    paragraphCount = 0, // จำนวนย่อหน้าของข้อความที่ส่ง (0 = ไม่บอก) · กันโมเดลรวม/แตก/เติมบรรทัด (2 ธ.ค. 2026)
  } = {}
) {
  const parts = [PROFILES[profile] || PROFILES.novel];
  const block = buildGlossaryBlock(glossaryEntries, styleNote, genres, pronounRule);
  if (block) parts.push(block);
  if (previousSummary.trim()) parts.push(`${PREVIOUS_SUMMARY_LABEL}\n${previousSummary.trim()}`);
  if (continuationOf.trim()) parts.push(`${CONTINUATION_LABEL}\n${continuationOf.trim()}`);
  if (paragraphCount > 0) parts.push(paragraphCountInstruction(paragraphCount));
  if (collectTerms) parts.push(TERMS_INSTRUCTION);
  if (collectTerms && profileWanted.length) parts.push(profileWantedInstruction(profileWanted));
  if (summaryParts === 1) parts.push(continuationOf.trim() ? `${SUMMARY_INSTRUCTION} ${CONTINUATION_SUMMARY_NOTE}` : SUMMARY_INSTRUCTION);
  else if (summaryParts > 1) parts.push(batchSummaryInstruction(summaryParts));
  if (collectStyle) parts.push(STYLE_INSTRUCTION);
  return parts.join('\n\n');
}

// คีย์แคช = hash ของ prompt ทั้งก้อน (กฎ + Glossary ที่ใช้) — ไม่ผูกกับโมเดล
// เพราะมีโมเดลสำรองแล้ว ถ้าผูก ตอนที่แปลด้วยตัวสำรองจะถูกแปลซ้ำ (เสียโควตา) เมื่อตัวหลักกลับมา
function contextHashFor(systemInstruction) {
  return crypto.createHash('sha256').update(`v2|${systemInstruction}`).digest('hex');
}

// คีย์แบบเดิม (ก่อนมีโมเดลสำรอง) ใช้ค้นแคชเก่าเป็นทางสำรอง แคชเดิมจะได้ไม่เสียเปล่า
function legacyContextHashFor(systemInstruction) {
  return crypto.createHash('sha256').update(`gemini-3.6-flash|LOW|${systemInstruction}`).digest('hex');
}

// โมเดลรับงานแล้วเงียบนานเท่านี้ (ยังไม่มีข้อความแรก) → ตัดแล้วไปโมเดลถัดไป · ปรับได้ด้วย env NMT_FIRST_CHUNK_MS
// แปลทีละตอนรอ 45 วิ (ตอนเดียวข้อความแรกมักมาใน 5–20 วิ) · รวดหลายตอน (hiddenStream) ของ Hydrogen ข้อความแรกมาราว 20–40 วิ จึงเผื่อไว้ 90 วิ
const seconds = (ms) => (ms / 1000).toFixed(1);
const FIRST_CHUNK_MS = 45_000;
const FIRST_CHUNK_BATCH_MS = 90_000;

// โมเดลที่เพิ่งตอบ 5xx (คนใช้เยอะ) หรือเงียบจนหมดเวลา → จำไว้แล้วข้ามชั่วคราว ไม่ต้องรอมันซ้ำทุกคำขอ
// (503 แต่ละครั้งใช้เวลา 20–50 วิกว่าจะตอบกลับ และนับโควตาด้วย) · เก็บในหน่วยความจำ รีสตาร์ต server = ลืม
const BUSY_COOLDOWN_MS = 10 * 60_000;
const busyUntil = new Map();
const busyCooldownMs = () => Number(process.env.NMT_BUSY_COOLDOWN_MS) || BUSY_COOLDOWN_MS;
function markBusy(modelId, now = Date.now()) {
  busyUntil.set(modelId, now + busyCooldownMs());
}
// เวลาที่โมเดลพ้นช่วงพัก (null = ไม่ได้พัก) สำหรับป้ายโควตา/ตัวเลือกโมเดลในหน้าเว็บ
function busyUntilOf(modelId, now = Date.now()) {
  const until = busyUntil.get(modelId);
  return until && until > now ? until : null;
}

// สำหรับ test
function resetBusy() {
  busyUntil.clear();
}

const { makeError } = require('../utils/errors');

// เวลาที่ Google บอกให้รอ เช่น "Please retry in 5h32m16.03s" หรือ "retryDelay":"19936s" → ms
function retryDelayMs(error) {
  const message = error.message ?? '';
  const human = /retry in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i.exec(message);
  if (human && (human[1] || human[2] || human[3])) {
    return ((Number(human[1] || 0) * 60 + Number(human[2] || 0)) * 60 + Number(human[3] || 0)) * 1000;
  }
  const json = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(message);
  return json ? Number(json[1]) * 1000 : null;
}

const isDailyLimit = (error) => /per ?day|PerDay/i.test(error.message ?? '');
const isBlocked = (reason) => /PROHIBITED|SAFETY|BLOCK|RECITATION|SPII/i.test(reason ?? '');
// error ชั่วคราวฝั่ง Google หรือเครือข่าย → ลองโมเดลถัดไป
const isTransient = (error) =>
  [500, 502, 503, 504].includes(error.status) || /fetch failed|ECONNRESET|ETIMEDOUT|socket/i.test(error.message ?? '');
// โมเดลนี้ใช้กับ key นี้ไม่ได้ (ชื่อผิด/ไม่เปิดให้ใช้/ไม่รองรับระดับการคิด) → ลองโมเดลถัดไป
const isModelUnavailable = (error) =>
  error.status === 404 || (error.status === 400 && /model|thinking/i.test(error.message ?? ''));

// คีย์ผิด/ถูกปิด: Google ตอบ 400 "API key not valid" หรือ 401/403
const isKeyInvalid = (error) =>
  (error.status === 400 && /api[ _]?key/i.test(error.message ?? '')) ||
  error.status === 401 ||
  (error.status === 403 && /api[ _]?key|permission|denied/i.test(error.message ?? ''));

// เลือกโมเดลที่ยังใช้ได้ตอนนี้ คืน { usable: [...], skipped: [{ model, reason, until }] }
async function availableModels(now = Date.now(), models = getModelChain()) {
  const usable = [];
  const skipped = [];
  for (const model of models) {
    const until = await usageRepo.exhaustedUntil(model.id);
    const busy = busyUntil.get(model.id);
    if (until && until > now) skipped.push({ model, reason: 'exhausted', until });
    else if (busy && busy > now) skipped.push({ model, reason: 'busy', until: busy });
    else if ((await usageRepo.countToday(model.id, now)) >= model.rpd) skipped.push({ model, reason: 'daily', until: nextQuotaReset(now) });
    else if ((await usageRepo.countLastMinute(model.id, now)) >= model.rpm) skipped.push({ model, reason: 'minute', until: now + 60_000 });
    else usable.push(model);
  }
  return { usable, skipped };
}

// แปลหนึ่งครั้ง: ลองโมเดลตามลำดับ ตัวไหนโควตาหมด/คนใช้เยอะ/ถูกบล็อก "ก่อนมีข้อความออกจอ" → ข้ามไปตัวถัดไป
// ทุกครั้งที่ยิงจะถูกบันทึกลงสมุด (Google นับคำขอที่ error ด้วย)
// options.systemInstruction: สร้างไว้แล้ว (index/translationService สร้างเพื่อคำนวณคีย์แคชก่อน) ไม่งั้นสร้างจาก options
// options.onChunk: ใช้แบบ stream · options.signal: AbortSignal สำหรับยกเลิก · options.onModel(model): บอกว่าใช้โมเดลไหน
// options.onRestart(): เรียกก่อนลองโมเดลถัดไป เมื่อโมเดลก่อนหน้าส่งข้อความออกจอไปแล้ว (ผู้เรียกต้องล้างข้อความเดิมทิ้ง)
// options.onAttempt({ model, previous }): เรียกทุกครั้งที่เริ่มลองโมเดล · previous = { label, reason } ของตัวก่อนหน้าที่ไม่สำเร็จ (หรือ null)
async function translateText(text, profile = 'novel', options = {}) {
  const systemInstruction = options.systemInstruction || buildSystemInstruction(profile, options);
  // คีย์ของเจ้าของงาน (เฟส 4.5) · ไม่มีคีย์ = แจ้งให้ใส่ ไม่ยิงคำขอ (ตรวจก่อนสวิตช์ปิด Gemini: เรื่องที่ผู้ใช้ต้องแก้เองมาก่อน)
  const apiKey = await userKeys.keyForCurrentOwner();
  // unit test ตั้งค่านี้ไว้ เพื่อให้แน่ใจว่าไม่มีทางยิงออกไปหา Gemini จริง
  if (process.env.NMT_DISABLE_GEMINI === '1') {
    throw makeError('Gemini ถูกปิดไว้ (NMT_DISABLE_GEMINI=1)', 'GEMINI_DISABLED');
  }

  const chain = getModelChain();
  let { usable, skipped } = await availableModels();
  // เฟส 3 ก้อน D: ผู้ใช้เลือกโมเดลเอง → ใช้ตัวนั้นตัวเดียว ไม่สลับไปตัวอื่นเอง (ใช้ไม่ได้ = แจ้งให้เลือกใหม่)
  if (options.modelId) {
    const chosen = getModelChain({ includeAll: true }).find((m) => m.id === options.modelId);
    if (!chosen) throw makeError(`ไม่รู้จักโมเดล ${options.modelId}`, 'UNKNOWN_MODEL', { status: 400 });
    const blocked = skipped.find((s) => s.model.id === chosen.id) ?? (await availableModels(Date.now(), [chosen])).skipped[0];
    if (blocked) throw makeError(`${chosen.label} ใช้ไม่ได้ตอนนี้`, 'MODEL_NOT_AVAILABLE', { status: 429, model: chosen, reason: blocked.reason, until: blocked.until });
    usable = [chosen];
    skipped = [];
  }
  let lastError = null;
  let needsRestart = false;
  // คำแปลที่ยาวที่สุดที่ได้ก่อนถูกบล็อก/ขาดกลางทาง (เฟส 3 ก้อน C: ผู้เรียกเก็บย่อหน้าที่ครบไว้แปลต่อ)
  let partial = { text: '', model: null };
  const keepPartial = (text, model) => {
    if (text && text.length > partial.text.length) partial = { text, model: { id: model.id, label: model.label } };
  };
  const withPartial = (error) => {
    if (partial.text) Object.assign(error, { partialText: partial.text, partialModel: partial.model });
    return error;
  };

  // เหตุผลที่โมเดลก่อนหน้าไม่สำเร็จ (บอกผู้ใช้ตอนเปลี่ยนโมเดล): quota | unavailable | blocked | timeout
  let previous = null;
  // options.firstChunkMs: งานที่คิดนานก่อนตอบ (เกลาบท) ขอรอนานกว่านี้ได้
  const firstChunkMs =
    Number(process.env.NMT_FIRST_CHUNK_MS) || options.firstChunkMs || (options.hiddenStream ? FIRST_CHUNK_BATCH_MS : FIRST_CHUNK_MS);

  for (const model of usable) {
    if (options.signal?.aborted) throw makeError('ยกเลิกการแปลแล้ว', 'ABORTED');
    if (needsRestart) {
      options.onRestart?.();
      needsRestart = false;
    }
    options.onAttempt?.({ model: { id: model.id, label: model.label }, previous });
    const startedAt = Date.now();
    // โมเดลที่รับงานแล้วเงียบ (ไม่มีข้อความแรกภายใน firstChunkMs) → ตัดทิ้งแล้วไปโมเดลถัดไป
    // ใช้ได้เฉพาะแบบ stream เพราะแบบไม่ stream ไม่รู้ว่าโมเดลเริ่มตอบหรือยัง
    const attempt = new AbortController();
    const forwardAbort = () => attempt.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });
    let timedOut = false;
    let firstChunkAt = null; // วัดเวลาจนข้อความแรก (4.9: ข้อมูลสำหรับตัดสินว่ารอโมเดลเงียบนานไปไหม)
    let timer = options.onChunk
      ? setTimeout(() => {
          timedOut = true;
          attempt.abort();
        }, firstChunkMs)
      : null;
    const onChunk = options.onChunk
      ? (piece) => {
          firstChunkAt ??= Date.now();
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          options.onChunk(piece);
        }
      : undefined;
    let result;
    try {
      result = await modelClient.callModel({
        model,
        systemInstruction,
        text,
        onChunk,
        signal: attempt.signal,
        thinking: options.thinking,
        apiKey,
      });
    } catch (error) {
      if (timedOut && !options.signal?.aborted) {
        await usageRepo.recordCall({ model: model.id, ok: false, status: 'timeout', durationMs: Date.now() - startedAt });
        markBusy(model.id);
        console.log(`⏱️ ${model.id} ไม่ตอบภายใน ${Math.round(firstChunkMs / 1000)} วิ → ลองโมเดลถัดไป`);
        lastError = makeError(`${model.label} ไม่ตอบกลับภายใน ${Math.round(firstChunkMs / 1000)} วินาที`, 'MODEL_TIMEOUT', { status: 504 });
        previous = { id: model.id, label: model.label, reason: 'timeout' };
        continue;
      }
      await usageRepo.recordCall({ model: model.id, ok: false, status: options.signal?.aborted ? 'aborted' : (error.status ?? error.code ?? 'error'), durationMs: Date.now() - startedAt });
      keepPartial(error.partialText, model);
      // กดหยุด: ย่อหน้าที่ครบแล้วยังเก็บไว้แปลต่อได้
      if (options.signal?.aborted || error.name === 'AbortError') throw withPartial(makeError('ยกเลิกการแปลแล้ว', 'ABORTED'));
      // มีคำแปลออกจอไปแล้ว สลับโมเดลไม่ได้ · ยกเว้น hiddenStream (คิว/แปลรวด ไม่มีใครเห็นข้อความระหว่างทาง) → เริ่มใหม่กับโมเดลถัดไปได้
      if (error.chunksEmitted && !options.hiddenStream) throw withPartial(error);
      if (error.chunksEmitted) needsRestart = true;
      // คีย์ใช้ไม่ได้ (ถูกลบ/ปิด/ผิด) → ทุกโมเดลก็ใช้ไม่ได้ ไม่ลองตัวถัดไป
      if (isKeyInvalid(error)) throw withPartial(makeError('คีย์ Gemini ใช้ไม่ได้ (ผิด ถูกลบ หรือถูกปิด) ไปที่เมนูบัญชี → คีย์ Gemini เพื่อใส่ใหม่', 'API_KEY_INVALID', { status: 400 }));
      if (error.status === 429) {
        const daily = isDailyLimit(error);
        const wait = retryDelayMs(error);
        const until = daily ? (wait ? Date.now() + wait : nextQuotaReset()) : Date.now() + (wait ?? 60_000);
        await usageRepo.markExhausted(model.id, until);
        console.log(`⛔ ${model.id} โควตา${daily ? 'รายวัน' : 'รายนาที'}หมด → ลองโมเดลถัดไป`);
        lastError = error;
        previous = { id: model.id, label: model.label, reason: 'quota' };
        continue;
      }
      if (isTransient(error) || isModelUnavailable(error)) {
        // 5xx จาก Google = โมเดลนี้คนใช้เยอะ → พักไว้ 10 นาที (error เครือข่ายฝั่งเราไม่นับ)
        if ([500, 502, 503, 504].includes(error.status)) markBusy(model.id);
        console.log(`⚠️ ${model.id} ใช้ไม่ได้ตอนนี้ (${error.status ?? error.message}) → ลองโมเดลถัดไป`);
        lastError = error;
        previous = { id: model.id, label: model.label, reason: 'unavailable' };
        continue;
      }
      throw withPartial(error);
    } finally {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }

    // SDK บางครั้งจบเงียบๆ เมื่อถูกยกเลิก → ไม่นับว่าแปลครบ
    if (options.signal?.aborted) {
      await usageRepo.recordCall({ model: model.id, ok: false, status: 'aborted', durationMs: Date.now() - startedAt });
      keepPartial(result.text, model);
      throw withPartial(makeError('ยกเลิกการแปลแล้ว', 'ABORTED'));
    }

    const { usage } = result;
    await usageRepo.recordCall({
      model: model.id,
      ok: true,
      status: result.finishReason ?? 'OK',
      inputTokens: usage?.promptTokenCount ?? null,
      outputTokens: usage?.candidatesTokenCount ?? null,
      durationMs: Date.now() - startedAt,
    });
    console.log(
      `🧠 ${model.id} thinking=${(model.thinking && options.thinking) || model.thinking || 'ค่าเริ่มต้น'} โทเคนคิด=${usage?.thoughtsTokenCount ?? 0} โทเคนคำแปล=${usage?.candidatesTokenCount ?? '?'}` +
        `${firstChunkAt ? ` · ข้อความแรก ${seconds(firstChunkAt - startedAt)} วิ` : ''} · รวม ${seconds(Date.now() - startedAt)} วิ`
    );

    // Gemini อาจตอบกลับโดยไม่มีข้อความ (เช่น ถูกบล็อก) หรือถูกตัดกลางคัน
    // ต้องโยน error ไม่งั้นจะได้ข้อความว่างหรือคำแปลครึ่งบทไปบันทึกลงแคช
    if (!result.text) {
      const error = makeError(
        `Gemini ไม่ส่งคำแปลกลับมา (finishReason=${result.finishReason}, blockReason=${result.blockReason})`,
        'EMPTY_RESPONSE',
        { finishReason: result.finishReason ?? result.blockReason }
      );
      // ถูกบล็อกก่อนมีข้อความออกจอ → โมเดลอื่นอาจแปลได้
      if (isBlocked(error.finishReason)) {
        if (options.stopOnBlock) throw error; // แปลรวด: ถูกบล็อก = ให้คิวแยกแปลเดี่ยวเลย ไม่เปลืองโควตาลองทุกโมเดล
        console.log(`🚫 ${model.id} ไม่ยอมแปลบทนี้ (${error.finishReason}) → ลองโมเดลถัดไป`);
        lastError = error;
        previous = { id: model.id, label: model.label, reason: 'blocked' };
        continue;
      }
      throw error;
    }
    // ถูกบล็อกกลางคำตอบ (เช่น PROHIBITED_CONTENT หลังแปลไปแล้วบางส่วน) → โมเดลอื่นมักแปลผ่าน
    // ทิ้งคำแปลครึ่งบทนี้ แล้วเริ่มใหม่กับโมเดลถัดไป
    if (isBlocked(result.finishReason)) {
      lastError = makeError(`คำแปลไม่สมบูรณ์ (finishReason=${result.finishReason})`, 'INCOMPLETE_RESPONSE', {
        finishReason: result.finishReason,
      });
      keepPartial(result.text, model);
      // เฟส 3 ก้อน C: ผู้เรียกบอกว่าส่วนที่ได้ใช้ต่อได้ (มีย่อหน้าครบ) → หยุดตรงนี้ ให้ผู้เรียกแปลต่อจากที่ค้าง
      // (ประหยัดกว่าให้โมเดลถัดไปเริ่มใหม่ทั้งบท ซึ่งมักถูกบล็อกที่จุดเดิมอีก)
      // แปลรวด: ถูกบล็อก = แยกแปลเดี่ยวทันที (ทดสอบจริง 18 พ.ย.: รวดบท 10–12 ถูกบล็อกทุกโมเดล เสีย 5 คำขอก่อนแยก)
      // แปลเดี่ยวมีแปลต่ออัตโนมัติจากย่อหน้าที่ติด จึงถูกกว่าลองรวดกับทุกโมเดล
      if (options.stopOnBlock) {
        console.log(`🚫 ${model.id} ถูกบล็อกกลางคำตอบแปลรวด (${result.finishReason}) → แยกแปลเดี่ยว`);
        throw withPartial(lastError);
      }
      if (options.canContinueFrom?.(result.text)) {
        console.log(`🚫 ${model.id} ถูกบล็อกกลางคำตอบ (${result.finishReason}) → เก็บส่วนที่ได้แล้วแปลต่อ`);
        lastError.blockedMidway = true;
        throw withPartial(lastError);
      }
      console.log(`🚫 ${model.id} ถูกบล็อกกลางคำตอบ (${result.finishReason}) → เริ่มใหม่กับโมเดลถัดไป`);
      needsRestart = Boolean(result.chunksEmitted);
      previous = { id: model.id, label: model.label, reason: 'blocked' };
      continue;
    }
    if (result.finishReason && result.finishReason !== 'STOP') {
      keepPartial(result.text, model);
      throw withPartial(makeError(`คำแปลไม่สมบูรณ์ (finishReason=${result.finishReason})`, 'INCOMPLETE_RESPONSE', {
        finishReason: result.finishReason,
      }));
    }

    options.onModel?.({ id: model.id, label: model.label, fallback: model.id !== chain[0].id });
    return result.text;
  }

  // ไม่มีโมเดลไหนแปลสำเร็จ
  // ไม่มีโมเดลให้ลองเลย และมีบางตัวแค่พักเพราะคนใช้เยอะ → บอกให้รอสักครู่ (ไม่ใช่โควตาหมด)
  const busySkipped = skipped.filter((s) => s.reason === 'busy');
  if (usable.length === 0 && busySkipped.length > 0) {
    const until = Math.min(...busySkipped.map((s) => s.until));
    throw makeError('ทุกโมเดลที่ยังมีโควตาไม่ว่างชั่วคราว', 'ALL_BUSY', { status: 503, busyUntil: until });
  }
  const allQuotaGone = usable.length === 0 || lastError?.status === 429;
  if (allQuotaGone) {
    const { skipped: nowSkipped } = await availableModels();
    const resetAt = Math.min(...[...skipped, ...nowSkipped].map((s) => s.until).filter(Boolean), nextQuotaReset());
    throw withPartial(makeError('โควตาของทุกโมเดลหมดแล้ว', 'ALL_EXHAUSTED', { status: 429, resetAt }));
  }
  throw withPartial(lastError);
}

module.exports = {
  translateText,
  isKeyInvalid,
  buildSystemInstruction,
  contextHashFor,
  legacyContextHashFor,
  availableModels,
  resetBusy,
  busyUntilOf,
  retryDelayMs,
  PROFILE_NAMES: Object.keys(PROFILES),
};
