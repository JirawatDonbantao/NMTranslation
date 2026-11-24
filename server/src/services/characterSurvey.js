// AI สำรวจตัวละคร (3.11): อ่านเฉพาะบทที่แปลแล้ว 1 คำขอ → เสนอเพศ โลก บทบาท สรรพนาม สังกัด ให้ผู้ใช้กดรับ
// กันสปอยล์ + กัน AI เติมจากความรู้นอกเรื่อง: ส่งแค่ย่อหน้าที่มีชื่อคนนั้นในบทที่แปลแล้ว ทุกข้อเสนอต้องอ้างย่อหน้า แล้ว server ตรวจซ้ำ
const gemini = require('./geminiTranslate');
const chapterRepo = require('../db/chapterRepo');
const glossaryRepo = require('../db/glossaryRepo');
const { listCharacters } = require('./characterIndex');
const { aliasNames, entriesAt, missingFields, normalizeProfile, normalizeSuggestion } = require('./characterProfile');
const { keepUsed } = require('./termCollector');
const { parseHeading } = require('../utils/chapterTitle');
const { alignParagraphs, splitParagraphs } = require('../utils/paragraphs');

const makeError = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

const MAX_PEOPLE = 25; // ต่อหนึ่งคำขอ
const PER_PERSON = 14;
const PER_CHAPTER = 3;
const MAX_TEXT = 320; // ต่อย่อหน้า
const FIELDS = ['gender', 'world', 'role', 'self', 'others']; // ขาดช่องไหนในนี้จึงควรสำรวจ
const QUOTE = /[“”"‘]/;
const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
const GENDERED = {
  male: /\b(?:he|him|his|himself|man|men|boy|guy|father|son|brother|king|prince|lord|mr|uncle|male)\b/i,
  female: /\b(?:she|her|hers|herself|woman|women|girl|lady|mother|daughter|sister|queen|princess|mrs|ms|miss|aunt|female)\b/i,
};

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cutText = (s) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s);

// ใครสำรวจได้บ้าง: การ์ดหลักที่เจอในบทที่แปลแล้ว · missing = ช่องที่ยังว่าง
// wanted = ติ๊กให้ก่อน (มีช่องว่าง ไม่มีข้อเสนอค้าง และผู้ใช้ไม่เคยกดทิ้ง)
function surveyCandidates(seriesId) {
  return listCharacters(seriesId)
    .filter((c) => c.aliasOf === null && c.chapterCount > 0)
    .map((c) => {
      const missing = missingFields(c.profile).filter((f) => FIELDS.includes(f));
      const refused = Boolean(c.profile?.noSuggest);
      const pending = Boolean(c.profile?.suggested);
      return { id: c.id, source: c.source, target: c.target, imageVersion: c.imageVersion, chapterCount: c.chapterCount, missing, refused, pending, wanted: missing.length > 0 && !refused && !pending };
    })
    .filter((c) => c.missing.length > 0)
    .sort((a, b) => b.chapterCount - a.chapterCount || a.source.localeCompare(b.source));
}

