// เฟส 3.8 C (ตัวเลือก): ปุ่ม "ขอ AI ช่วยย่อหน้านี้" · แปลย่อหน้าเดียว (+1 คำขอ) แล้วคืนเป็นข้อเสนอ ไม่บันทึกเอง
// ใช้ตอนแปลเองแล้วติดบางย่อหน้า หรืออยากได้อีกสำนวนของย่อหน้าที่ AI แปลไว้
// บริบท: 2 ย่อหน้าก่อนหน้า (ต้นฉบับ + คำแปลปัจจุบันถ้ามี) + Glossary/ตารางสรรพนาม + โน้ตสไตล์ + สรุปตอนก่อน
const gemini = require('./geminiTranslate');
const glossaryRepo = require('../db/glossaryRepo');
const { matchEntries } = require('./glossary');
const { entriesAt } = require('./characterProfile');
const { splitParagraphs } = require('../utils/paragraphs');
const { postprocessTranslation } = require('../utils/postprocess');

const CONTEXT_PARAGRAPHS = 2;
const makeError = (message, code, extra = {}) => Object.assign(new Error(message), { code }, extra);

const SINGLE_RULE =
  'SINGLE PARAGRAPH TASK: the input is exactly one paragraph from the middle of a chapter. Translate only that paragraph into one line of Thai. ' +
  'Do not translate or repeat the context, do not add a chapter title, terms list, or summary.';

// untranslated = เลขย่อหน้าที่ยังไม่ได้แปล (ตอนแปลเอง) → ไม่ใช้เป็นตัวอย่างคำแปล
async function buildRequest({ chapter, series, index, untranslated = [], previousSummary = '', chapterNumber = null }) {
  const source = splitParagraphs(chapter.sourceText);
  if (!source[index]) throw makeError('ไม่พบย่อหน้านี้', 'BAD_INDEX', { status: 400 });
  const current = splitParagraphs(chapter.editedTranslation ?? chapter.aiTranslation ?? '');
  const skip = new Set(untranslated);
  const context = [];
  for (let i = Math.max(0, index - CONTEXT_PARAGRAPHS); i < index; i++) {
    const thai = current.length === source.length && !skip.has(i) ? current[i]?.text.trim() : '';
    context.push(`SRC: ${source[i].text.trim()}${thai ? `\nTH: ${thai}` : ''}`);
  }
  const paragraph = source[index].text.trim();
  const entries = series ? matchEntries(`${context.join('\n')}\n${paragraph}`, entriesAt(await glossaryRepo.listEntries(series.id), chapterNumber)) : [];
  const parts = [
    gemini.buildSystemInstruction('novel', {
      glossaryEntries: entries,
      styleNote: series?.styleNote ?? '',
      genres: series?.genres ?? [],
      pronounRule: series?.pronounRule ?? null,
      previousSummary: series ? previousSummary : '',
    }),
    SINGLE_RULE,
  ];
  if (context.length) {
    parts.push(`PRECEDING PARAGRAPHS (context only; match their names, pronouns and tone):\n${context.join('\n\n')}`);
  }
  return { systemInstruction: parts.join('\n\n'), text: paragraph };
}

async function suggestParagraph({ chapter, series, index, untranslated, previousSummary, chapterNumber = null, modelId = null, signal, onEvent }) {
  const { systemInstruction, text } = await buildRequest({ chapter, series, index, untranslated, previousSummary, chapterNumber });
  let usedModel = null;
  const raw = await gemini.translateText(text, 'novel', {
    systemInstruction,
    signal,
    onChunk: () => {},
    hiddenStream: true,
    modelId,
    onAttempt: (event) => onEvent?.({ type: 'attempt', ...event }),
    onModel: (model) => {
      usedModel = model;
    },
  });
  const oneLine = String(raw ?? '')
    .replace(/\s*\r?\n+\s*/g, ' ')
    .trim();
  const suggestion = postprocessTranslation(oneLine, text).text.trim();
  if (!suggestion) throw makeError('AI ไม่ได้ส่งคำแปลกลับมา ลองอีกครั้ง', 'EMPTY', { status: 502 });
  return { index, text: suggestion, model: usedModel };
}

module.exports = { suggestParagraph, buildRequest };
