// หน้าก่อนเข้าใช้ (เฟส 4.4b): เข้าสู่ระบบ / สมัคร / ลืมรหัส / ตั้งรหัสใหม่ / ใช้บัตรเชิญ / ถูกระงับ
// สมัครได้ทุกคน แต่ใช้งานได้เมื่อมีบัตรเชิญ (server ตรวจ) · รหัสผ่านไปที่ Supabase โดยตรง ไม่ผ่าน server เรา
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, KeyRound, LogIn, LogOut, Mail, MessageSquare, RefreshCw, Ticket, UserPlus } from 'lucide-react'
import FeedbackSheet from '../components/FeedbackSheet'
import Logo from '../components/Logo'
import { Button, Notice } from '../components/ui'
import { inputClass } from '../lib/styles'
import { apiRequest } from '../api'
import { authMessage, inviteCodeOf, pendingInvite, setPendingInvite, signOut, siteUrl, supabase } from '../lib/auth'

function Frame({ title, children }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <title>{`${title} · NMT`}</title>
      <div className="mb-6 flex items-center gap-2">
        <Logo className="size-10" />
        <span className="text-2xl font-semibold tracking-wider text-(--nmt-logo)">NMT</span>
      </div>
      <h1 className="mb-4 text-xl font-semibold">{title}</h1>
      <div className="space-y-4">{children}</div>
    </main>
  )
}

function Field({ label, ...props }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium">{label}</span>
      <input className={inputClass} {...props} />
    </label>
  )
}

const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.2 3.5-8.8z" />
    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3a7.2 7.2 0 0 1-10.7-3.8h-4v3.1A12 12 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8z" />
    <path fill="#EA4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1A7.2 7.2 0 0 1 12 4.8z" />
  </svg>
)

// ยังไม่ได้เข้าสู่ระบบ
export function SignIn({ message }) {
  const [mode, setMode] = useState('signin') // signin | signup | forgot
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(message ? { type: 'warn', text: message } : null)
  const invited = Boolean(pendingInvite())

  const run = async (work) => {
    setBusy(true)
    setNotice(null)
    try {
      await work(await supabase())
    } catch (error) {
      setNotice({ type: 'error', text: authMessage(error) })
    } finally {
      setBusy(false)
    }
  }
  const submit = (e) => {
    e.preventDefault()
    run(async (client) => {
      if (mode === 'signin') {
        const { error } = await client.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        if (password.length < 8) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 8 ตัว')
        const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: siteUrl() } })
        if (error) throw error
        if (!data.session) setNotice({ type: 'ok', text: `ส่งลิงก์ยืนยันไปที่ ${email} แล้ว เปิดลิงก์ในเบราว์เซอร์นี้ (ดูในจดหมายขยะด้วย)` })
      } else {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: siteUrl() })
        if (error) throw error
        setNotice({ type: 'ok', text: `ถ้ามีบัญชีของ ${email} จะได้อีเมลตั้งรหัสใหม่ เปิดลิงก์ในเบราว์เซอร์นี้` })
      }
    })
  }
  const google = () =>
    run(async (client) => {
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: siteUrl() } })
      if (error) throw error
    })

  const titles = { signin: 'เข้าสู่ระบบ', signup: 'สมัครสมาชิก', forgot: 'ลืมรหัสผ่าน' }
  return (
    <Frame title={titles[mode]}>
      {invited && <Notice type="info">คุณได้รับบัตรเชิญแล้ว สมัครหรือเข้าสู่ระบบ แล้วระบบจะใช้บัตรให้เอง</Notice>}
      {notice && <Notice type={notice.type}>{notice.text}</Notice>}

      {mode !== 'forgot' && (
        <>
          <Button className="w-full" onClick={google} disabled={busy}>
            <GoogleMark /> ใช้บัญชี Google
          </Button>
          <p className="flex items-center gap-3 text-sm text-text-muted before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">หรือใช้อีเมล</p>
        </>
      )}

      <form onSubmit={submit} className="space-y-4">
        <Field label="อีเมล" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value.trim())} />
        {mode !== 'forgot' && (
          <Field
            label={mode === 'signup' ? 'ตั้งรหัสผ่าน (อย่างน้อย 8 ตัว)' : 'รหัสผ่าน'}
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            minLength={mode === 'signup' ? 8 : undefined}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
        <Button type="submit" variant="brand" className="w-full" disabled={busy} icon={mode === 'signin' ? LogIn : mode === 'signup' ? UserPlus : Mail}>
          {mode === 'signin' ? 'เข้าสู่ระบบ' : mode === 'signup' ? 'สมัคร' : 'ส่งลิงก์ตั้งรหัสใหม่'}
        </Button>
      </form>

      <div className="flex flex-wrap justify-between gap-2 text-sm">
        {mode === 'signin' ? (
          <>
            <button type="button" className="min-h-11 cursor-pointer text-brand underline" onClick={() => setMode('signup')}>
              ยังไม่มีบัญชี? สมัคร
            </button>
            <button type="button" className="min-h-11 cursor-pointer text-text-muted underline" onClick={() => setMode('forgot')}>
              ลืมรหัสผ่าน
            </button>
          </>
        ) : (
          <button type="button" className="min-h-11 cursor-pointer text-brand underline" onClick={() => setMode('signin')}>
            กลับไปเข้าสู่ระบบ
          </button>
        )}
      </div>
      {mode === 'signup' && <p className="text-sm text-text-muted">เว็บนี้เปิดเฉพาะคนที่ได้รับบัตรเชิญ สมัครได้ แต่จะใช้งานได้เมื่อใส่บัตรเชิญแล้ว</p>}
      <TermsLink />
    </Frame>
  )
}

