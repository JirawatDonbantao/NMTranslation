# NMT (NMTranslation) — Progress & Knowledge Log

## เกี่ยวกับโปรเจกต์
- **ชื่อ:** NMT — ย่อจาก นิยาย มังงะ แปลภาษา
- **เป้าหมาย:** เครื่องมือแปลนิยาย/มังงะ/มังฮวา จาก JP/KR/EN → ไทย ใช้เอง (Personal use) เป็นโปรเจกต์แรกในพอร์ต เป้าหมาย 2 เดือน
- **Repo:** github.com/JirawatDonbantao/NMTranslation (⚠️ ตอนนี้ยัง Private — ต้องเปลี่ยนเป็น Public ก่อนใช้โชว์พอร์ต: Settings → Danger Zone → Change visibility)
- **Local:** `D:\L\NMTranslation`

## Tech Stack
- **Frontend:** React + Vite, Linter = ESLint
- **Backend:** Node.js + Express
- **Translation AI:** Gemini API ผ่าน `@google/genai` SDK (ตัวเก่า `@google/generative-ai` เลิกใช้แล้วตั้งแต่ พ.ย. 2025 ห้ามใช้)
- **Model:** `gemini-3.6-flash` (⚠️ ดูหัวข้อ "Next actions" — Free tier ของโมเดลนี้ RPD ต่ำ)
- **Database:** SQLite ผ่าน `better-sqlite3` — ใช้ทำ Translation Memory (Cache คำแปล)
- **OCR (แผน Manga module):** manga-ocr รันบนเครื่อง (Local, ฟรี) — เครื่องไม่มีการ์ดจอแยก ต้องใช้โมเดลเบา รันบน CPU

## วิธีรันโปรเจกต์ (Dev) — ต้องเปิด 2 Terminal พร้อมกัน

**1) Server:**
```
cd server
node index.js
```
ต้องมีไฟล์ `server/.env` ที่มี `GEMINI_API_KEY=...` ก่อน (ไฟล์นี้ถูก .gitignore กันไว้ ไม่ขึ้น Git)

⚠️ **สำคัญ:** ต้องสร้าง Gemini API Key จาก Gmail **ส่วนตัว** เท่านั้น — บัญชีโรงเรียน (kktech.ac.th) ถูก Google บล็อกไม่ให้เข้าถึง Gemini API (Error 403 PERMISSION_DENIED)

**2) Client (เปิด Terminal ใหม่แยก):**
```
cd client
npm run dev
```
เปิดเบราว์เซอร์ที่ `http://localhost:5173`

**ทดสอบ Gemini แบบไม่ผ่านหน้าเว็บ:**
```
cd server
npm test
```

## ความคืบหน้า (Milestone Status)
- [x] **M0 — Project Scaffold:** Client (React+Vite) เชื่อม Server (Express) ได้จริง ผ่าน `/api/hello`
- [x] **M1 — Novel: แปลข้อความพื้นฐาน (เสร็จสมบูรณ์)**
  - [x] ต่อ Gemini API สำเร็จ (`@google/genai`)
  - [x] เขียน `systemInstruction` ให้ Gemini ตอบแค่คำแปลดิบ ไม่มีคำอธิบาย/Markdown/ตัวเลือก
  - [x] สร้าง Endpoint `POST /api/translate` พร้อม Input validation (กัน Empty/Whitespace/ชนิดข้อมูลผิด)
  - [x] ต่อฝั่ง Client (Textarea + ปุ่ม + fetch POST + แสดงผลคำแปล + จัดการ Error/Loading state)
  - [x] Translation Memory (SQLite ผ่าน better-sqlite3) — Cache-first lookup ก่อนเรียก Gemini ทุกครั้ง ทดสอบยืนยันแล้วว่าข้อความซ้ำดึงจาก Cache จริง ไม่ยิง API ซ้ำ
- [ ] **M2 — Novel:** จัดหน้า + รองรับไฟล์ .txt + Export
- [ ] **M3 — Manga:** OCR ดึงข้อความจากภาพ (manga-ocr)
- [ ] **M4 — Manga:** แปล + Box-fill วางคำแปลกลับ
- [ ] **M5 — Polish + Deploy**

## สถานะล่าสุด (24 กันยายน 2026)
- **M1 ปิดสมบูรณ์ 100%** — พิมพ์ข้อความ → แปล → แสดงผล → Cache ทำงานถูกต้อง (ยืนยันด้วย Log จริง: ข้อความใหม่ยิง Gemini, ข้อความซ้ำดึงจาก Cache)
- **ก่อน Commit ตรวจครบชุด:** `npm run lint` (Client) ผ่าน, `npm run build` (Client) ผ่าน, `node --check` ทุกไฟล์ Server ผ่าน, `npm test` (Server) เรียก Gemini จริงผ่าน
- **`translation_memory.db` ไม่ขึ้น Git** ตรวจสอบแล้วว่า `.gitignore` (`*.db` ที่ตั้งไว้ตั้งแต่ M0) ยังทำงานถูกต้อง

