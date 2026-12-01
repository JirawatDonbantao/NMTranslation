// เฟส 3.10 F: ปุ่ม "ให้ AI หาตัวละคร/ศัพท์ในบทนี้" (+1 คำขอ) ใช้ตอนแปลเอง ซึ่งไม่มีการจดศัพท์อัตโนมัติ
// ส่งต้นฉบับ + คำแปลที่พิมพ์แล้ว → ได้รายการศัพท์/ข้อมูลตัวละคร เข้าเป็น "รอตรวจ" ไม่แตะคำแปล
const gemini = require('./geminiTranslate');
const chapterRepo = require('../db/chapterRepo');
const glossaryRepo = require('../db/glossaryRepo');
const { matchEntries, buildGlossaryBlock } = require('./glossary');
const { TERMS_MARKER, TERMS_INSTRUCTION, profileWantedInstruction } = require('./termExtraction');
const { wantedProfiles, entriesAt } = require('./characterProfile');
const { collectTerms } = require('./termCollector');
const { splitParagraphs } = require('../utils/paragraphs');

const makeError = (message, code, extra = {}) => Object.assign(new Error(message), { code }, extra);

const FIND_RULE =
  'TERM FINDING TASK: you receive one chapter of a web novel as numbered paragraphs (SRC), some with the Thai translation written by the user (TH). ' +
  'Do not translate the chapter. Output only the term list described below, starting with its marker line. ' +
  'For "target" and pronouns use exactly the Thai in TH when the term or character appears there; otherwise propose the Thai a professional novel translator would use.';

async function buildRequest({ chapter, series, untranslated = [] }) {
  const source = splitParagraphs(chapter.sourceText);
  const typed = splitParagraphs(chapter.editedTranslation ?? chapter.aiTranslation ?? '');
  const skip = new Set(untranslated);
  const aligned = typed.length === source.length;
  const thai = source.map((_, i) => (aligned && !skip.has(i) ? typed[i].text.trim() : ''));
  const entries = matchEntries(chapter.sourceText, entriesAt(await glossaryRepo.listEntries(series.id), chapter.id ? await chapterRepo.numberAt(chapter.id) : null));
  const wanted = wantedProfiles(entries);
  const parts = [FIND_RULE];
  const block = buildGlossaryBlock(entries, series.styleNote ?? '', series.genres ?? [], series.pronounRule ?? null);
  if (block) parts.push(block);
  parts.push(TERMS_INSTRUCTION);
  if (wanted.length) parts.push(profileWantedInstruction(wanted));
  const text = source.map((p, i) => `[${i}] SRC: ${p.text.trim()}${thai[i] ? `\nTH: ${thai[i]}` : ''}`).join('\n');
  return { systemInstruction: parts.join('\n\n'), text, translation: thai.filter(Boolean).join('\n'), allTranslated: thai.every(Boolean) };
}

async function findChapterTerms({ chapter, series, untranslated, modelId = null, signal, onEvent }) {
  const request = await buildRequest({ chapter, series, untranslated });
  let usedModel = null;
  const raw = String(
    (await gemini.translateText(request.text, 'novel', {
      systemInstruction: request.systemInstruction,
      signal,
      onChunk: () => {},
      hiddenStream: true,
      modelId,
      onAttempt: (event) => onEvent?.({ type: 'attempt', ...event }),
      onModel: (model) => {
        usedModel = model;
      },
    })) ?? ''
  );
  const at = raw.indexOf(TERMS_MARKER);
  const termsRaw = at === -1 ? raw : raw.slice(at + TERMS_MARKER.length);
  if (!/\[[\s\S]*\]/.test(termsRaw)) throw makeError('AI ไม่ได้ส่งรายการศัพท์กลับมา ลองอีกครั้ง', 'TERMS_BAD_RESPONSE', { status: 502 });
  const result = await collectTerms({
    series,
    termsRaw,
    sourceText: chapter.sourceText,
    translation: request.translation,
    allEntries: await glossaryRepo.listEntries(series.id),
    requireTarget: request.allTranslated,
  });
  return { ...result, model: usedModel };
}

module.exports = { findChapterTerms, buildRequest };
