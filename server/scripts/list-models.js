// แสดงโมเดล Gemini ที่ key นี้ใช้ได้ พร้อมเพดานโทเคนขาเข้า/ขาออก
// เรียกแค่ API รายชื่อโมเดล ไม่ได้สั่งแปล จึงไม่นับโควตาแปล (generate content)
// วิธีใช้ (รันจากโฟลเดอร์ server):  node scripts/list-models.js [คำค้น เช่น flash]
require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

async function main() {
  const filter = (process.argv[2] || '').toLowerCase();
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const rows = [];
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  for await (const model of pager) {
    const id = (model.name || '').replace(/^models\//, '');
    if (!model.supportedActions?.includes('generateContent')) continue;
    if (filter && !`${id} ${model.displayName}`.toLowerCase().includes(filter)) continue;
    rows.push({ id, name: model.displayName, input: model.inputTokenLimit, output: model.outputTokenLimit });
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  console.table(rows);
}

main().catch((error) => {
  console.error('ดึงรายชื่อโมเดลไม่สำเร็จ:', error.status ?? '', error.message);
  process.exit(1);
});
