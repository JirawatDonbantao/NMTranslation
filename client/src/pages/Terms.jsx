// ข้อตกลงการใช้ (เฟส 4.7) · เปิดได้โดยไม่ต้องล็อกอิน (#/terms) + หน้าติ๊กยืนยันตอนเข้าใช้ครั้งแรก/ข้อตกลงเปลี่ยน
// แก้ข้อความแล้วต้องเปลี่ยน TERMS_VERSION ที่นี่ และใน server/src/services/terms.js ให้ตรงกัน (test ตรวจ) → ทุกคนต้องกดยอมรับใหม่
// ร่างที่วัฒน์อนุมัติ: docs/terms-draft.md · ไม่ใช่คำแนะนำทางกฎหมาย
import { useState } from 'react'
import { ArrowLeft, Check, LogOut, MessageSquare } from 'lucide-react'
import Logo from '../components/Logo'
import { Button, Notice } from '../components/ui'
import { apiRequest } from '../api'
import { signOut } from '../lib/auth'
import FeedbackSheet from '../components/FeedbackSheet'

export const TERMS_VERSION = '2026-12-08'
const TERMS_DATE = '8 ธันวาคม 2569'
const BACKUP_WEEKS = 4

function Section({ title, children }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}
const List = ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>

export function TermsText() {
  return (
    <div className="space-y-6 leading-relaxed">
      <p className="text-sm text-text-muted">ฉบับวันที่ {TERMS_DATE} · อ่านจบในราว 2 นาที</p>
      <Section title="NMT คืออะไร">
        <p>
          เว็บช่วยแปลนิยายภาษาอังกฤษเป็นภาษาไทยด้วย AI (Google Gemini) แล้วเก็บไว้อ่าน แก้ และดาวน์โหลด เว็บนี้ทำโดยคนคนเดียวเพื่อใช้เองและเป็นผลงาน
          เปิดให้ใช้เฉพาะคนที่ได้รับบัตรเชิญ ไม่เก็บเงิน
        </p>
      </Section>
      <Section title="ใครใช้ได้">
        <List>
          <li>คนที่ได้รับบัตรเชิญจากผู้ดูแล</li>
          <li>อายุ 18 ปีขึ้นไป และอยู่ในประเทศไทย (เป็นเงื่อนไขของ Google สำหรับการใช้ Gemini แบบนี้)</li>
        </List>
      </Section>
      <Section title="คุณใส่อะไรได้บ้าง">
        <List>
          <li>ใส่ได้เฉพาะงานที่คุณมีสิทธิ์ใช้ เช่น งานของคุณเอง งานที่เจ้าของอนุญาต หรืองานที่หมดลิขสิทธิ์แล้ว</li>
          <li>
            ถ้าแปลไว้อ่านเองเป็นการส่วนตัว <strong>ห้ามนำคำแปลของงานที่คุณไม่มีสิทธิ์ไปเผยแพร่ต่อ</strong>
          </li>
          <li>คุณรับผิดชอบสิ่งที่คุณใส่และสิ่งที่คุณนำออกไปใช้</li>
        </List>
      </Section>
      <Section title="คีย์ AI ของคุณ">
        <List>
          <li>
            แต่ละบัญชีใช้คีย์ Gemini ของตัวเอง คำขอแปลส่งตรงไปที่ Google ด้วยคีย์นั้น และ<strong>ใช้โควตาของคุณ</strong>
          </li>
          <li>
            การใช้ Gemini อยู่ใต้ข้อตกลงของ Google ด้วย ถ้าใช้คีย์แบบฟรี <strong>Google อาจนำข้อความที่ส่งไปใช้ปรับปรุงบริการของเขา</strong>{' '}
            อย่าส่งงานที่ไม่อยากให้ใครเห็น
          </li>
          <li>เราเก็บคีย์แบบเข้ารหัส ไม่แสดงคีย์เต็มอีก และคุณลบได้ตลอด</li>
        </List>
      </Section>
      <Section title="เราเก็บอะไร และใครเห็นได้">
        <List>
          <li>เก็บ: อีเมลที่ใช้ล็อกอิน, เรื่อง ตอน คำแปล คลังศัพท์ที่คุณใส่, คีย์ (เข้ารหัส), จำนวนคำขอที่ใช้, ข้อความที่คุณส่งหาเรา</li>
          <li>
            <strong>สมาชิกคนอื่นมองไม่เห็นเรื่องของคุณ</strong>
          </li>
          <li>ผู้ดูแลเห็นในหน้าผู้ดูแลแค่ อีเมล ชื่อเรื่อง จำนวนตอน และจำนวนคำขอ</li>
          <li>
            <strong>บอกตรงๆ:</strong> ผู้ดูแลระบบเข้าถึงฐานข้อมูลได้ทั้งหมดในทางเทคนิค จะเปิดดูเนื้อหาเฉพาะเมื่อจำเป็น เช่น มีคนร้องเรียน
            หรือต้องแก้ปัญหาที่คุณแจ้งมา
          </li>
          <li>ข้อมูลเก็บที่ผู้ให้บริการ Supabase (ฐานข้อมูล) Render (server) และ Cloudflare (หน้าเว็บ)</li>
          <li>พื้นที่ต่อบัญชีมีจำกัด (ตอนนี้ 40 MB หรือประมาณนิยายยาว 1,500 ตอน)</li>
        </List>
      </Section>
      <Section title="เอางานออก และลบบัญชี">
        <List>
          <li>ดาวน์โหลดงานแปลได้ตลอดจากหน้าบัญชีของฉัน เป็น PDF / Word / TXT</li>
          <li>
            <strong>ลบบัญชี:</strong> คีย์ AI ถูกลบทันที ส่วนเรื่องและข้อมูลอื่นจะลบจริงหลัง 7 วัน ระหว่างนั้นยังเข้ามาอ่านและดาวน์โหลดได้ และกดยกเลิกได้
          </li>
          <li>สำเนาสำรองที่ผู้ดูแลเก็บไว้จะหมดไปเองภายใน {BACKUP_WEEKS} สัปดาห์</li>
        </List>
      </Section>
      <Section title="การระงับ">
        <List>
          <li>ถ้ามีการร้องเรียนหรือใช้งานผิดข้อตกลง ผู้ดูแลอาจระงับบางเรื่องหรือทั้งบัญชี</li>
          <li>เรื่องที่ถูกระงับ: คุณยังอ่าน ดาวน์โหลด และลบได้ แต่แปลและแก้ไม่ได้ จะเห็นเหตุผล และกด “ขอทบทวน” ได้</li>
          <li>บัญชีที่ถูกระงับยังส่งข้อความหาผู้ดูแลได้</li>
        </List>
      </Section>
      <Section title="ติดต่อเรา">
        <p>
          ใช้ปุ่ม <strong>“แจ้งเรา”</strong> ในเมนูบัญชี: แจ้งปัญหา / แจ้งละเมิด / ติดต่อทั่วไป
        </p>
      </Section>
      <Section title="ข้อจำกัด">
        <List>
          <li>คำแปลมาจาก AI อาจผิดได้ ตรวจก่อนนำไปใช้</li>
          <li>เว็บอาจหยุดชั่วคราว หรือช้าตอนเพิ่งตื่น (ใช้ server แผนฟรี)</li>
          <li>
            <strong>ถ้าจะปิดเว็บ จะแจ้งล่วงหน้าอย่างน้อย 30 วัน</strong> ให้ดาวน์โหลดงานทัน
          </li>
        </List>
      </Section>
      <Section title="ถ้าข้อตกลงเปลี่ยน">
        <p>จะบอกในเว็บ และขอให้กดยอมรับใหม่ก่อนใช้ต่อ</p>
      </Section>
    </div>
  )
}