// ฟอร์มตั้งรหัสใหม่ (ใช้ทั้งตอนมาจากลิงก์ลืมรหัส และเปลี่ยนรหัสจากเมนูบัญชี)
function PasswordForm({ onDone }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    if (password !== again) return setError('รหัสสองช่องไม่ตรงกัน')
    setBusy(true)
    setError('')
    try {
      const { error: failed } = await (await supabase()).auth.updateUser({ password })
      if (failed) throw failed
      setPassword('')
      setAgain('')
      await onDone()
    } catch (err) {
      setError(authMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {error && <Notice type="error">{error}</Notice>}
      <form onSubmit={submit} className="space-y-4">
        <Field label="รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Field label="พิมพ์อีกครั้ง" type="password" autoComplete="new-password" minLength={8} required value={again} onChange={(e) => setAgain(e.target.value)} />
        <Button type="submit" variant="brand" className="w-full" icon={KeyRound} disabled={busy}>
          บันทึกรหัสใหม่
        </Button>
      </form>
    </>
  )
}

// มาจากลิงก์ "ลืมรหัสผ่าน" ในอีเมล
export function SetPassword({ onDone }) {
  return (
    <Frame title="ตั้งรหัสผ่านใหม่">
      <PasswordForm onDone={onDone} />
    </Frame>
  )
}

// เปลี่ยนรหัสจากเมนูบัญชี (#/password) · บัญชี Google ตั้งรหัสเพิ่มได้ (เข้าด้วยอีเมล+รหัสได้อีกทาง)
export function ChangePassword() {
  const [done, setDone] = useState(false)
  return (
    <div className="mx-auto max-w-sm space-y-4">
      <title>เปลี่ยนรหัสผ่าน · NMT</title>
      <a href="#/settings" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> ตั้งค่า
      </a>
      <h1 className="font-reading text-2xl font-semibold">เปลี่ยนรหัสผ่าน</h1>
      {done ? <Notice type="ok">เปลี่ยนรหัสผ่านแล้ว ครั้งหน้าเข้าสู่ระบบด้วยรหัสใหม่</Notice> : <PasswordForm onDone={() => setDone(true)} />}
    </div>
  )
}

// login แล้วแต่ยังไม่เป็นสมาชิก → ใส่บัตรเชิญ (มีบัตรจากลิงก์ = ใช้ให้เอง)
export function NeedsInvite({ email, onJoined }) {
  const [code, setCode] = useState(pendingInvite() ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tried = useRef(false)

  const redeem = async (value) => {
    setBusy(true)
    setError('')
    try {
      await apiRequest('/auth/redeem', { method: 'POST', body: { code: inviteCodeOf(value) } })
      setPendingInvite(null)
      await onJoined()
    } catch (err) {
      setError(err.message)
      if (['INVITE_USED', 'INVITE_REVOKED', 'INVITE_EXPIRED', 'INVITE_INVALID'].includes(err.code)) setPendingInvite(null)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    const saved = pendingInvite()
    if (saved && !tried.current) {
      tried.current = true
      redeem(saved) // ใช้บัตรจากลิงก์ครั้งเดียวตอนเปิดหน้า
    }
  })

  return (
    <Frame title="ใส่บัตรเชิญ">
      <p className="text-text-muted">
        เข้าสู่ระบบเป็น <span className="font-medium text-text">{email || 'บัญชีนี้'}</span> แล้ว แต่ยังไม่ได้เป็นสมาชิก วางลิงก์หรือรหัสบัตรเชิญที่ได้จากผู้ดูแล
      </p>
      {error && <Notice type="error">{error}</Notice>}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          redeem(code)
        }}
        className="space-y-4"
      >
        <Field label="ลิงก์หรือรหัสบัตรเชิญ" required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
        <Button type="submit" variant="brand" className="w-full" icon={Ticket} disabled={busy || !code.trim()}>
          ใช้บัตรเชิญ
        </Button>
      </form>
      <Button variant="ghost" className="w-full" icon={LogOut} onClick={signOut}>
        ออกจากระบบ (ใช้บัญชีอื่น)
      </Button>
    </Frame>
  )
}

