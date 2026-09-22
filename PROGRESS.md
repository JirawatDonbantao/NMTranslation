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
- **Model:** `gemini-3.6-flash`
- **OCR (แผน Manga module):** manga-ocr รันบนเครื่อง (Local, ฟรี) — เครื่องไม่มีการ์ดจอแยก ต้องใช้โมเดลเบา รันบน CPU
- **Database:** SQLite (สำหรับ Translation Memory — ยังไม่เริ่ม)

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

## ความคืบหน้า (Milestone Status)
- [x] **M0 — Project Scaffold:** Client (React+Vite) เชื่อม Server (Express) ได้จริง ผ่าน `/api/hello`
- [~] **M1 — Novel: แปลข้อความพื้นฐาน** (กำลังทำ)
  - [x] ต่อ Gemini API สำเร็จ (`@google/genai`)
  - [x] เขียน `systemInstruction` ให้ Gemini ตอบแค่คำแปลดิบ ไม่มีคำอธิบาย/Markdown/ตัวเลือก
  - [x] สร้าง Endpoint `POST /api/translate` พร้อม Input validation (กัน Empty/Whitespace)
  - [x] ต่อฝั่ง Client (Textarea + ปุ่ม + fetch POST + แสดงผลคำแปล)
  - [x] จัดการสถานะกำลังแปลและ Error จาก Server ฝั่ง Client
  - [x] ป้องกัน Input ที่ไม่ใช่ข้อความไม่ให้ Server ล้ม
  - [ ] Translation Memory (SQLite) — ยังไม่เริ่ม
- [ ] **M2 — Novel:** จัดหน้า + รองรับไฟล์ .txt + Export
- [ ] **M3 — Manga:** OCR ดึงข้อความจากภาพ (manga-ocr)
- [ ] **M4 — Manga:** แปล + Box-fill วางคำแปลกลับ
- [ ] **M5 — Polish + Deploy**

## สถานะล่าสุด (22 กันยายน 2026)
- **ส่วนที่ใช้งานได้แล้ว:** พิมพ์ข้อความในหน้าเว็บ กดแปล ส่งไปที่ Server และรับคำแปลภาษาไทยจาก Gemini กลับมาแสดงผล
- **การตรวจสอบล่าสุด:** Client ผ่าน ESLint และ Production build, Server ผ่าน Syntax check และ Endpoint รองรับทั้งข้อความปกติ ข้อความว่าง และ Input ที่ไม่ใช่ข้อความ
- **คำสั่งทดสอบ Gemini:** รัน `npm test` ในโฟลเดอร์ `server` (ต้องมี `GEMINI_API_KEY` และใช้อินเทอร์เน็ต เพราะเป็น Smoke test ที่เรียก Gemini จริง)
- **Milestone ปัจจุบัน:** M1 ส่วนแปลข้อความพื้นฐานใช้งานได้แล้ว เหลือ Translation Memory ก่อนเดินหน้าส่วนจัดการไฟล์นิยาย

## Decision Log
| เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|
| สร้างใหม่ vs ของเดิม | สร้าง 100% ใหม่ ไม่ใช้ translation-core เดิม | อยากเข้าใจลึกทุก Step เอง |
| Frontend Framework | React + Vite | ถนัดกว่า Vue, ตรงตลาดงาน |
| Linter | ESLint (ไม่ใช่ Oxlint) | Ecosystem/Tutorial เยอะกว่า เหมาะกับโปรเจกต์เล็ก+เรียนคนเดียว |
| Gemini SDK | `@google/genai` | ตัวเก่า `@google/generative-ai` เลิกใช้แล้ว |
| Gemini Account | ต้องใช้ Gmail ส่วนตัว | บัญชีโรงเรียนบล็อก Gemini API (403) |
| Manga OCR | Local model (manga-ocr) ไม่ใช้ Cloud OCR | ฟรี 100% ไม่ต้องผูกบัตร แม่นกับข้อความมังงะกว่า |
| Manga Image cleaning | Box-fill แบบง่าย ไม่ใช้ Neural inpainting | เครื่องไม่มีการ์ดจอแยก inpainting ต้องใช้ GPU |
| Monetization | ตัดออกจาก V1 ทั้งหมด | ทำเป็นผลงานส่วนตัวก่อน ธุรกิจจริงเป็นเรื่องทีหลัง |
| แปลจากเว็บอื่นอัตโนมัติ | ไม่ทำใน V1 (ตัดเป็น Backlog/โปรเจกต์ถัดไป) | ต้องทำ Browser extension แยก + ติดปัญหา CORS + ความเสี่ยงลิขสิทธิ์ |

## ความรู้ที่ได้จาก M0-M1 (เก็บไว้ทบทวน/ตอบสัมภาษณ์)
- **Git/GitHub พื้นฐาน:** init, add, commit, push, remote, branch -M main
- **Vite:** เครื่องมือ Scaffold Frontend สมัยใหม่ เร็วกว่า create-react-app
- **React useState:** เก็บค่าที่ Component "จำ" ได้ พอเปลี่ยนค่า UI Re-render อัตโนมัติ
- **React useEffect:** รันโค้ดที่มี Side effect (เช่น fetch) — Array ว่าง `[]` = รันครั้งเดียวตอนโหลด ถ้าไม่ใส่ = Loop ไม่รู้จบ
- **fetch() + Promise chain:** `.then(res => res.json())` แกะข้อมูลจาก Response ก่อนใช้จริงได้
- **Express Middleware:** `express.json()` อ่าน JSON Body ได้, `cors()` ให้ Client คนละ Port เรียก Server ได้
- **Environment variable (.env):** เก็บ Secret แยกจากโค้ด กัน API Key หลุดขึ้น Git
- **Gemini systemInstruction:** กำหนด "กติกา" ให้ AI ทำตาม แยกจากข้อความที่ส่งไปประมวลผลจริง
- **Debug Protocol:** อ่าน Error เต็มๆ ก่อนเดา (Google บางทีบอกวิธีแก้มาในตัว Error เอง), แยกทดสอบทีละไฟล์เพื่อ Isolate ปัญหา
- **Input Validation:** อย่าไว้ใจว่า Input จะถูกต้องเสมอ ต้องเช็คก่อนส่งต่อ Service ภายนอก (เจอเองจาก Edge case ที่ Gemini Hallucinate ตอน Input ว่าง)

## สิ่งที่ต้องทำต่อ (Next actions)
1. เริ่ม Translation Memory (SQLite) — เก็บคำแปลที่เคยแปลแล้ว กันแปลซ้ำ/ศัพท์ไม่ตรงกัน
2. เริ่ม M2 — รองรับไฟล์ `.txt`, จัดหน้าข้อความ และ Export คำแปล
3. เพิ่ม Automated test ที่ไม่เรียก Gemini จริง เพื่อทดสอบได้โดยไม่เสียโควตา API
4. Deploy repo เป็น Public ก่อนใช้โชว์พอร์ต
