// หน้าผู้ดูแล (เฟส 4.4d + 4.7): แท็บ สมาชิก (บัตรเชิญ · ระงับ/เปิดใช้) · ข้อความ (แจ้งเรา) · เรื่อง (ระงับ/ปลด)
// เห็นแค่ชื่อเรื่องและจำนวน ไม่เห็นเนื้อหาเรื่องและคีย์ของใคร · ยกเลิกบัตร/ระงับ ต้องกดยืนยันอีกขั้น
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Ban, Check, Copy, Plus, RotateCcw, Ticket, XCircle } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, LoadError, Notice, PageSkeleton } from '../components/ui'
import { inputClass } from '../lib/styles'
import { useConfirm } from '../lib/useConfirm'
import { siteUrl } from '../lib/auth'
import { useRoute } from '../lib/router'
import { refreshInbox } from '../lib/useAdminInbox'
import AdminMessages from '../components/AdminMessages'
import AdminSeries from '../components/AdminSeries'

const dateOf = (ms) => (ms ? new Date(ms).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '–')
const STATE = { open: 'ยังไม่ใช้', used: 'ใช้แล้ว', revoked: 'ยกเลิก', expired: 'หมดอายุ' }
const inviteLink = (code) => `${siteUrl()}#/join?invite=${code}`

const TABS = [
  ['members', 'สมาชิก'],
  ['messages', 'ข้อความ'],
  ['series', 'เรื่อง'],
]

