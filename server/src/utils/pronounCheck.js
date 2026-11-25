// ตัวตรวจสรรพนาม (เฟส 3.10 D · 0 คำขอ) — เตือนอย่างเดียว ไม่แก้ให้
// หาบทพูด/ความคิด (ใน “ ” ‘ ’) ของย่อหน้าที่รู้ว่าใครพูด แล้วเทียบสรรพนามกับโลก/ตารางของตัวละครนั้น
// รู้ว่าใครพูด = นอกเครื่องหมายคำพูดมีชื่อตัวละครที่มีข้อมูลอยู่ชื่อเดียว และไม่ใช่ผู้ฟัง ("พูดกับซันนี่")
//   หรือย่อหน้านี้มีแต่คำพูด และย่อหน้าก่อนเป็นคำบรรยายที่จบด้วยกริยาพูดของตัวละครเดียว ("ฮีโร่ตะโกน") · ไม่แน่ใจ = ไม่เตือน
// กู/มึง: ถ้าไม่มีตัวละครในตารางของบทนี้ที่ใช้คำนี้ = เตือนแม้ไม่รู้ว่าใครพูด
const { splitParagraphs } = require('./paragraphs');
const { aliasNames } = require('../services/characterProfile');
const { ruleFor } = require('../services/pronounRule');

// คำที่คนโลกนั้นไม่พูด (เว้นแต่ตารางของตัวละครอนุญาต) · ตัดคำด้วย Intl.Segmenter ไม่งั้น "ข้าง" จะถูกนับเป็น "ข้า"
const FOREIGN = {
  ancient: ['ฉัน', 'ผม', 'กู', 'มึง', 'นาย', 'คุณ', 'แก'],
  modern: ['ข้า', 'เจ้า'],
};
const WORLD_HINT = { ancient: 'คนโลกโบราณ', modern: 'คนโลกปัจจุบัน' };
const LISTENER = /(?:กับ|ให้|ใส่|หา|ถึง|ต่อ|เรียก|มอง|ถาม|บอก|ตอบ)\s*$/;
const SPEECH = /“[^”]*”|‘[^’]*’/g;
const SAYS = /(?:พูด|กล่าว|เอ่ย|ถาม|ตอบ|ตะโกน|กระซิบ|คิด|บอก|พึมพำ|ร้อง|สบถ|คำราม|ว่า)[^\s“‘]{0,20}\s*[:…]?\s*$/;
const RUDE = ['กู', 'มึง'];
// มีเขา/เธอเป็นคนพูดในย่อหน้า = ชื่อที่เจออาจเป็นแค่คนที่ถูกพูดถึง
const PRONOUN_SAYS = /(?:เขา|เธอ|มัน|หล่อน)(?:จึง|ก็|ได้|แอบ)?\s*(?:พูด|กล่าว|เอ่ย|ถาม|ตอบ|ตะโกน|กระซิบ|คิด|บอก|พึมพำ|ร้อง|สบถ|นึก)/;
// "เจ้านั่น/เจ้าบ้า/เจ้าหนู" = คำเรียกสิ่งที่พูดถึง ไม่ใช่สรรพนามเรียกคู่สนทนา
const CHAO_NOUN = /เจ้า(?:นั่น|นี่|นี้|นั้น|บ้า|หนู|หมอ|ตัว|สิ่ง|โง่|เด็ก|สัตว์|ของ)/g;
const segmenter = new Intl.Segmenter('th', { granularity: 'word' });

const words = (text) => [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment);

// คำที่ตารางของตัวละครอนุญาต (แทนตัว/เรียกคนอื่น/พูดกับบางคน) เช่น "นาย/แก" → นาย, แก
// + คำตามกฎของเรื่อง (ใช้กับคนที่ยังไม่ได้กรอกสรรพนามเอง)
function allowedWords(profile, rule) {
  const byRule = profile.self || profile.others ? {} : ruleFor(rule, profile.world);
  const parts = [byRule.self, byRule.others, profile.self, profile.others, ...(profile.special ?? []).map((s) => s.use)];
  return new Set(parts.flatMap((p) => (p ?? '').split(/[\s/,·]+/)).filter(Boolean));
}

// ตัวละครที่ตรวจได้: มีโลก · names = คำแปลชื่อ + คำแปลของชื่อเรียกอื่น
function checkable(entries, rule) {
  const targetOf = new Map(entries.map((e) => [e.source.toLowerCase(), e.target]));
  const owned = new Set(entries.flatMap(aliasNames).map((n) => n.toLowerCase()));
  return entries
    .filter((e) => e.kind === 'character' && FOREIGN[e.profile?.world] && !owned.has(e.source.toLowerCase()))
    .map((e) => ({
      entry: e,
      names: [e.target, ...aliasNames(e).map((a) => targetOf.get(a.toLowerCase())).filter(Boolean)],
      allowed: allowedWords(e.profile, rule),
    }));
}

// ชื่อนี้อยู่ในคำบรรยายฐานะผู้พูดไหม (มีอย่างน้อยหนึ่งจุดที่ไม่ได้ตามหลังคำว่า กับ/ให้/ถาม…)
function speaksIn(narration, name) {
  for (let at = narration.indexOf(name); at !== -1; at = narration.indexOf(name, at + name.length)) {
    if (!LISTENER.test(narration.slice(0, at))) return true;
  }
  return false;
}

