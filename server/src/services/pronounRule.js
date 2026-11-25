// กฎสรรพนามของเรื่อง (3.11): ใช้กับตัวละครที่ยังไม่ได้กรอกสรรพนามเอง · เก็บเป็น JSON ใน series.pronoun_rule
// mode: auto = AI เลือกเอง (ไม่ส่งกฎ prompt เหมือนเดิม) · world = กฎสำเร็จรูปตามโลก · custom = ผู้ใช้กำหนดเอง
const MODES = ['auto', 'world', 'custom'];
const PRESET = {
  modern: { self: 'ฉัน/ผม', others: 'นาย/เธอ/คุณ' },
  ancient: { self: 'ข้า', others: 'เจ้า/ท่าน' },
};
const WORLD_NAME = { modern: 'People from the modern/future world', ancient: 'Natives of the ancient/fantasy world' };
const EMPTY = { self: '', others: '' };

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
// “-” หรือสัญลักษณ์ล้วน = ไม่ใช้ช่องนี้ (กันส่ง “-” ให้ AI เป็นสรรพนาม)
const words = (value, max) => (/\p{L}/u.test(text(value, max)) ? text(value, max) : '');
const pair = (value) => ({ self: words(value?.self, 40), others: words(value?.others, 60) });

// ค่าจากหน้าเว็บ/ฐานข้อมูล → กฎที่สะอาด (ผิดรูป = auto) · ค่าที่กรอกเองเก็บไว้แม้สลับไปแบบอื่น กลับมาไม่ต้องกรอกใหม่
function normalizeRule(input) {
  const rule = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  return {
    mode: MODES.includes(rule.mode) ? rule.mode : 'auto',
    modern: pair(rule.modern),
    ancient: pair(rule.ancient),
    note: text(rule.note, 300),
  };
}

function parseRule(raw) {
  try {
    return normalizeRule(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeRule(null);
  }
}

// ไม่มีอะไรต้องเก็บ = '' (ค่าเริ่มต้น)
function serializeRule(rule) {
  const r = normalizeRule(rule);
  const empty = r.mode === 'auto' && !r.note && !r.modern.self && !r.modern.others && !r.ancient.self && !r.ancient.others;
  return empty ? '' : JSON.stringify(r);
}

// คำที่ใช้จริงของโลกหนึ่ง (auto = ว่าง)
function ruleFor(rule, world) {
  if (!rule || !PRESET[world]) return EMPTY;
  if (rule.mode === 'world') return PRESET[world];
  return rule.mode === 'custom' ? rule[world] : EMPTY;
}

// บล็อกใน prompt · '' = ไม่มีกฎ
function rulePrompt(rule) {
  if (!rule || rule.mode === 'auto') return '';
  const lines = Object.keys(PRESET)
    .map((world) => {
      const { self, others } = ruleFor(rule, world);
      const speech = [self && `calls self: ${self}`, others && `calls others: ${others}`].filter(Boolean);
      return speech.length ? `- ${WORLD_NAME[world]}: ${speech.join(' · ')}` : '';
    })
    .filter(Boolean);
  const note = rule.mode === 'custom' ? rule.note : '';
  if (!lines.length && !note) return '';
  return [
    'SERIES PRONOUN RULE (set by the user; it wins over the style note, but a character\'s own row in the CHARACTER VOICE TABLE wins over this rule). ' +
      'Use it for every character who has no pronouns of their own. Decide by the world the speaker was born in, not by where the scene takes place. ' +
      'When several words are given, choose the one that fits the speaker\'s gender, the status of the listener, and the mood of the line, and stay consistent between the same two people.',
    ...lines,
    ...(note ? [`- Extra instruction: ${note}`] : []),
  ].join('\n');
}

module.exports = { PRESET, normalizeRule, parseRule, serializeRule, ruleFor, rulePrompt };