function Admin() {
  const route = useRoute()
  const tab = TABS.some(([key]) => key === route.query.get('tab')) ? route.query.get('tab') : 'members'
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [label, setLabel] = useState('')
  const [fresh, setFresh] = useState(null) // บัตรที่เพิ่งสร้าง (เห็นรหัสครั้งเดียว)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState('')
  const [dialog, confirm] = useConfirm()

  const load = useCallback(async () => {
    try {
      const [summary, invites, users] = await Promise.all([apiRequest('/admin/summary'), apiRequest('/admin/invites'), apiRequest('/admin/users')])
      setData({ summary, invites, users })
      refreshInbox()
    } catch (err) {
      setError(err.message)
    }
  }, [])
  useEffect(() => {
    load() // eslint-disable-line react-hooks/set-state-in-effect -- โหลดข้อมูลตอนเปิดหน้า
  }, [load])

  // งานผู้ดูแลทีละอย่าง: กดซ้ำเร็วๆ ไม่ส่งซ้ำ (เคยสร้างบัตรเชิญได้ 2 ใบ ใบแรกไม่เห็นลิงก์ · ตรวจก่อน 4.8)
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const act = async (work) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setNotice('')
    try {
      await work()
    } catch (err) {
      setNotice(err.message)
    }
    await load()
    running.current = false
    setBusy(false)
  }
  const create = () =>
    act(async () => {
      const invite = await apiRequest('/admin/invites', { method: 'POST', body: { label } })
      setFresh({ ...invite, label })
      setCopied(false)
      setLabel('')
    })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink(fresh.code))
      setCopied(true)
    } catch {
      setNotice('คัดลอกไม่ได้ เลือกลิงก์แล้วคัดลอกเอง')
    }
  }
  const revoke = async (invite) => {
    const ok = await confirm({ title: 'ยกเลิกบัตรเชิญนี้?', lines: [invite.label && `บัตร: ${invite.label}`, 'ลิงก์นี้จะใช้ไม่ได้อีก และคืนที่ว่าง 1 ที่'], confirmLabel: 'ยกเลิกบัตร', tone: 'danger' })
    if (ok) act(() => apiRequest(`/admin/invites/${invite.id}`, { method: 'DELETE' }))
  }
  const setStatus = async (user, status) => {
    const suspend = status === 'suspended'
    const ok = await confirm({
      title: suspend ? `ระงับ ${user.name || user.email}?` : `เปิดใช้ ${user.name || user.email} อีกครั้ง?`,
      lines: suspend ? ['เข้าใช้ไม่ได้จนกว่าจะเปิดคืน ข้อมูลยังอยู่ครบ', 'คืนที่ว่าง 1 ที่'] : ['ใช้ที่ว่าง 1 ที่'],
      confirmLabel: suspend ? 'ระงับ' : 'เปิดใช้',
      tone: suspend ? 'danger' : 'brand',
    })
    if (ok) act(() => apiRequest(`/admin/users/${encodeURIComponent(user.id)}/status`, { method: 'POST', body: { status } }))
  }

  if (error) return <LoadError message={error} />
  if (!data) return <PageSkeleton />
  const { summary, invites, users } = data
  const full = summary.used >= summary.max

  return (
    <div className="space-y-8">
      <title>ผู้ดูแล · NMT</title>
      {dialog}
      <div>
        <a href="#/settings" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
          <ArrowLeft size={18} aria-hidden="true" /> ตั้งค่า
        </a>
        <h1 className="font-reading text-2xl font-semibold">ผู้ดูแล</h1>
        <p className="text-text-muted">
          ที่นั่งสมาชิก {summary.used}/{summary.max} (ใช้งาน {summary.members} · บัตรที่ยังไม่ใช้ {summary.openInvites}) · ไม่นับผู้ดูแล
        </p>
        {summary.network && (
          <p className="text-sm text-text-muted">
            IP ของคุณที่ server เห็น: <span className="font-mono">{summary.network.ip || '?'}</span>
            {summary.network.internal && ' (เป็นที่อยู่วงใน = เห็นตัวกลาง ไม่ใช่ IP จริง)'} · ผ่านตัวกลาง {summary.network.forwardedHops} ชั้น
          </p>
        )}
      </div>
      <nav aria-label="เมนูผู้ดูแล" className="flex items-center overflow-x-auto border-b border-border">
        {TABS.map(([key, text]) => (
          <a
            key={key}
            href={key === 'members' ? '#/admin' : `#/admin?tab=${key}`}
            aria-current={tab === key ? 'page' : undefined}
            className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 border-b-[3px] px-3 whitespace-nowrap -outline-offset-2 ${tab === key ? 'border-brand font-semibold text-text' : 'border-transparent text-text-muted hover:text-text'}`}
          >
            {text}
            {key === 'messages' && summary.openFeedback > 0 && (
              <span className="rounded-full bg-danger px-2 py-0.5 text-xs font-medium text-white">{summary.openFeedback}</span>
            )}
          </a>
        ))}
      </nav>
      {notice && <Notice type="error" onClose={() => setNotice('')}>{notice}</Notice>}
      {tab === 'messages' && <AdminMessages onChange={load} />}
      {tab === 'series' && <AdminSeries />}
      {tab === 'members' && (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">บัตรเชิญ</h2>
            <p className="text-sm text-text-muted">บัตร 1 ใบ ใช้ได้ 1 คน ภายใน 7 วัน · ส่งลิงก์ให้คนที่ไว้ใจเท่านั้น</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 basis-48">
                <span className="mb-1 block text-sm font-medium">ชื่อเรียก (ไม่บังคับ)</span>
                <input className={inputClass} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="เช่น บัญชีรองของฉัน" />
              </label>
              <Button variant="brand" icon={Plus} onClick={create} disabled={full || busy}>
                สร้างบัตรเชิญ
              </Button>
            </div>
            {full && <Notice type="warn">ที่นั่งเต็มแล้ว ยกเลิกบัตรที่ยังไม่ใช้ หรือระงับบัญชีก่อน</Notice>}
            {fresh && (
              <Notice type="ok" onClose={() => setFresh(null)}>
                <p className="font-medium">สร้างบัตรแล้ว{fresh.label ? ` (${fresh.label})` : ''} · ลิงก์นี้เห็นครั้งเดียว คัดลอกเก็บไว้ก่อนปิด</p>
                <p className="my-2 rounded border border-border bg-surface p-2 font-mono text-xs break-all select-all">{inviteLink(fresh.code)}</p>
                <Button size="sm" icon={copied ? Check : Copy} onClick={copy}>
                  {copied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
                </Button>
                <span className="ml-2 text-sm text-text-muted">หมดอายุ {dateOf(fresh.expiresAt)}</span>
              </Notice>
            )}
            {invites.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                {invites.map((invite) => (
                  <li key={invite.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <Ticket size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                    <span className="min-w-0 flex-1 basis-40 truncate">{invite.label || `บัตร #${invite.id}`}</span>
                    <span className="text-sm text-text-muted">
                      {STATE[invite.state]}
                      {invite.state === 'used' && invite.usedEmail ? ` · ${invite.usedEmail}` : ''}
                      {invite.state === 'open' ? ` · ถึง ${dateOf(invite.expiresAt)}` : ''}
                    </span>
                    {invite.state === 'open' && (
                      <Button size="sm" variant="ghostDanger" icon={XCircle} onClick={() => revoke(invite)}>
                        ยกเลิก
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">สมาชิก</h2>
            {users.length === 0 ? (
              <p className="text-text-muted">ยังไม่มีสมาชิก</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                {users.map((user) => (
                  <li key={user.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate font-medium">
                        {user.name || 'ยังไม่ตั้งชื่อ'}
                        {user.email && <span className="ml-2 text-sm font-normal text-text-muted">{user.email}</span>}
                        {user.role === 'admin' && <span className="ml-2 text-sm font-normal text-brand">ผู้ดูแล</span>}
                        {user.status === 'suspended' && <span className="ml-2 text-sm font-normal text-danger">ระงับอยู่</span>}
                        {user.deleteAfter && <span className="ml-2 text-sm font-normal text-danger">รอลบ {dateOf(user.deleteAfter)}</span>}
                      </p>
                      <p className="text-sm text-text-muted">
                        {user.seriesCount} เรื่อง · {user.chapterCount} ตอน · ใช้ AI {user.requests30d} ครั้งใน 30 วัน · สมัคร {dateOf(user.createdAt)}
                      </p>
                    </div>
                    {user.role !== 'admin' &&
                      (user.status === 'suspended' ? (
                        <Button size="sm" icon={RotateCcw} onClick={() => setStatus(user, 'active')}>
                          เปิดใช้
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghostDanger" icon={Ban} onClick={() => setStatus(user, 'suspended')}>
                          ระงับ
                        </Button>
                      ))}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export default Admin
