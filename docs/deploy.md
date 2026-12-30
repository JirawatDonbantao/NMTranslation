# คู่มือขึ้นเว็บ

คู่มือนี้พาเอา NMT ขึ้นเว็บทีละขั้น ใช้บริการแผนฟรีทั้งหมด

| ส่วน | บริการ | หน้าที่ |
|---|---|---|
| หน้าเว็บ | Cloudflare Pages | ไฟล์หน้าเว็บ (React) |
| server | Render | รับคำขอ คุยกับ Gemini คิวแปล |
| ฐานข้อมูล + ล็อกอิน | Supabase | Postgres และระบบบัญชี (อีเมล, Google) |

```mermaid
flowchart LR
  U["มือถือ / คอม"] --> P["Cloudflare Pages<br/>หน้าเว็บ"]
  P -->|"/api"| R["Render<br/>server"]
  P -->|"ล็อกอิน"| S["Supabase Auth"]
  R --> D["Supabase Postgres"]
  R --> G["Gemini<br/>คีย์ของผู้ใช้แต่ละคน"]
```

**ค่าลับทั้งหมดใส่ในหน้าเว็บของบริการเท่านั้น** ห้ามใส่ในไฟล์ที่ขึ้น git ห้ามส่งในแชท

## ข้อจำกัดของแผนฟรี (เช็กล่าสุด ธ.ค. 2026)

| บริการ | ข้อจำกัด | ผลกับเรา |
|---|---|---|
| Render | ไม่มีคำขอ 15 นาที = หลับ ตื่นใช้ราว 1 นาที · 750 ชั่วโมงต่อเดือนต่อบัญชี · อาจถูก restart ได้ทุกเมื่อ · **ส่งข้อมูลออกได้ 5 GB ต่อเดือน** · หน่วยความจำ 512 MB | เปิดเว็บครั้งแรกจะช้า (หน้าเว็บมีป้าย "กำลังปลุก server") · คิวแปลเก็บในฐานข้อมูล ตื่นแล้วทำต่อ · มี server ได้ตัวเดียวถ้าอยากให้ตื่นทั้งเดือน · เกิน 5 GB แล้วไม่ได้ผูกบัตร = ปิดบริการถึงต้นเดือนหน้า ถ้าผูกบัตร = คิดเงินส่วนเกิน |
| Supabase | ฐานข้อมูล 500 MB ต่อโปรเจค · ไม่มีคนใช้ราว 1 สัปดาห์ = พักโปรเจค · มีได้ 2 โปรเจค · **ส่งข้อมูลออก (egress) ได้ 5 GB ต่อรอบบิล** | นับทุกไบต์ที่ server อ่านจากฐานข้อมูล · เกินแล้วมีช่วงผ่อนผัน จากนั้นอาจถูกจำกัดการใช้งาน · จำกัดพื้นที่ 40 MB ต่อสมาชิก · ต้องเข้าใช้สม่ำเสมอ และสำรองรายสัปดาห์ |
| Cloudflare Pages | แผนฟรีพอสำหรับเว็บนี้ | – |

ถ้าอยากให้ server ไม่หลับ Render แบบเสียเงินเริ่มราว 7 ดอลลาร์ต่อเดือน (ตัดสินหลังใช้จริง)

