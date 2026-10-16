# NMT (NMTranslation) — Progress & Knowledge Log

## เกี่ยวกับโปรเจกต์
- **ชื่อ:** NMT — ย่อจาก นิยาย มังงะ แปลภาษา
- **เป้าหมาย:** เครื่องมือแปลนิยาย/มังงะ/มังฮวา จาก JP/KR/EN → ไทย ใช้เอง (Personal use) เป็นโปรเจกต์แรกในพอร์ต เป้าหมาย 2 เดือน
- **Repo:** github.com/JirawatDonbantao/NMTranslation (⚠️ ตอนนี้ยัง Private — ต้องเปลี่ยนเป็น Public ก่อนใช้โชว์พอร์ต: Settings → Danger Zone → Change visibility)
- **Local:** `D:\Jirawat\Project\L\NMTranslation`

## Tech Stack
- **Frontend:** React + Vite, Linter = ESLint
- **Backend:** Node.js + Express
- **Translation AI:** Gemini API ผ่าน `@google/genai` SDK (ตัวเก่า `@google/generative-ai` เลิกใช้แล้วตั้งแต่ พ.ย. 2025 ห้ามใช้)
- **Model:** `gemini-3.6-flash` (⚠️ Free tier RPD แค่ 20 — ตัดสินใจแล้วว่าจะแปลก้อนใหญ่ทีละครั้งแทนที่จะยิงทีละประโยค เพื่อประหยัดโควต้า ยังไม่เปลี่ยนโมเดล)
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
- [x] **M2 — Novel: จัดหน้า + ไฟล์ + Translation Profile + Export** (โค้ดครบแล้ว; ดูผลตรวจและจุดพักใน CLAUDE.md)
  - [x] จัดรูปแบบการแสดงผล (`white-space: pre-line`) — ทดสอบผ่านทั้งอังกฤษและญี่ปุ่น ย่อหน้ายังแยกกันถูกต้อง
  - [x] รองรับอัปโหลดไฟล์ `.txt` (FileReader API) — เนื้อหาไปโผล่ใน Textarea แก้ไขได้ก่อนแปล
  - [x] Translation Profile system — แยก Novel/Manga/Manhwa preset (Base rules ร่วมกัน + เพิ่มกติกาเฉพาะ), เพศ/อารมณ์ให้ Gemini อนุมานจากบริบทเอง ไม่ใช่ Profile แยก, มี Dropdown เลือกฝั่ง Client แล้ว ส่ง `profile` ไปกับ Request ถูกต้อง
  - [x] Export คำแปลเป็นไฟล์ `.txt` ด้วย Blob API — commit `ba849c7`
- [ ] **M3 — Manga:** OCR ดึงข้อความจากภาพ (manga-ocr)
- [ ] **M4 — Manga:** แปล + Box-fill วางคำแปลกลับ
- [ ] **M5 — Polish + Deploy**

## สถานะก่อนหน้า (27 กันยายน 2026)
- Translation Profile system ทำงานครบวงจรแล้ว ทั้ง Backend (3 Preset) และ Client (Dropdown)
- เจอและแก้ Bug จริง 2 ตัวระหว่างทาง: (1) ลืม `return` ก่อน `res.json()` ทำให้ส่ง Response ซ้ำ เกิด `ERR_HTTP_HEADERS_SENT` (2) Service Worker จากโปรเจกต์เก่า ("Fitness AI") ค้างอยู่ที่ port 5173 ทำให้แก้ไฟล์แล้วเบราว์เซอร์ไม่อัปเดต ต้อง Unregister + Clear site data ผ่าน DevTools

## Decision Log
| เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|
| สร้างใหม่ vs ของเดิม | สร้าง 100% ใหม่ ไม่ใช้ translation-core เดิม | อยากเข้าใจลึกทุก Step เอง |
| Frontend Framework | React + Vite | ถนัดกว่า Vue, ตรงตลาดงาน |
| Linter | ESLint (ไม่ใช่ Oxlint) | Ecosystem/Tutorial เยอะกว่า เหมาะกับโปรเจกต์เล็ก+เรียนคนเดียว |
| Gemini SDK | `@google/genai` | ตัวเก่า `@google/generative-ai` เลิกใช้แล้ว |
| Gemini Account | ต้องใช้ Gmail ส่วนตัว | บัญชีโรงเรียนบล็อก Gemini API (403) |
| SQLite Driver | `better-sqlite3` | Synchronous API เข้ากับธรรมชาติ SQLite, เร็วสุด, มาตรฐานของปี 2026 |
| แปลก้อนใหญ่ vs ก้อนเล็ก | ยิงทีละก้อนใหญ่ (ทั้งบท/ไฟล์) ยอมรอนานขึ้น | RPD ของ Free tier แค่ 20/วัน เป็นทรัพยากรจำกัดสุด สำคัญกว่าความเร็ว สำหรับ Personal use |
| Translation Profile design | แยก Preset ตามประเภทเนื้อหา (Novel/Manga/Manhwa) แต่เพศ/อารมณ์ให้ Gemini อนุมานจากบริบททุกประโยค ไม่ทำเป็น Profile แยก | เพศ/อารมณ์เปลี่ยนทุกประโยคในชิ้นงานเดียวกัน ตั้งเป็น Mode ตายตัวใช้ไม่ได้จริง |
| Manga OCR | Local model (manga-ocr) ไม่ใช้ Cloud OCR | ฟรี 100% ไม่ต้องผูกบัตร แม่นกับข้อความมังงะกว่า |
| Manga Image cleaning | Box-fill แบบง่าย ไม่ใช้ Neural inpainting | เครื่องไม่มีการ์ดจอแยก inpainting ต้องใช้ GPU |
| Monetization | ตัดออกจาก V1 ทั้งหมด | ทำเป็นผลงานส่วนตัวก่อน ธุรกิจจริงเป็นเรื่องทีหลัง |
| แปลจากเว็บอื่นอัตโนมัติ/มอดเกม | ไม่ทำใน V1 (ตัดเป็น Backlog/โปรเจกต์ถัดไป) | มอดเกม (เช่น Hello Charlotte) ต้องแกะไฟล์ RPG Maker + คงรหัสควบคุมพิเศษ คนละสเกลกับงานปัจจุบัน |