// ย่อหน้าหลักฐานของแต่ละคน: ครั้งแรกที่เจอ + ย่อหน้าที่มีบทพูด กระจายหลายบท
function collectEvidence(seriesId, people) {
  const chapters = chapterRepo.listTexts(seriesId).filter((c) => c.text);
  const numbers = new Map(chapterRepo.listTranslatedSources(seriesId).map((c) => [c.id, c.number]));
  let next = 1;
  return people.map((person) => {
    const names = [person.source, ...aliasNames(person)].sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(?<![A-Za-z])(?:${names.map(escape).join('|')})(?![A-Za-z])`);
    const found = [];
    for (const chapter of chapters) {
      if (!pattern.test(chapter.sourceText)) continue;
      const aligned = alignParagraphs(chapter.sourceText, chapter.text);
      const pairs = aligned.aligned ? aligned.pairs : splitParagraphs(chapter.sourceText).map((p) => ({ source: p.text.trim(), translation: '' }));
      const inChapter = [];
      pairs.forEach((p, i) => {
        if (!pattern.test(p.source) || (i === 0 && parseHeading(p.source))) return; // ชื่อตอนไม่ใช่หลักฐาน
        // บทพูดมักอยู่ย่อหน้าถัดจากที่เอ่ยชื่อ
        const follow = pairs[i + 1];
        const speaks = QUOTE.test(p.source) || (follow && /^["“]/.test(follow.source));
        inChapter.push({ i, score: (found.length + inChapter.length === 0 ? 3 : 0) + (speaks ? 2 : 0), pairs: speaks && follow && !QUOTE.test(p.source) ? [p, follow] : [p] });
      });
      inChapter.sort((a, b) => b.score - a.score || a.i - b.i);
      for (const item of inChapter.slice(0, PER_CHAPTER)) found.push({ ...item, number: numbers.get(chapter.id) ?? 0 });
    }
    // เกินจำนวน → คงบทแรก แล้วเลือกที่มีบทพูด กระจายทั่วเรื่อง
    let chosen = found;
    if (found.length > PER_PERSON) {
      const rest = found.slice(1).sort((a, b) => b.score - a.score || a.number - b.number);
      chosen = [found[0], ...rest.slice(0, PER_PERSON - 1)].sort((a, b) => a.number - b.number || a.i - b.i);
    }
    return {
      person,
      excerpts: chosen.map((item) => ({
        id: next++,
        number: item.number,
        source: cutText(item.pairs.map((p) => p.source).join(' / ')),
        thai: cutText(item.pairs.map((p) => p.translation).filter(Boolean).join(' / ')),
      })),
    };
  });
}

const SURVEY_RULES =
  'CHARACTER SURVEY TASK. You receive excerpts of a web novel, grouped by character: the source (SRC) and its Thai translation (TH), each with an id such as [12]. ' +
  'For each character, report only what the excerpts themselves show. Do NOT use anything you know about this novel from elsewhere, and never mention later events. If the excerpts do not show something, leave it out; a short honest answer is better than a guess.\n' +
  'Answer with a JSON array only, one object per character you can say something about:\n' +
  '{"source": exact heading name, "gender": "male"|"female", "world": "modern" (born in the modern/future world) | "ancient" (born in the ancient/fantasy world), ' +
  '"role": Thai, at most 8 words, who they are and how they speak, ' +
  '"self": the Thai pronoun this character uses for themself in TH, "others": the Thai pronoun(s) this character uses for the listener in TH (at most two, separated by /), ' +
  '"group": source name of the clan or organization, only if an excerpt states the membership, ' +
  '"evidence": [ids of the excerpts that support this answer]}\n' +
  'For self and others, copy words only from lines of TH that this character speaks or thinks; words other people say do not count.';

function buildSurveyRequest(evidence) {
  return evidence
    .filter((e) => e.excerpts.length)
    .map(({ person, excerpts }) => {
      const also = aliasNames(person).length ? ` (also called: ${aliasNames(person).join(', ')})` : '';
      return `## ${person.source}${also}\n${excerpts.map((x) => `[${x.id}] SRC: ${x.source}${x.thai ? `\nTH: ${x.thai}` : ''}`).join('\n')}`;
    })
    .join('\n\n');
}

