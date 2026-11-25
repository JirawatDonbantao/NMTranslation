// สำนวนที่เตือนของแต่ละเรื่อง: ชุดของระบบ (utils/styleCheck.js) + ที่ผู้ใช้เพิ่ม/แก้/ปิด · เก็บเป็น JSON ใน series.style_rules
// เก็บเฉพาะที่ต่างจากระบบ [{ word, max, hint, except, off }] · ชุดของระบบเปลี่ยนภายหลัง เรื่องที่ไม่ได้แก้ได้ของใหม่เอง
const { STYLE_RULES } = require('../utils/styleCheck');
const { parseAvoid } = require('./glossary');

const LIMITS = { word: 40, hint: 100, except: 20, exceptWord: 60, max: 50, custom: 50 };
const SHORT = 3; // สั้นกว่านี้มักติดอยู่ในคำอื่น

const oneLine = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
// "สระอำ" ที่พิมพ์แยกเป็นสองตัว → ตัวเดียว (คำแปลใช้แบบนี้)
const cleanWord = (value, max) => oneLine(value, max).normalize('NFC').replace(/ํา/g, 'ำ');

// ค่าจากหน้าเว็บ → { rule } หรือ { error }
function validateRule(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'ข้อมูลสำนวนไม่ถูกต้อง' };
  if (typeof input.word !== 'string' || /[\r\n]/.test(input.word.trim())) return { error: 'สำนวนต้องเป็นข้อความบรรทัดเดียว' };
  const word = cleanWord(input.word, LIMITS.word + 1);
  if ([...word].length < 2 || !/[\p{L}]/u.test(word)) return { error: 'สำนวนต้องมีอย่างน้อย 2 ตัวอักษร' };
  if (word.length > LIMITS.word) return { error: `สำนวนยาวเกิน ${LIMITS.word} ตัว` };
  // ขึ้นต้นด้วยสระ/วรรณยุกต์ที่เกาะตัวหน้า = ตัดคำมาผิด
  if (/^\p{M}/u.test(word)) return { error: 'สำนวนขึ้นต้นด้วยสระหรือวรรณยุกต์ไม่ได้ เลือกให้ครบคำ' };
  if (!Number.isInteger(input.max) || input.max < 0 || input.max > LIMITS.max) return { error: `จำนวนที่ยอมให้ใช้ต้องเป็นเลข 0–${LIMITS.max}` };
  if (input.except !== undefined && (!Array.isArray(input.except) || !input.except.every((w) => typeof w === 'string'))) return { error: 'คำยกเว้นไม่ถูกต้อง' };
  const except = [...new Set((input.except ?? []).map((w) => cleanWord(w, LIMITS.exceptWord + 1)).filter(Boolean))];
  if (except.length > LIMITS.except) return { error: `คำยกเว้นได้ไม่เกิน ${LIMITS.except} คำ` };
  const long = except.find((w) => w.length > LIMITS.exceptWord);
  if (long) return { error: `คำยกเว้น “${long.slice(0, 20)}…” ยาวเกิน ${LIMITS.exceptWord} ตัว` };
  const wrong = except.find((w) => w === word || !w.includes(word));
  if (wrong) return { error: `คำยกเว้น “${wrong}” ต้องยาวกว่าและมี “${word}” อยู่ข้างใน` };
  return { rule: { word, max: input.max, hint: oneLine(input.hint, LIMITS.hint), except, off: input.off === true } };
}

// ข้อความในฐานข้อมูล → รายการที่สะอาด (ผิดรูป/ซ้ำ = ทิ้ง)
function parseRules(raw) {
  let list;
  try {
    list = JSON.parse(raw || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.map((r) => validateRule(r).rule).filter((r) => r && !seen.has(r.word) && seen.add(r.word));
}
const serializeRules = (rules) => (rules.length ? JSON.stringify(rules) : '');

const builtinOf = (word) => STYLE_RULES.find((r) => r.word === word) ?? null;
const same = (a, b) => a.max === b.max && a.hint === b.hint && !a.off && a.except.join('\n') === (b.except ?? []).join('\n');

// รายการที่ใช้จริง (รวมที่ปิดไว้) · builtin = ของระบบ · changed = ผู้ใช้แก้ของระบบ
function effectiveRules(saved = []) {
  const byWord = new Map(saved.map((r) => [r.word, r]));
  const system = STYLE_RULES.map((r) => ({ ...r, off: false, ...byWord.get(r.word), builtin: true, changed: byWord.has(r.word) }));
  const custom = saved.filter((r) => !builtinOf(r.word)).map((r) => ({ ...r, builtin: false, changed: false }));
  return [...system, ...custom];
}
const activeRules = (saved) => effectiveRules(saved).filter((r) => !r.off);

// ศัพท์ในคลังชนะเสมอ: คำแปลที่คลังสั่งให้ใช้ ห้ามถูกเตือน · คำห้ามใช้เตือนอยู่แล้ว ห้ามเตือนซ้ำ
// คืนข้อความ error หรือ null
function conflictWith(word, entries) {
  const target = entries.find((e) => e.target === word);
  if (target) return `“${word}” เป็นคำแปลในคลังศัพท์ของ ${target.source} อยู่ ศัพท์สั่งให้ใช้คำนี้ จึงตั้งเป็นสำนวนไม่ได้`;
  const avoid = entries.find((e) => parseAvoid(e.avoid).includes(word));
  if (avoid) return `“${word}” เป็นคำห้ามใช้ของ ${avoid.source} อยู่ ระบบเตือนให้แล้ว`;
  return null;
}

// บันทึกหนึ่งสำนวน · previous = คำเดิม (เปลี่ยนคำของที่เพิ่มเอง) · isNew = เพิ่มใหม่ ห้ามทับของเดิม
// คืน { saved } หรือ { error, status }
function putRule(saved, input, { previous = null, isNew = false, entries = [] } = {}) {
  const { rule, error } = validateRule(input);
  if (error) return { error, status: 400 };
  const exists = (word) => Boolean(builtinOf(word)) || saved.some((r) => r.word === word);
  if (previous !== null && !exists(previous)) return { error: 'ไม่พบสำนวนเดิม (อาจถูกลบไปแล้ว)', status: 404 };
  const renamed = previous !== null && previous !== rule.word;
  if (renamed && builtinOf(previous)) return { error: 'สำนวนของระบบเปลี่ยนคำไม่ได้ ปิดแล้วเพิ่มคำใหม่แทน', status: 400 };
  if ((isNew || renamed) && exists(rule.word)) return { error: `มีสำนวน “${rule.word}” อยู่แล้ว`, status: 409 };
  const conflict = isNew || renamed ? conflictWith(rule.word, entries) : null;
  if (conflict) return { error: conflict, status: 409 };
  const at = saved.findIndex((r) => r.word === (previous ?? rule.word));
  const builtin = builtinOf(rule.word);
  let next;
  if (builtin && same(rule, builtin)) next = saved.filter((r) => r.word !== rule.word); // เหมือนของระบบ = ไม่ต้องเก็บ
  else if (at >= 0) next = saved.map((r, i) => (i === at ? rule : r));
  else next = [...saved, rule];
  if (next.filter((r) => !builtinOf(r.word)).length > LIMITS.custom) return { error: `เพิ่มสำนวนได้ไม่เกิน ${LIMITS.custom} คำต่อเรื่อง`, status: 400 };
  return { saved: next, rule };
}

module.exports = { LIMITS, SHORT, validateRule, parseRules, serializeRules, effectiveRules, activeRules, builtinOf, conflictWith, putRule };
