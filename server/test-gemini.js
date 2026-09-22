const { translateText } = require('./src/services/geminiTranslate');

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
