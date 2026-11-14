// แปลไฟล์ .txt หนึ่งไฟล์ด้วย prompt ปัจจุบัน โดยไม่ผ่าน cache/ฐานข้อมูล (ไว้เทียบคุณภาพก่อน/หลังแก้ prompt)
// ⚠️ เรียก Gemini จริง 1 ครั้งต่อไฟล์ (บวก retry ถ้าเจอ 503) — เสียโควตา
// วิธีใช้ (รันจากโฟลเดอร์ server):  node scripts/translate-file.js <input.txt> <output.txt> [profile]
const fs = require('fs');
const { translateText, PROFILE_NAMES } = require('../src/services/geminiTranslate');
const { postprocessTranslation } = require('../src/utils/postprocess');

async function main() {
  const [input, output, profile = 'novel'] = process.argv.slice(2);
  if (!input || !output) {
    console.error('วิธีใช้: node scripts/translate-file.js <input.txt> <output.txt> [profile]');
    process.exit(1);
  }
  if (!PROFILE_NAMES.includes(profile)) {
    console.error(`profile ต้องเป็นหนึ่งใน: ${PROFILE_NAMES.join(', ')}`);
    process.exit(1);
  }

  const text = fs.readFileSync(input, 'utf8');
  const start = Date.now();
  // ผ่าน postprocess เหมือนในเว็บ (เครื่องหมายคำพูด + ตัวตรวจคำหลุด)
  let usedModel = null;
  const raw = await translateText(text, profile, { onModel: (model) => (usedModel = model) });
  const { text: translation, leftovers } = postprocessTranslation(raw, text);
  console.log(`โมเดล: ${usedModel?.label ?? '?'}${usedModel?.fallback ? ' (สำรอง)' : ''}`);
  fs.writeFileSync(output, translation, 'utf8');
  if (leftovers.length) {
    console.log('คำที่อาจยังไม่ได้แปล:', leftovers.map((l) => `${l.text} (บรรทัด ${l.line})`).join(', '));
  }

  const lines = (s) => s.split(/\r?\n/).filter((l) => l.trim()).length;
  console.log(`เสร็จใน ${((Date.now() - start) / 1000).toFixed(1)} วินาที`);
  console.log(`บรรทัดที่มีข้อความ: ต้นฉบับ ${lines(text)} / คำแปล ${lines(translation)}`);
}

main().catch((error) => {
  console.error('แปลไม่สำเร็จ:', error.status ?? '', error.message);
  process.exit(1);
});
