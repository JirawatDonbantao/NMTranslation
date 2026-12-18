// ตั้งค่า (#/settings · 4.9 แบบ ค+ก): รวมทุกอย่างที่เคยกระจายอยู่ในเมนูบัญชี ปุ่มธีม และปุ่ม Aa ไว้หน้าเดียว
// บนสุด = ที่ปรับบ่อย (โหมด, พื้นหลัง, ตัวอักษร) · ล่าง = บัญชีและความช่วยเหลือ (ลิงก์ไปหน้าเดิม)
import { useState } from 'react'
import { ChevronDown, ChevronRight, FileText, KeyRound, LogOut, MessageSquare, Shield, Sparkles, UserCircle } from 'lucide-react'
import ModeSwitch from '../components/ModeSwitch'
import FeedbackSheet from '../components/FeedbackSheet'
import { ReadingLook, ReadingMore, ReadingPreview } from '../components/ReaderSettings'
import { Segmented } from '../components/ui'
import { useAppTheme, useReaderSettings } from '../lib/prefs'
import { useCurrentAccount } from '../lib/useAccount'
import { useAdminInbox } from '../lib/useAdminInbox'
import { signOut } from '../lib/auth'

function Section({ title, hint, children }) {
  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint && <p className="text-sm text-text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

// แถวลิงก์/ปุ่ม: ไอคอน · ชื่อ · คำอธิบายสั้น · ลูกศร
function Row({ icon: Icon, label, hint, href, onClick, badge, danger }) {
  const body = (
    <>
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" className={danger ? 'text-danger' : 'text-text-muted'} />
      <span className="min-w-0 flex-1">
        <span className={`block ${danger ? 'text-danger' : ''}`}>{label}</span>
        {hint && <span className="block truncate text-sm text-text-muted">{hint}</span>}
      </span>
      {badge > 0 && <span className="rounded-full bg-danger px-2 text-xs leading-5 text-bg">{badge}</span>}
      <ChevronRight size={18} aria-hidden="true" className="text-text-muted" />
    </>
  )
  const cls = 'flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-surface-2'
  return href ? (
    <a href={href} className={cls}>
      {body}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  )
}

function Settings() {
  const account = useCurrentAccount()
  const [reader, setReader] = useReaderSettings()
  const [appTheme, setAppTheme] = useAppTheme()
  const [more, setMore] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const isAdmin = account.auth && account.user?.role === 'admin'
  const inbox = useAdminInbox(isAdmin)
  const name = account.user?.name

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <title>ตั้งค่า · NMT</title>
      <h1 className="font-reading text-2xl font-semibold">ตั้งค่า</h1>

      {account.auth && (
        <a href="#/account" className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-surface p-4 hover:bg-surface-2">
          <UserCircle size={36} strokeWidth={1.5} aria-hidden="true" className="text-brand" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{name || 'ยังไม่ได้ตั้งชื่อเล่น'}</span>
            <span className="block text-sm text-text-muted">{name ? 'ชื่อที่โชว์ในเว็บแทนอีเมล · แตะเพื่อแก้' : 'แตะเพื่อตั้งชื่อที่โชว์แทนอีเมล'}</span>
          </span>
          <ChevronRight size={18} aria-hidden="true" className="text-text-muted" />
        </a>
      )}

      <Section title="โหมด" hint="นักอ่าน = อ่านอย่างเดียว · นักแปล = เพิ่มเรื่อง แปล แก้คำแปล คลังศัพท์">
        <ModeSwitch />
      </Section>

      <Section title="การอ่าน" hint="ใช้ในห้องอ่าน · ในห้องอ่านกดปุ่ม Aa เปลี่ยนได้เหมือนกัน">
        <ReadingPreview settings={reader} />
        <ReadingLook settings={reader} onChange={setReader} />
        <button
          type="button"
          aria-expanded={more}
          onClick={() => setMore(!more)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between border-t border-border pt-2 text-sm text-text-muted"
        >
          ตั้งค่าเพิ่ม (ความหนา ระยะบรรทัด ย่อหน้า ต้นฉบับ)
          <ChevronDown size={18} aria-hidden="true" className={more ? 'rotate-180' : ''} />
        </button>
        {more && <ReadingMore settings={reader} onChange={setReader} />}
      </Section>

      <Section title="หน้าตาเว็บ" hint="สีของหน้าอื่นนอกห้องอ่าน">
        <Segmented
          label="ธีมเว็บ"
          options={[
            ['light', 'สว่าง'],
            ['dark', 'กลางคืน'],
          ]}
          value={appTheme}
          onChange={setAppTheme}
        />
      </Section>

      <Section title="งานแปล">
        <Row icon={Sparkles} label="คีย์ Gemini" hint="คีย์ของคุณเอง ใช้แปลด้วย AI" href="#/keys" />
      </Section>

      <Section title="บัญชีและความช่วยเหลือ">
        <div className="-mx-2">
          {account.auth && <Row icon={UserCircle} label="บัญชีของฉัน" hint="ชื่อเล่น · ดาวน์โหลดงานทั้งหมด · ลบบัญชี" href="#/account" />}
          {account.auth && <Row icon={KeyRound} label="เปลี่ยนรหัสผ่าน" href="#/password" />}
          <Row icon={FileText} label="ข้อตกลงการใช้" href="#/terms" />
          <Row icon={MessageSquare} label="แจ้งเรา" hint="แจ้งปัญหา ข้อเสนอ หรือเรื่องอื่น" onClick={() => setFeedback(true)} />
          {isAdmin && <Row icon={Shield} label="ผู้ดูแล" hint={inbox ? `ข้อความใหม่ ${inbox}` : 'สมาชิก บัตรเชิญ ข้อความ'} badge={inbox} href={inbox ? '#/admin?tab=messages' : '#/admin'} />}
          {account.auth && <Row icon={LogOut} label="ออกจากระบบ" hint="เฉพาะเครื่องนี้" onClick={signOut} danger />}
        </div>
      </Section>
      {feedback && <FeedbackSheet onClose={() => setFeedback(false)} />}
    </div>
  )
}

export default Settings