## รู้ไว้ก่อนรอบหน้า (Known limitation)
- **Translation Memory ยังไม่แยกตาม Profile** — ถ้าแปลข้อความเดียวกันด้วยคนละ Profile (เช่น novel แล้วค่อย manga) จะได้คำแปลที่ Cache ไว้จาก Profile แรกกลับมาผิดๆ เพราะ Cache Key เช็คแค่ตัวข้อความ ยังไม่รวม Profile เข้าไปด้วย — ต้องแก้ทีหลัง (ปรับ Database ให้ Unique Key เป็นคู่ `text+profile`)

## ความรู้ที่ได้จาก M0-M2 (เก็บไว้ทบทวน/ตอบสัมภาษณ์)
- **Git/GitHub พื้นฐาน:** init, add, commit, push, remote, branch -M main, `git log -p`/`git blame` สืบประวัติไฟล์
- **Vite:** เครื่องมือ Scaffold Frontend สมัยใหม่ เร็วกว่า create-react-app
- **React useState/useEffect:** เก็บค่าที่ Component "จำ" ได้, รัน Side effect ครั้งเดียวตอนโหลดด้วย `[]`
- **Controlled component pattern:** `<select>`/`<textarea>`/`<input>` ผูกกับ State ผ่าน `value` + `onChange` แบบเดียวกันหมด
- **FileReader API:** อ่านไฟล์ที่ผู้ใช้เลือกฝั่ง Browser แบบ Event-based (`onload` + `readAsText`) ไม่ต้องส่งขึ้น Server ก่อน
- **fetch() + async/await:** ยิง POST พร้อม Body เป็น JSON, เช็ค `response.ok` แยกจาก `try/catch`
- **Express Middleware:** `express.json()`, `cors()`
- **Gemini systemInstruction + Profile pattern:** Base rules ร่วม + Preset เฉพาะทาง ต่อกันเป็น String เดียว
- **SQLite ผ่าน better-sqlite3:** `.prepare(sql).get()`/`.run()`, `UNIQUE` + `INSERT OR IGNORE`
- **Cache-first pattern:** เช็ค Cache ก่อนเรียก External API เสมอ ประหยัดทั้งเวลาและ Quota
- **Debug Protocol:** อ่าน Error เต็มๆ ก่อนเดา, แยกทดสอบทีละไฟล์เพื่อ Isolate ปัญหา, Verify ด้วยหลักฐานจริงก่อนเชื่อว่าโค้ดถูก
- **ทุก Express Route ต้องมี `return` หน้า `res.json()`/`res.status()` เสมอ** — ลืมแล้วโค้ดไหลต่อจะเกิด `ERR_HTTP_HEADERS_SENT` (ส่ง Response ซ้ำ)
- **Service Worker/PWA cache:** ผูกกับ Origin (โดเมน+พอร์ต) ไม่ใช่โปรเจกต์ — โปรเจกต์เก่าที่เคยรัน Port เดียวกันอาจค้าง Service Worker ไว้ดักคำตอบ ต้องเข้า DevTools → Application → Unregister/Clear site data
- **นิสัยก่อน Commit:** เช็ค `git status` ทุกครั้งก่อน `git add .` ว่ามีไฟล์ที่ไม่ได้ตั้งใจแก้ปนมาไหม, รัน Lint/Build/Test ให้ผ่านก่อน Push

## สิ่งที่ต้องทำต่อ (Next actions)
1. อ่าน `CLAUDE.md` ก่อนเริ่ม: จุดพักล่าสุด 4 ตุลาคม 2026, Export เสร็จแล้ว และมี Tailwind changes ที่ยังไม่ commit
2. แก้ Translation Memory ให้แยก Cache ตาม Profile (ดู "Known limitation" ด้านบน)
3. เพิ่ม Automated test ที่ไม่เรียก Gemini จริง เพื่อทดสอบได้โดยไม่เสียโควตา API
4. Deploy repo เป็น Public ก่อนใช้โชว์พอร์ต
