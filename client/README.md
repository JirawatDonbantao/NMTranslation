# NMT · หน้าเว็บ

ส่วนหน้าเว็บของ [NMT](../README.md) โต๊ะทำงานแปลนิยายอังกฤษ → ไทย เขียนด้วย React 19, Vite 8 และ Tailwind CSS 4

![โต๊ะแปล](../docs/images/desk.png)

## เริ่ม

```bash
npm install
npm run dev
```

เปิด `http://localhost:5173` โดยต้องมี[เซิร์ฟเวอร์](../README.md#เริ่มใช้งาน)รันที่พอร์ต 5000

| คำสั่ง | ใช้ทำอะไร |
|---|---|
| `npm run dev` | เปิดเว็บตอนพัฒนา มือถือในวงเน็ตเดียวกันเปิดได้ที่ `http://<IP เครื่อง>:5173` |
| `npm run lint` | ตรวจโค้ดด้วย ESLint |
| `npm run build` | สร้างไฟล์สำหรับเผยแพร่ใน `dist/` |
| `npm run preview` | เปิดดูไฟล์ใน `dist/` |

คำขอ `/api` ถูกส่งต่อไปเซิร์ฟเวอร์ให้เอง ถ้าเซิร์ฟเวอร์อยู่พอร์ตอื่น ตั้ง `API_PORT` ก่อนรัน

> `npm run dev` เปิดให้เครื่องอื่นในวงเน็ตเข้าได้ ใช้ในวงที่ไว้ใจเท่านั้น

## เส้นทางหน้าเว็บ

ใช้ hash router ที่เขียนเอง ([router.js](src/lib/router.js)) จึงเปิดจากไฟล์นิ่งได้โดยไม่ต้องตั้งค่าเซิร์ฟเวอร์

| ที่อยู่ | หน้า | ไฟล์ |
|---|---|---|
| `#/` | ห้องสมุด | [Library.jsx](src/pages/Library.jsx) |
| `#/s/:id` | หน้าเรื่อง | [SeriesPage.jsx](src/pages/SeriesPage.jsx) |
| `#/s/:id/ch/:number` | ห้องอ่าน | [Reader.jsx](src/pages/Reader.jsx) |
| `#/s/:id/desk?ch=:chapterId` | โต๊ะแปล | [Desk.jsx](src/pages/Desk.jsx) |
| `#/s/:id/glossary` | คลังศัพท์ | [GlossaryPage.jsx](src/pages/GlossaryPage.jsx) |
| `#/s/:id/characters` | ตัวละครและตระกูล | [Characters.jsx](src/pages/Characters.jsx) |
| `#/s/:id/add` | เพิ่มตอน | [AddChapters.jsx](src/pages/AddChapters.jsx) |
| `#/translate` | แปลด่วน | [TranslatePage.jsx](src/pages/TranslatePage.jsx) |
| `#/settings` | ตั้งค่ารวม (โหมด การอ่าน ธีม คีย์ บัญชี) | [Settings.jsx](src/pages/Settings.jsx) |
| `#/keys` | คีย์ Gemini ของตัวเอง | [KeySettings.jsx](src/pages/KeySettings.jsx) |
| `#/account` | บัญชี ชื่อเล่น ลบบัญชี | [MyAccount.jsx](src/pages/MyAccount.jsx) |
| `#/admin` | ผู้ดูแล: บัตรเชิญ สมาชิก ข้อความ เรื่อง | [Admin.jsx](src/pages/Admin.jsx) |

บนเว็บ ถ้าตั้ง `VITE_SUPABASE_URL` หน้าเว็บจะให้ login ก่อน ([auth.js](src/lib/auth.js)) ในเครื่องไม่ตั้ง = ไม่มี login

## โครงสร้าง

```
public/fonts/   ฟอนต์ไทย 8 ชุด พร้อมสัญญาอนุญาต OFL
src/
  pages/        หนึ่งไฟล์ต่อหนึ่งหน้า
  components/   ชิ้นส่วนที่ใช้ร่วมกัน
  lib/          ตรรกะที่ไม่ผูกกับหน้าจอ ทดสอบได้ใน Node
  api.js        เรียก REST และอ่าน stream แบบ NDJSON
  index.css     สีและธีมทั้งหมด
```

## แนวทางที่ใช้

- **ไม่มีไลบรารีจัดการ state** ใช้ React ล้วน ค่าที่จำในเครื่องอยู่ที่ [prefs.js](src/lib/prefs.js)
- **สีอยู่ที่เดียว** ประกาศเป็นตัวแปรใน [index.css](src/index.css) ธีมเว็บสว่าง/มืด และห้องอ่านมีพื้นหลัง 6 แบบ ตัวหนังสือตั้งเป้า contrast 4.5:1 ขึ้นไป
- **กันงานหาย** ฟอร์มที่กรอกค้างยังอยู่เมื่อไปหน้าอื่นแล้วกลับมา และเตือนก่อนปิดแท็บ
- **มือถือก่อน** ปุ่มหลักสูงอย่างน้อย 44px และไม่มีหน้าที่ต้องเลื่อนข้าง
- **โหลดเท่าที่ใช้** ตัวอ่าน PDF โหลดเมื่อเลือกไฟล์ PDF เท่านั้น หน้าที่ใช้น้อยแยกไฟล์ด้วย `React.lazy`
- **เปิดหน้าเร็ว** จำคำตอบ GET ล่าสุด แสดงทันทีแล้วโหลดใหม่ข้างหลัง ล้างเมื่อเปลี่ยนบัญชี

## ตัวอ่านไฟล์

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../docs/images/diagram-import-dark.png">
  <img src="../docs/images/diagram-import.png" alt="ขั้นตอนนำเข้าไฟล์">
</picture>

| ไฟล์ | หน้าที่ |
|---|---|
| [importFiles.js](src/lib/importFiles.js) | แยกชนิดไฟล์ อ่าน ZIP/DOCX/ODT/EPUB/HTML และเพดานความปลอดภัย |
| [pdfRead.js](src/lib/pdfRead.js) | ดึงข้อความจาก PDF จับหน้าสแกนและอักษรที่หาย |
| [pdfText.js](src/lib/pdfText.js) | ประกอบบรรทัดและย่อหน้าจากตำแหน่งตัวอักษร |
| [pdfLoader.js](src/lib/pdfLoader.js) | โหลด pdf.js เมื่อจำเป็น |

ชุดทดสอบอยู่ฝั่งเซิร์ฟเวอร์ที่ [importFiles.test.js](../server/test/importFiles.test.js)