## Decision Log
| เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|
| สร้างใหม่ vs ของเดิม | สร้าง 100% ใหม่ ไม่ใช้ translation-core เดิม | อยากเข้าใจลึกทุก Step เอง |
| Frontend Framework | React + Vite | ถนัดกว่า Vue, ตรงตลาดงาน |
| Linter | ESLint (ไม่ใช่ Oxlint) | Ecosystem/Tutorial เยอะกว่า เหมาะกับโปรเจกต์เล็ก+เรียนคนเดียว |
| Gemini SDK | `@google/genai` | ตัวเก่า `@google/generative-ai` เลิกใช้แล้ว |
| Gemini Account | ต้องใช้ Gmail ส่วนตัว | บัญชีโรงเรียนบล็อก Gemini API (403) |
| SQLite Driver | `better-sqlite3` | Synchronous API เข้ากับธรรมชาติ SQLite, เร็วสุด, มาตรฐานของปี 2026 |
| Manga OCR | Local model (manga-ocr) ไม่ใช้ Cloud OCR | ฟรี 100% ไม่ต้องผูกบัตร แม่นกับข้อความมังงะกว่า |
| Manga Image cleaning | Box-fill แบบง่าย ไม่ใช้ Neural inpainting | เครื่องไม่มีการ์ดจอแยก inpainting ต้องใช้ GPU |
| Monetization | ตัดออกจาก V1 ทั้งหมด | ทำเป็นผลงานส่วนตัวก่อน ธุรกิจจริงเป็นเรื่องทีหลัง |
| แปลจากเว็บอื่นอัตโนมัติ | ไม่ทำใน V1 (ตัดเป็น Backlog/โปรเจกต์ถัดไป) | ต้องทำ Browser extension แยก + ติดปัญหา CORS + ความเสี่ยงลิขสิทธิ์ |

## ความรู้ที่ได้จาก M0-M1 (เก็บไว้ทบทวน/ตอบสัมภาษณ์)
- **Git/GitHub พื้นฐาน:** init, add, commit, push, remote, branch -M main
- **Vite:** เครื่องมือ Scaffold Frontend สมัยใหม่ เร็วกว่า create-react-app
- **React useState/useEffect:** เก็บค่าที่ Component "จำ" ได้, รัน Side effect ครั้งเดียวตอนโหลดด้วย `[]`
- **fetch() + async/await:** ยิง POST พร้อม Body เป็น JSON, เช็ค `response.ok` แยกจาก `try/catch` (fetch ไม่ throw error ตอน Server ตอบ 400/500)
- **Express Middleware:** `express.json()`, `cors()`
- **Environment variable (.env):** เก็บ Secret แยกจากโค้ด
- **Gemini systemInstruction:** กำหนดกติกาให้ AI แยกจากเนื้อหาที่ส่งไปประมวลผล
- **SQLite ผ่าน better-sqlite3:** `.prepare(sql).get()` ดึงแถวเดียว, `.run()` สำหรับ Insert/Update, `UNIQUE` + `INSERT OR IGNORE` กันข้อมูลซ้ำที่ระดับ Database
- **Cache-first pattern:** เช็ค Cache ก่อนเรียก External API เสมอ ประหยัดทั้งเวลาและ Quota
- **Debug Protocol:** อ่าน Error เต็มๆ ก่อนเดา, แยกทดสอบทีละไฟล์เพื่อ Isolate ปัญหา, **ต้อง Verify ด้วยหลักฐานจริงก่อนเชื่อว่าโค้ดถูก** (ไม่ใช่แค่ไม่มี Error)
- **Input Validation:** เช็คชนิดข้อมูล (`typeof`) ก่อนเรียก Method เฉพาะของ Type นั้น (เช่น `.trim()` ใช้กับ String เท่านั้น)
- **นิสัยก่อน Commit:** รัน Lint + Build + Syntax check + Test ให้ผ่านหมดก่อน Push ทุกครั้ง
- **ความสอดคล้องของเอกสาร:** Commit message และไฟล์ Progress ต้องตรงกับสิ่งที่ทำจริงเสมอ ไม่ใช่แค่โค้ด

## สิ่งที่ต้องทำต่อ (Next actions)
1. เริ่ม M2 — รองรับไฟล์ `.txt`, จัดหน้าข้อความ (ย่อหน้า/บทสนทนา), Export คำแปล
2. **พิจารณาเปลี่ยนโมเดลเป็น `gemini-3.5-flash-lite`** ถ้าเริ่มชน Rate limit บ่อย — `gemini-3.6-flash` ปัจจุบันมี RPD แค่ 20 ส่วน Flash Lite มี RPD ถึง 500 (แลกกับความสามารถที่ลดลงเล็กน้อย ซึ่งไม่น่ากระทบงานแปล)
3. เพิ่ม Automated test ที่ไม่เรียก Gemini จริง เพื่อทดสอบได้โดยไม่เสียโควตา API
4. Deploy repo เป็น Public ก่อนใช้โชว์พอร์ต