// #/terms (อ่านได้ทุกคน ไม่ต้องล็อกอิน)
export function TermsPage() {
  const back = () => (window.history.length > 1 ? window.history.back() : (window.location.hash = '#/'))
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <title>ข้อตกลงการใช้ · NMT</title>
      <button type="button" onClick={back} className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> กลับ
      </button>
      <h1 className="mb-4 font-reading text-2xl font-semibold">ข้อตกลงการใช้ NMT</h1>
      <TermsText />
    </main>
  )
}

function Tick({ checked, onChange, children }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" className="size-5 shrink-0 accent-(--color-brand)" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

// ก่อนใช้ครั้งแรก / ข้อตกลงเปลี่ยนรุ่น: อ่าน + ติ๊ก 3 ข้อ → ยอมรับ
export function TermsGate({ email, updated, onAccepted }) {
  const [adult, setAdult] = useState(false)
  const [inThailand, setInThailand] = useState(false)
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState(false)
  const ready = adult && inThailand && agree

  const accept = async () => {
    setBusy(true)
    setError('')
    try {
      await apiRequest('/me/terms', { method: 'POST', body: { version: TERMS_VERSION, adult, inThailand } })
      await onAccepted()
    } catch (err) {
      setError(err.code === 'TERMS_OUTDATED' ? 'ข้อตกลงมีรุ่นใหม่ กำลังโหลดหน้าใหม่…' : err.message)
      if (err.code === 'TERMS_OUTDATED') setTimeout(() => window.location.reload(), 1500)
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <title>ข้อตกลงการใช้ · NMT</title>
      <div className="mb-6 flex items-center gap-2">
        <Logo className="size-10" />
        <span className="text-2xl font-semibold tracking-wider text-(--nmt-logo)">NMT</span>
      </div>
      <h1 className="mb-2 font-reading text-2xl font-semibold">{updated ? 'ข้อตกลงการใช้มีรุ่นใหม่' : 'ก่อนเริ่มใช้ อ่านข้อตกลงสั้นๆ'}</h1>
      <p className="mb-6 text-text-muted">
        {email ? `บัญชี ${email} · ` : ''}
        {updated ? 'อ่านแล้วกดยอมรับอีกครั้งเพื่อใช้ต่อ ข้อมูลของคุณยังอยู่ครบ' : 'กดยอมรับครั้งเดียว ข้อตกลงเปลี่ยนเมื่อไหร่จะถามใหม่'}
      </p>
      <div className="rounded-lg border border-border bg-surface p-4 sm:p-6">
        <TermsText />
      </div>
      <div className="mt-6 space-y-1 rounded-lg border border-border bg-surface p-4">
        <Tick checked={adult} onChange={setAdult}>
          ฉันอายุ 18 ปีขึ้นไป
        </Tick>
        <Tick checked={inThailand} onChange={setInThailand}>
          ฉันอยู่ในประเทศไทย
        </Tick>
        <Tick checked={agree} onChange={setAgree}>
          ฉันอ่านและยอมรับข้อตกลงการใช้ข้างบน
        </Tick>
      </div>
      {error && (
        <div className="mt-4">
          <Notice type="error">{error}</Notice>
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="brand" icon={Check} onClick={accept} disabled={!ready || busy} className="flex-1 basis-48">
          {busy ? 'กำลังบันทึก…' : 'เริ่มใช้'}
        </Button>
        <Button variant="ghost" icon={MessageSquare} onClick={() => setFeedback(true)}>
          สงสัย ถามผู้ดูแล
        </Button>
        <Button variant="ghost" icon={LogOut} onClick={signOut}>
          ออกจากระบบ
        </Button>
      </div>
      {!ready && <p className="mt-2 text-sm text-text-muted">ติ๊กให้ครบ 3 ข้อก่อน ปุ่มเริ่มใช้จึงจะกดได้</p>}
      {feedback && <FeedbackSheet initialKind="contact" onClose={() => setFeedback(false)} />}
    </main>
  )
}
