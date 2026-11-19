// ล้างข้อความที่ก๊อปมาจากหน้าเว็บนิยาย (Ctrl+A → Ctrl+C) หรือดึงจากลิงก์ (เฟส 3.7)
// ตัดเฉพาะบรรทัดที่เป็น "ส่วนของเว็บ" ทั้งบรรทัดเท่านั้น (เมนู ปุ่ม ตอนก่อน/ถัดไป ลิขสิทธิ์ของเว็บ)
// ไม่แตะบรรทัดเนื้อเรื่อง: บรรทัดที่มีเครื่องหมายคำพูด หรือยาวเกิน 60 ตัวอักษร ไม่ถูกตัดเลย
const UI_LINES = [
  'home',
  'menu',
  'search',
  'login',
  'log in',
  'sign in',
  'sign up',
  'register',
  'logout',
  'settings',
  'bookmark',
  'bookmarks',
  'share',
  'report',
  'report chapter',
  'comments',
  'comment',
  'reply',
  'like',
  'previous',
  'prev',
  'next',
  'previous chapter',
  'prev chapter',
  'next chapter',
  '« prev',
  'next »',
  '< prev',
  'next >',
  'table of contents',
  'chapter list',
  'chapters',
  'index',
  'back to top',
  'advertisement',
  'sponsored content',
  'read more',
  'novel',
  'novels',
  'genres',
  'ranking',
  'latest',
  'popular',
  'library',
  'dark mode',
  'light mode',
  'font size',
  'a- a+',
  'a a a',
  'loading...',
  'please wait...',
];
const UI_SET = new Set(UI_LINES);

const UI_PATTERNS = [
  /^(?:←|→|«|»|‹|›|<|>|\s|\||-)+$/, // ลูกศร/ตัวคั่นล้วน
  /^(?:https?:\/\/|www\.)\S+$/i, // URL ทั้งบรรทัด
  /^(?:©|\(c\)|copyright\b).{0,58}$/i, // ลิขสิทธิ์ของเว็บท้ายหน้า
  /^all rights reserved\.?$/i,
  /^comments?\s*\(\d+\)$/i, // Comments (23)
  /^\d+\s+comments?$/i,
  /^(?:views?|reads?)\s*[:：]?\s*[\d,.]+[km]?$/i, // Views: 1.2k
  /^tip:\s*you can use left.{0,60}$/i, // ปุ่มลัดของเว็บอ่านนิยาย
  /^use arrow keys.{0,40}$/i,
  /^(?:previous|prev|next)\s+chapter\s*[»>→]?$/i,
  /^(?:read|visit|find|support).{0,80}\b(?:online|free|website|site|original)\b.{0,40}(?:https?:\/\/|www\.)\S+$/i, // "Read this chapter online for free on https://…"
  /^[«<←]?\s*(?:previous|prev)\s*(?:chapter)?\s*\|\s*(?:next)\s*(?:chapter)?\s*[»>→]?$/i, // Prev | Next
];

const MAX_UI_LENGTH = 60; // คำเมนูล้วน
const MAX_PATTERN_LENGTH = 120; // บรรทัดที่ตรงแพตเทิร์น (แพตเทิร์นจำกัดความยาวของตัวเองอีกชั้น)

function isUiLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > MAX_PATTERN_LENGTH) return false;
  if (/[“”"'‘’]/.test(trimmed)) return false; // บทพูด/ความคิดในเรื่อง ไม่ใช่เมนู
  if (trimmed.length <= MAX_UI_LENGTH && UI_SET.has(trimmed.toLowerCase())) return true;
  return UI_PATTERNS.some((pattern) => pattern.test(trimmed));
}

// คืนข้อความที่ตัดบรรทัดเมนูออก + ยุบบรรทัดว่างที่ติดกันเกิน 2 บรรทัด
function cleanWebText(text) {
  if (typeof text !== 'string' || !text) return '';
  const kept = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => !isUiLine(line));
  return kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

module.exports = { cleanWebText, isUiLine };