ที่มา: [Render FAQ](https://render.com/docs/faq) · [Render free tier](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts) · [Render outbound bandwidth](https://render.com/docs/outbound-bandwidth) · [Supabase pricing](https://supabase.com/pricing) · [Supabase project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing)

### เช็กประจำสัปดาห์ (ทำพร้อมสำรองข้อมูล)

| ดูอะไร | ที่ไหน | เริ่มระวังเมื่อ |
|---|---|---|
| Egress ของฐานข้อมูล และวันเริ่มรอบใหม่ | Supabase → Organization → Usage | เกิน 60% ก่อนครึ่งรอบ |
| Outbound bandwidth และชั่วโมงที่ใช้ | Render → Billing | เกิน 60% ก่อนกลางเดือน |
| หน่วยความจำ และ server ล้ม/restart เอง | Render → nmt-server → Metrics และ Events | ใกล้ 512 MB หรือมี restart ที่ไม่ได้สั่ง |
| ขนาดฐานข้อมูล | Supabase → Organization → Usage | เกิน 300 MB |

ก่อนเพิ่มหน้าหรือฟีเจอร์ใหม่ ให้วัดว่าเปิด 1 ครั้งดึงข้อมูลจากฐานข้อมูลกี่ KB โดยลองกับเรื่องยาวและตอนที่มีคิวค้างอยู่จริง

## ลำดับทั้งหมด

1. Supabase: สร้างโปรเจค เปิดล็อกอิน
2. Render: สร้าง server จาก `render.yaml`
3. Cloudflare Pages: สร้างหน้าเว็บ
4. ผูกที่อยู่สามส่วนเข้าหากัน
5. สร้างบัญชีผู้ดูแล
6. ตรวจหลังขึ้นเว็บ
7. ย้ายข้อมูลจากเครื่อง (ถ้ามี)

ระหว่างทำ จดค่าเหล่านี้ไว้ในที่ปลอดภัย (เช่น ตัวจัดการรหัสผ่าน):

| ค่า | ได้จาก | ลับไหม |
|---|---|---|
| รหัสฐานข้อมูล | ขั้น 1.1 | **ลับ** |
| Project URL | ขั้น 1.2 | ไม่ลับ |
| Publishable key | ขั้น 1.2 | ไม่ลับ (ใส่ในหน้าเว็บได้) |
| Connection string | ขั้น 1.3 | **ลับ** (มีรหัสฐานข้อมูล) |
| `NMT_KEY_SECRET` | ขั้น 2.3 | **ลับ** หายแล้วทุกคนต้องใส่คีย์ Gemini ใหม่ |
| ที่อยู่ server | ขั้น 2 | ไม่ลับ |
| ที่อยู่หน้าเว็บ | ขั้น 3 | ไม่ลับ |

## 1. Supabase

### 1.1 สร้างโปรเจค

1. เข้า [supabase.com](https://supabase.com) → **New project**
2. Region: **Southeast Asia (Singapore)** (ใกล้ไทย และตรงกับ Render)
3. ตั้งรหัสฐานข้อมูล (กดสุ่มได้) → **จดไว้** แล้วกดสร้าง

### 1.2 ค่าสำหรับล็อกอิน

**Project Settings → API Keys** (หรือ Data API)

- **Project URL** เช่น `https://abcd.supabase.co`
- **Publishable key** (ขึ้นต้น `sb_publishable_`) · **ห้ามใช้ secret key / service_role**

### 1.3 Connection string และใบรับรอง

1. ปุ่ม **Connect** ด้านบน → แท็บ **Connection string** → เลือก **Session pooler** (พอร์ต 5432)
2. คัดลอกที่อยู่ แล้วแทน `[YOUR-PASSWORD]` ด้วยรหัสฐานข้อมูล
3. **Project Settings → Database → SSL Configuration** → **Download certificate** (ได้ไฟล์ `.crt`) เก็บไว้ใช้ในขั้น 2

ไม่ต้องสร้างตารางเอง server สร้างให้ตอนเปิดครั้งแรก (และเปิด Row Level Security ทุกตาราง)

### 1.4 ล็อกอินด้วยอีเมล

**Authentication → Sign In / Providers → Email** เปิดไว้ (ค่าเริ่มต้นเปิดอยู่แล้ว)

แผนฟรีส่งอีเมลได้น้อยต่อชั่วโมง (ยืนยันอีเมล ลืมรหัส) พอสำหรับคนไม่กี่คน

### 1.5 ล็อกอินด้วย Google (ไม่บังคับ)

1. [Google Cloud Console](https://console.cloud.google.com) → สร้างโปรเจค → **APIs & Services → OAuth consent screen** ตั้งชื่อแอป อีเมลติดต่อ
2. **Credentials → Create credentials → OAuth client ID** → ชนิด **Web application**
3. **Authorized redirect URIs** ใส่ `https://<Project URL ของ Supabase>/auth/v1/callback`
   (ดูค่าที่ถูกต้องได้ในหน้า Google provider ของ Supabase มีปุ่มคัดลอก)
4. ได้ Client ID + Client secret → กลับไป Supabase **Authentication → Sign In / Providers → Google** เปิด แล้วใส่ทั้งสองค่า

ที่อยู่หน้าเว็บ (Site URL) ใส่ทีหลังในขั้น 4 เพราะยังไม่มีหน้าเว็บ

## 2. Render (server)

### 2.1 สร้างจาก Blueprint

1. เข้า [render.com](https://render.com) ล็อกอินด้วย GitHub
2. **New → Blueprint** → เลือก repo นี้ → Render อ่าน `render.yaml` เอง
3. Render ถามค่าที่ไม่มีในไฟล์:

| ช่อง | ใส่อะไร |
|---|---|
| `DATABASE_URL` | Connection string จากขั้น 1.3 |
| `SUPABASE_URL` | Project URL จากขั้น 1.2 |
| `NMT_ADMIN_EMAIL` | อีเมลที่จะเป็นผู้ดูแล (ดูขั้น 5) |
| `CORS_ORIGIN` | ยังไม่มี ใส่ `https://example.com` ไปก่อน แก้ในขั้น 4 |

4. กด **Apply** แล้วรอ build

### 2.2 ใส่ใบรับรองฐานข้อมูล

บริการ `nmt-server` → **Environment → Secret Files → Add** → ชื่อไฟล์ `supabase-ca.crt` → วางเนื้อหาไฟล์ `.crt` จากขั้น 1.3 → Save (server จะ deploy ใหม่)

ไม่มีไฟล์นี้ server จะเชื่อมแบบเข้ารหัสแต่ไม่ตรวจใบรับรอง ยังใช้ได้ แต่ปลอดภัยน้อยกว่า

### 2.3 เก็บกุญแจเข้ารหัส

**Environment** → `NMT_KEY_SECRET` (Render สุ่มให้) → กดดู แล้ว**คัดลอกไปเก็บ**ในที่ปลอดภัย ห้ามแก้ค่านี้เอง

### 2.4 ตรวจว่า server ขึ้นแล้ว

เปิด `https://nmt-server.onrender.com/api/health` (ชื่อจริงดูที่หน้าบริการ) ต้องเห็น `"ok": true`

ถ้าไม่ขึ้น ดู **Logs** · server จะบอกเป็นภาษาไทยว่าขาดค่าอะไร (เช่น ยังไม่ตั้ง `SUPABASE_URL`)

## 3. Cloudflare Pages (หน้าเว็บ)

1. [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Connect to Git** → เลือก repo นี้
2. ตั้งค่า build:

| ช่อง | ค่า |
|---|---|
| Framework preset | Vite (หรือ None) |
| Root directory | `client` |
| Build command | `npm run build` |
| Build output directory | `dist` |

3. **Environment variables** (Production):

| ชื่อ | ค่า |
|---|---|
| `NODE_VERSION` | `24` |
| `VITE_API_BASE` | ที่อยู่ server + `/api` เช่น `https://nmt-server.onrender.com/api` |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key |

4. **Save and Deploy** → ได้ที่อยู่ เช่น `https://nmt.pages.dev`

หัวความปลอดภัยของหน้าเว็บ (CSP ฯลฯ) อยู่ใน `client/public/_headers` Cloudflare อ่านเอง · เว็บใช้ลิงก์แบบ `#/` จึงไม่ต้องตั้งเส้นทางเพิ่ม

ค่า `VITE_` ถูกฝังตอน build · แก้แล้วต้องกด **Retry deployment**

## 4. ผูกที่อยู่สามส่วน

1. **Render** → `CORS_ORIGIN` = ที่อยู่หน้าเว็บ เช่น `https://nmt.pages.dev` (ไม่มี `/` ท้าย) → Save
2. **Supabase → Authentication → URL Configuration**
   - Site URL = ที่อยู่หน้าเว็บ
   - Redirect URLs เพิ่มที่อยู่หน้าเว็บ (ใช้ตอนล็อกอิน Google และลิงก์ลืมรหัสในอีเมล)

## 5. สร้างบัญชีผู้ดูแล

ไม่มีหน้า "สมัครแอดมิน" ระบบดูจากอีเมล:

1. เปิดหน้าเว็บ → ล็อกอินด้วยอีเมลเดียวกับ `NMT_ADMIN_EMAIL`
   - Google: กด **เข้าด้วย Google** แล้วเลือกบัญชีนั้น
   - อีเมล: สมัครด้วยอีเมลนั้น → กดลิงก์ยืนยันในอีเมล → ล็อกอิน
2. server เห็นว่าเป็นอีเมลผู้ดูแล → ตั้งเป็นแอดมินทันที **ไม่ต้องใช้บัตรเชิญ**
3. อ่านข้อตกลง → กดยอมรับ → เมนูบัญชีมี **ผู้ดูแล** (สร้างบัตรเชิญ ดูสมาชิก ระงับเรื่อง)

กันคนอื่นแอบเป็นแอดมิน:

- ตั้งแอดมินจากอีเมลได้**ครั้งเดียว** มีแอดมินแล้ว ใครใช้อีเมลนี้สมัครใหม่ก็ไม่ได้เป็น
- คนอื่นทั้งหมดต้องมีบัตรเชิญจากแอดมิน
- แอดมินเท่านั้น: ไม่จำกัดพื้นที่ และใช้ **ดึงตอนจากลิงก์** ได้ (เฉพาะเรื่องที่ตั้งสิทธิ์ "ส่วนตัว")

จากนั้นไปหน้า **คีย์ Gemini** ใส่คีย์ของตัวเอง (สร้างที่ [aistudio.google.com/apikey](https://aistudio.google.com/apikey)) คีย์ถูกเข้ารหัสก่อนเก็บ หน้าเว็บเห็นแค่ 4 ตัวท้าย

## 6. ตรวจหลังขึ้นเว็บ

| ตรวจ | วิธี | ผ่านเมื่อ |
|---|---|---|
| server ตื่น | เปิด `/api/health` | `"ok": true` |
| CSP ไม่บล็อก | เปิดหน้าเว็บ กด F12 → Console | ไม่มีข้อความ `Content Security Policy` สีแดง |
| คนไม่มีบัตรเข้าไม่ได้ | ล็อกอินด้วยอีเมลอื่น (หน้าต่างไม่ระบุตัวตน) | ขึ้นให้ใส่บัตรเชิญ ใช้อะไรไม่ได้ |
| แปลได้ | สร้างเรื่องสั้นๆ เพิ่ม 1 ตอน กดแปล | คำแปลขึ้นทีละย่อหน้า |
| มือถือนอกบ้าน | ปิด Wi-Fi ใช้เน็ตมือถือ เปิดหน้าเว็บ อ่าน + แปล | ใช้ได้เหมือนบนคอม |
| ดาวน์โหลด | หน้าเรื่อง → ดาวน์โหลด PDF / Word / TXT | เปิดไฟล์ได้ ภาษาไทยไม่เพี้ยน |
| IP จริงหลัง Render | ตัวจำกัดคำขอแยกตาม IP ต้องเห็น IP ของผู้ใช้ ไม่ใช่ IP ของตัวกลาง Render (`NMT_TRUST_PROXY` ค่าเริ่ม 3) · เปิดหน้าผู้ดูแล เทียบ "IP ของคุณที่ server เห็น" กับเว็บเช็ก IP ในเครื่องเดียวกัน | ตรงกัน และไม่ขึ้นว่าเป็นที่อยู่วงใน |

เรื่องที่ใช้ทดลอง: **ลบทิ้งก่อนขั้น 7** (ตัวย้ายข้อมูลยอมย้ายเข้าฐานข้อมูลที่ยังไม่มีเรื่องเท่านั้น)

## 7. ย้ายข้อมูลจากเครื่อง (ถ้ามี)

ย้ายเรื่อง ตอน คลังศัพท์ ทั้งหมดจากฐานข้อมูลในเครื่อง (SQLite) ไปเป็นของบัญชีผู้ดูแลบนเว็บ

ก่อนย้าย:

1. ทำขั้น 5 ให้เสร็จก่อน (ต้องมีบัญชีผู้ดูแลแล้ว)
2. Supabase → **Authentication → Users** → คัดลอก **UID** ของบัญชีผู้ดูแล
3. ปิด server ในเครื่อง แล้ว**สำรองไฟล์ฐานข้อมูลในเครื่อง**
4. ใส่ใน `server/.env` (ไฟล์นี้ไม่ขึ้น git):

```
SUPABASE_DATABASE_URL=<Connection string จากขั้น 1.3>
NMT_DB_SSL_CA=<ที่อยู่ไฟล์ .crt จากขั้น 1.3>
```

ดูก่อน (ไม่เขียนอะไร):

```powershell
cd server; node scripts/copy-to-postgres.js
```

ย้ายจริง:

```powershell
cd server; node scripts/copy-to-postgres.js --apply --owner <UID> --email <อีเมลผู้ดูแล>
```

ตัวย้ายทำใน transaction เดียว (สำเร็จทั้งหมด หรือไม่เขียนเลย) แล้วอ่านกลับมาเทียบทุกแถว ต้องจบด้วยบรรทัดว่าตรงกันทั้งหมด

## เมื่อมีปัญหา

| อาการ | สาเหตุที่พบบ่อย |
|---|---|
| หน้าเว็บขึ้น "เชื่อมต่อ server ไม่ได้" นานเกิน 2 นาที | server หลับแล้วตื่นไม่ขึ้น ดู Render Logs |
| ล็อกอินแล้วเด้งกลับ / CORS error ใน Console | `CORS_ORIGIN` ไม่ตรงที่อยู่หน้าเว็บทุกตัวอักษร |
| ล็อกอิน Google แล้วไปหน้า localhost | Supabase Site URL / Redirect URLs ยังไม่ได้ตั้ง |
| server ไม่ยอมเปิด บอกขาดค่า | อ่านข้อความใน Logs แล้วเติมค่าตามนั้น |
| ใส่คีย์ Gemini ไม่ได้ | `NMT_KEY_SECRET` หายหรือถูกแก้ |
| Supabase ขึ้นว่าโปรเจคถูกพัก | ไม่มีคนใช้ราว 1 สัปดาห์ กด Restore ในหน้า Supabase |

สำรองข้อมูล ลองกู้ และย้อนกลับ ดู [สำรองข้อมูลและทางย้อนกลับ](backup-and-rollback.md)