const TermsLink = () => (
  <a href="#/terms" className="inline-flex min-h-11 items-center text-sm text-text-muted underline hover:text-text">
    ข้อตกลงการใช้
  </a>
)

export function Suspended({ email }) {
  const [writing, setWriting] = useState(false)
  return (
    <Frame title="บัญชีถูกระงับ">
      <Notice type="warn">บัญชี {email || 'นี้'} ถูกระงับการใช้งาน ข้อมูลยังอยู่ครบ ถ้าคิดว่าผิดพลาด ส่งข้อความหาผู้ดูแลได้ที่ปุ่มข้างล่าง</Notice>
      <Button variant="brand" className="w-full" icon={MessageSquare} onClick={() => setWriting(true)}>
        ส่งข้อความหาผู้ดูแล
      </Button>
      {writing && <FeedbackSheet initialKind="appeal" onClose={() => setWriting(false)} />}
      <TermsLink />
      <Button variant="ghost" className="w-full" icon={LogOut} onClick={signOut}>
        ออกจากระบบ
      </Button>
    </Frame>
  )
}

export function AccountError({ message, onRetry }) {
  return (
    <Frame title="ติดต่อ server ไม่ได้">
      <Notice type="error">{message || 'server ไม่ตอบ ลองใหม่อีกครั้ง'}</Notice>
      <Button variant="brand" className="w-full" icon={RefreshCw} onClick={onRetry}>
        ลองใหม่
      </Button>
      <Button variant="ghost" className="w-full" icon={LogOut} onClick={signOut}>
        ออกจากระบบ
      </Button>
    </Frame>
  )
}

export function AccountLoading() {
  return (
    <main className="flex min-h-dvh items-center justify-center text-text-muted" role="status">
      กำลังตรวจบัญชี…
    </main>
  )
}