// คำเรียกปนกันในคำพูดเดียว (ไม่ต้องรู้ว่าใครพูด) · ที่มา: บท 17, 18, 23 ปน นาย/คุณ/แก และ พวกเจ้า/พวกคุณ/พวกเธอ (25 พ.ย.)
// เธอ/แก/เขา แบบเอกพจน์ไม่นับ เพราะมักเป็นคนที่สามที่ถูกพูดถึง · คำนามที่มี เจ้า/นาย (เจ้าเล่ห์ เจ้านาย) ตัดออกก่อน
const NOUNS = /เจ้า(?:เล่ห์|นาย|ของ|หน้าที่|ชาย|หญิง|ถิ่น|ภาพ|พ่อ|แม่|ป่า|วัง|สำนัก)|นาย(?:ทหาร|พล|ร้อย|พัน|สิบ|จ้าง|หน้า|ทุน|พราน|อำเภอ)|ผม(?:สี|ยาว|สั้น|ดำ|ขาว|หงอก)|(?:เส้น|เรือน|ทรง)ผม/g;
const MIXES = [
  { words: ['พวกเจ้า', 'พวกคุณ', 'พวกนาย', 'พวกแก'], plus: 'พวกเธอ' },
  { words: ['คุณ', 'นาย'] },
  { words: ['คุณ', 'เจ้า'] },
  { words: ['นาย', 'เจ้า'] },
  { words: ['ผม', 'ฉัน'] },
  { words: ['ฉัน', 'ข้า'] },
  { words: ['ผม', 'ข้า'] },
];
function findMixedHits(text, entries = []) {
  if (!text) return [];
  const names = entries.map((e) => e.target).filter(Boolean).sort((a, b) => b.length - a.length);
  const hits = [];
  splitParagraphs(text).forEach(({ text: paragraph }, index) => {
    const found = new Set();
    for (const quote of paragraph.match(SPEECH) ?? []) {
      // คำพูดซ้อนในความคิด = อาจเป็นคำของคนอื่น ไม่นับ
      const inner = quote.slice(1, -1);
      if (/[“”‘’]/.test(inner)) continue;
      let clean = inner;
      for (const name of names) if (clean.includes(name)) clean = clean.split(name).join(' ');
      const tokens = new Set(words(clean.replace(/พวก(?:เจ้า|คุณ|นาย|แก|เธอ)/g, ' ').replace(NOUNS, ' ').replace(CHAO_NOUN, ' ')));
      // ตัวตัดคำแยก "พวก" + "เธอ" เป็นสองคำในบางประโยค
      const has = (w) => (w.startsWith('พวก') ? clean.includes(w) && !clean.includes(w + 'ร') : tokens.has(w));
      for (const { words: list, plus } of MIXES) {
        const used = list.filter(has);
        if (plus && used.length && has(plus)) used.push(plus);
        if (used.length > 1) found.add(used.join(' / '));
      }
    }
    for (const word of found) hits.push({ index, name: '', word, count: 1, expected: 'คำเรียกปนกันในคำพูดเดียว คนเดียวกันควรใช้คำเดิม' });
  });
  return hits;
}

// คืน [{ index, name, word, count, expected }] · expected = ข้อความบอกว่าตารางให้ใช้อะไร
function findPronounHits(text, entries, rule = null) {
  if (!text || !entries?.length) return [];
  const characters = checkable(entries, rule);
  if (!characters.length) return [];
  const allNames = entries.filter((e) => e.kind === 'character').map((e) => e.target);
  const hits = [];
  const paragraphs = splitParagraphs(text);
  const present = characters.filter((c) => c.names.some((n) => text.includes(n)));
  const rude = present.length ? RUDE.filter((w) => !present.some((c) => c.allowed.has(w))) : [];
  paragraphs.forEach(({ text: paragraph }, index) => {
    const speech = paragraph.match(SPEECH);
    if (!speech) return;
    const tokens = words(speech.join(' ').replace(CHAO_NOUN, ' '));
    const countOf = (word) => tokens.filter((t) => t === word).length;
    for (const word of rude) {
      const count = countOf(word);
      if (count) hits.push({ index, name: '', word, count, expected: 'ไม่มีตัวละครที่มีข้อมูลในบทนี้ใช้คำนี้' });
    }
    let narration = paragraph.replace(SPEECH, ' ');
    const before = paragraphs[index - 1]?.text ?? '';
    if (!narration.trim() && before && !/[“‘]/.test(before) && SAYS.test(before.trim())) narration = before;
    if (PRONOUN_SAYS.test(narration)) return;
    const speakers = characters.filter((c) => c.names.some((n) => speaksIn(narration, n)));
    if (speakers.length !== 1) return;
    // มีชื่อตัวละครอื่นเป็นประธานอยู่ด้วย = ไม่แน่ใจว่าใครพูด
    const [speaker] = speakers;
    if (allNames.some((n) => !speaker.names.some((own) => own.includes(n) || n.includes(own)) && speaksIn(narration, n))) return;
    const { world } = speaker.entry.profile;
    const own = speaker.entry.profile;
    const { self, others } = own.self || own.others ? own : ruleFor(rule, world);
    for (const word of FOREIGN[world]) {
      if (speaker.allowed.has(word) || rude.includes(word)) continue;
      const count = countOf(word);
      if (!count) continue;
      const table = [self && `แทนตัว ${self}`, others && `เรียกคนอื่น ${others}`].filter(Boolean).join(' · ');
      hits.push({ index, name: speaker.entry.target, word, count, expected: [WORLD_HINT[world], table].filter(Boolean).join(': ') });
    }
  });
  return hits;
}

module.exports = { findPronounHits, findMixedHits, FOREIGN };
