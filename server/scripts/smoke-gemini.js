// ยิง Gemini จริง 1 คำขอ เช็กว่าคีย์ใช้ได้ (เสียโควตา) · รัน: npm run smoke
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const { translateText } = require('../src/services/geminiTranslate');

async function main() {
  try {
    const translation = await translateText('Hello.');

    if (!translation || !translation.trim()) {
      throw new Error('Gemini ไม่ส่งคำแปลกลับมา');
    }

    console.log('Gemini ทำงานแล้ว:', translation);
  } catch (error) {
    console.error('เกิดข้อผิดพลาด:', error.message);
    process.exitCode = 1;
  }
}

main();