function parseSurvey(raw) {
  const cleaned = String(raw ?? '').replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  let list = null;
  if (start !== -1 && end > start) {
    try {
      list = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) throw makeError('AI ไม่ได้ส่งผลสำรวจกลับมาในรูปแบบที่อ่านได้ ลองอีกครั้ง', 'SURVEY_BAD_RESPONSE', { status: 502 });
  return list;
}

// ตรวจคำตอบของคนหนึ่ง → ข้อเสนอที่เชื่อได้ หรือ null · profile = ข้อมูลล่าสุดของคนนั้น
function checkAnswer(answer, { person, excerpts }, profile) {
  const ids = new Set((Array.isArray(answer?.evidence) ? answer.evidence : []).map(Number));
  const cited = excerpts.filter((x) => ids.has(x.id));
  if (!cited.length) return null; // ไม่อ้างหลักฐานของคนนี้เลย = ไม่เชื่อ
  const clean = normalizeSuggestion({ ...answer, sameAs: '', firstChapter: null, why: '' });
  if (!clean) return null;
  const source = cited.map((x) => x.source).join('\n');
  const thai = cited.map((x) => x.thai).join('\n');
  if (clean.gender && !GENDERED[clean.gender].test(source)) delete clean.gender;
  const world = profile?.world || clean.world;
  // ตัดคำไทยก่อนเทียบ ไม่งั้น “ข้าง” นับเป็น “ข้า”
  const tokens = new Set([...segmenter.segment(thai)].filter((s) => s.isWordLike).map((s) => s.segment));
  const spoken = (value) => keepUsed((value ?? '').split(/\s*[/,]\s*/).filter((w) => tokens.has(w)).join('/'), thai, world);
  clean.self = spoken(clean.self);
  clean.others = spoken(clean.others);
  if (clean.group && !source.toLowerCase().includes(clean.group.toLowerCase())) clean.group = '';
  if (clean.group && clean.group.toLowerCase() === person.source.toLowerCase()) clean.group = '';
  const empty = new Set(missingFields(profile));
  const kept = Object.fromEntries(Object.entries(clean).filter(([key, value]) => value && empty.has(key)));
  if (!Object.keys(kept).length) return null;
  const best = cited.find((x) => QUOTE.test(x.source)) ?? cited[0];
  const why = `${best.number > 0 ? `บทที่ ${best.number}` : 'ตอนนำ'}: ${best.source.slice(0, 150)}`;
  return normalizeSuggestion({ ...kept, why });
}

const running = new Set(); // เรื่องที่กำลังสำรวจ (กันกดซ้อน)

async function surveyCharacters({ series, ids, modelId = null, signal, onEvent }) {
  if (running.has(series.id)) throw makeError('กำลังสำรวจเรื่องนี้อยู่ รอให้เสร็จก่อน', 'SURVEY_RUNNING', { status: 409 });
  const allowed = new Map(surveyCandidates(series.id).map((c) => [c.id, c]));
  const wanted = [...new Set(ids)].filter((id) => allowed.has(id));
  if (!wanted.length) throw makeError('ไม่มีตัวละครที่ต้องสำรวจ', 'SURVEY_EMPTY', { status: 400 });
  if (wanted.length > MAX_PEOPLE) throw makeError(`สำรวจได้ครั้งละไม่เกิน ${MAX_PEOPLE} คน`, 'SURVEY_TOO_MANY', { status: 400 });
  running.add(series.id);
  try {
    const known = entriesAt(glossaryRepo.listEntries(series.id), chapterRepo.latestTranslated(series.id));
    const evidence = collectEvidence(series.id, wanted.map((id) => known.find((e) => e.id === id)));
    const text = buildSurveyRequest(evidence);
    if (!text) throw makeError('ไม่เจอตัวละครที่เลือกในบทที่แปลแล้ว', 'SURVEY_EMPTY', { status: 400 });
    console.log(`🔎 สำรวจตัวละคร ${wanted.length} คน (${text.length} ตัวอักษร)`);
    let usedModel = null;
    const raw = await gemini.translateText(text, 'novel', {
      systemInstruction: SURVEY_RULES,
      signal,
      onChunk: () => {},
      hiddenStream: true,
      firstChunkMs: 180_000,
      modelId,
      onAttempt: (event) => onEvent?.({ type: 'attempt', ...event }),
      onModel: (model) => {
        usedModel = model;
      },
    });
    const answers = parseSurvey(raw);
    const suggested = [];
    for (const item of evidence) {
      const answer = answers.find((a) => typeof a?.source === 'string' && a.source.trim().toLowerCase() === item.person.source.toLowerCase());
      if (!answer) continue;
      // ผู้ใช้อาจแก้/ลบ/รวมชื่อระหว่างรอ → อ่านล่าสุดก่อนเขียน
      const latest = glossaryRepo.getEntry(item.person.id);
      if (!latest || latest.kind !== 'character') continue;
      const suggestion = checkAnswer(answer, item, latest.profile);
      if (!suggestion) continue;
      glossaryRepo.setProfile(latest.id, normalizeProfile({ ...latest.profile, suggested: suggestion, noSuggest: false }));
      suggested.push(latest.id);
    }
    console.log(`🔎 ได้ข้อเสนอที่ผ่านการตรวจ ${suggested.length}/${wanted.length} คน`);
    return { suggested, asked: wanted.length, model: usedModel };
  } finally {
    running.delete(series.id);
  }
}

module.exports = { MAX_PEOPLE, surveyCandidates, collectEvidence, buildSurveyRequest, parseSurvey, checkAnswer, surveyCharacters };
