# Claude handoff — NMTranslation

อัปเดต: 4 ตุลาคม 2026 (Asia/Bangkok)

## Workspace และจุดพัก

- ใช้ `D:\Jirawat\Project\L\NMTranslation` เป็น project root ปัจจุบัน ที่อยู่เก่า `D:\L\NMTranslation` เลิกใช้แล้ว
- อ่าน `PROGRESS.md` เพื่อดูเป้าหมายและ decision log; ใช้ไฟล์นี้เป็นสถานะส่งต่อล่าสุด
- HEAD ขณะตรวจ: `ba849c7` — M2: add export-to-txt feature with error/translation state separation
- M0–M2 มีโค้ดครบ: แปลข้อความ, upload .txt, เลือก novel/manga/manhwa, รักษาย่อหน้า, export translation.txt และแยก error ออกจากคำแปล
- M3 OCR, M4 box-fill และ M5 polish/deploy ยังไม่เริ่ม
- มี changes เดิมที่ยังไม่ commit ใน `client/package.json`, `client/package-lock.json`, `client/vite.config.js`, `client/src/index.css`: เพิ่ม Tailwind v4 และแทน global CSS ด้วย import Tailwind/พื้นหลังเข้ม ต้องรักษา changes เหล่านี้ ไม่ reset หรือ revert โดยพลการ
- App.jsx ยังเป็นหน้าแบบพื้นฐาน ไม่ได้ทำ UI ใหม่ด้วย Tailwind; build ผ่านไม่ได้ยืนยันว่าหน้าตา/contrast ทุก control ดีแล้ว

## รันจากที่อยู่ใหม่

PowerShell terminal 1:

```powershell
Set-Location 'D:\Jirawat\Project\L\NMTranslation\server'
node index.js
```

PowerShell terminal 2:

```powershell
Set-Location 'D:\Jirawat\Project\L\NMTranslation\client'
npm run dev
```

เปิด http://localhost:5173; API อยู่ http://localhost:5000 (hardcoded ใน App.jsx)
หากพอร์ต 5173 ถูกใช้ Vite อาจเลือกพอร์ตถัดไป ให้ดู URL ใน terminal
ถ้าหน้าแสดงโปรเจกต์เก่า ให้ตรวจ service worker/clear site data ตาม PROGRESS.md

Node ที่ตรวจ: v24.19.0; node_modules ทั้ง client/server มีอยู่แล้ว
หากต้องติดตั้งใหม่ ใช้ `npm ci` แยกในแต่ละโฟลเดอร์จาก lockfile
Server ต้องรันจากโฟลเดอร์ server เพราะ dotenv โหลด .env ตาม working directory
`server/.env` และ `server/translation_memory.db` มีอยู่ในเครื่องและถูก ignore; อย่าพิมพ์ key หรือคำแปลส่วนตัวใน log/เอกสาร/commit
SQLite path อิง __dirname อยู่แล้ว จึงตาม workspace ใหม่ได้ ไม่ต้องย้าย path ในโค้ด

## ผลตรวจ ณ จุดพัก

- Client: `npm run lint` ผ่าน และ `npm run build` ผ่าน
- Server: `node --check` ผ่านสำหรับ index.js, geminiTranslate.js, database.js และ translationMemory.js
- SQLite native dependency เปิดฐานข้อมูลเดิมได้ (11 records ขณะตรวจ)
- Server เริ่มจากโฟลเดอร์ใหม่ได้; GET /api/hello ตอบ 200
- POST /api/translate ข้อความว่างตอบ 400
- POST ด้วยข้อความที่มี cache ตอบ 200 และคำแปลตรงกับฐานข้อมูล โดยไม่เรียก Gemini
- ยังไม่ได้ทดสอบ Gemini จริง, browser interaction/upload/download หรือ visual UI ในรอบนี้
- `npm test` ใน server เรียก Gemini จริง ไม่ใช่ automated offline suite; อย่ารันเพื่อ smoke test โดยไม่จำเป็น
- โมเดลในโค้ดคือ `gemini-3.6-flash`; ชื่อโมเดล/โควตาใน PROGRESS.md เป็นข้อมูลเดิม ยังไม่ได้ตรวจยืนยันกับผู้ให้บริการในรอบนี้

## งานถัดไป

1. แก้ Translation Memory แยกตาม effective profile: ปัจจุบัน unique/cache key มีแค่ source_text จึงคืนคำแปลผิด profile ได้
2. วาง migration ที่รักษาข้อมูลเก่าไว้ อย่าลบฐานข้อมูลจริง; profile ของข้อมูลเก่าไม่ทราบแน่นอน อย่าสมมติว่าทุกแถวเป็น novel โดยไม่มีนโยบายชัดเจน
3. Normalize/validate profile ให้ตรงกันทั้ง prompt และ cache (รวม default/fallback) และเพิ่ม offline tests ด้วยฐานข้อมูลชั่วคราวกับ Gemini mock
4. ตรวจ UI จริงหลัง Tailwind setup รวม select, textarea, buttons, upload/export และ error state ก่อนทำ UI ต่อหรือ commit ชุดนี้
5. ค่อยเริ่ม M3 เมื่อ cache correctness และจุดพักนี้ได้รับการตรวจเรียบร้อย

## หมายเหตุข้อมูลลับ

พบ key literal ในไฟล์ local `server/note` ที่ถูก ignore และแทนด้วย placeholder แล้วในรอบส่งต่อนี้ ไม่แก้ .env หรือฐานข้อมูล ควรเปลี่ยน key เดิมหากยังใช้งานอยู่ เพราะเคยถูกเก็บเป็นข้อความชัดเจน; อย่าใส่ key ลง repo

ยังไม่มีการ commit/push ในรอบตรวจนี้ ตรวจ `git status`/diff ก่อนเริ่มและรักษางานที่ยังไม่ commit ทั้งหมด
