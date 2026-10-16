# NMTranslation

เครื่องมือส่วนตัวสำหรับแปลนิยาย มังงะ และมังฮวา JP/KR/EN → ไทย ด้วย React + Vite, Express, Gemini และ SQLite

Workspace ปัจจุบัน: `D:\Jirawat\Project\L\NMTranslation`

เริ่มอ่าน [CLAUDE.md](CLAUDE.md) สำหรับจุดพักล่าสุด คำสั่งรัน ผลตรวจ และงานถัดไป แล้วอ่าน [PROGRESS.md](PROGRESS.md) สำหรับ milestone และเหตุผลของการตัดสินใจ

M2 มี upload .txt, translation profiles และ export .txt ครบแล้ว งานถัดไปคือ cache ตาม profile และ offline tests ก่อนเริ่ม OCR

รัน `node index.js` ใน `server` และ `npm run dev` ใน `client` คนละ terminal ต้องมี `server/.env` ที่กำหนด GEMINI_API_KEY และติดตั้ง dependencies ในทั้งสองโฟลเดอร์

ตรวจ client ด้วย `npm run lint` และ `npm run build`; `npm test` ใน server ใช้ Gemini จริงและอาจใช้โควตา
