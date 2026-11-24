// กฎสรรพนามของเรื่อง (ตรงกับ server/src/services/pronounRule.js)
export const PRONOUN_PRESET = {
  modern: { self: 'ฉัน/ผม', others: 'นาย/เธอ/คุณ' },
  ancient: { self: 'ข้า', others: 'เจ้า/ท่าน' },
}
export const WORLDS = [
  ['modern', 'โลกปัจจุบัน/อนาคต'],
  ['ancient', 'โลกโบราณ/ฝันร้าย'],
]
export const RULE_MODES = [
  ['auto', 'ให้ AI เลือกเอง', 'AI ดูจากเนื้อเรื่องและสไตล์การเขียน แบบที่ใช้อยู่เดิม'],
  ['world', 'กฎสำเร็จรูปตามโลก', 'คนโลกปัจจุบันพูดแบบหนึ่ง คนโลกโบราณพูดอีกแบบ ใช้ได้ทันที'],
  ['custom', 'กำหนดเอง', 'ใส่คำที่อยากให้ใช้ และคำสั่งเพิ่มได้'],
]
export const EMPTY_RULE = { mode: 'auto', modern: { self: '', others: '' }, ancient: { self: '', others: '' }, note: '' }

// คำที่ตัวละครที่ยังไม่ได้กรอกสรรพนามจะใช้ · null = AI เลือกเอง/ไม่รู้โลก
export function ruleWords(rule, world) {
  const words = rule?.mode === 'world' ? PRONOUN_PRESET[world] : rule?.mode === 'custom' ? rule[world] : null
  return words && (words.self || words.others) ? words : null
}

export const ruleLabel = (rule) => RULE_MODES.find(([key]) => key === (rule?.mode ?? 'auto'))[1]
// กำหนดเองแต่ยังไม่ใส่อะไร = AI ยังเลือกเองอยู่
export const ruleIsBlank = (rule) => rule?.mode === 'custom' && !rule.note?.trim() && !ruleWords(rule, 'modern') && !ruleWords(rule, 'ancient')
