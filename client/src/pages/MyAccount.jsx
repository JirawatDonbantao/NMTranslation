// บัญชีของฉัน (#/account · เฟส 4.7): ดาวน์โหลดทุกเรื่อง · ลบบัญชี (รอ 7 วัน ยกเลิกได้ · คีย์ลบทันที) · ทางลัด
// หลักคิด: ผู้ใช้เอางานออกได้เสมอก่อนลบ · ลบต้องพิมพ์ยืนยัน · บอกให้รู้ว่าอะไรหายทันที อะไรหายเมื่อไหร่
import { useEffect, useState } from 'react'
import { ArrowLeft, Download, FileText, KeyRound, MessageSquare, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, LoadError, Notice, Spinner } from '../components/ui'
import DownloadSheet from '../components/DownloadSheet'
import FeedbackSheet from '../components/FeedbackSheet'
import { inputClass, formatNumber } from '../lib/styles'
import { useCurrentAccount } from '../lib/useAccount'

const DELETE_CONFIRM = 'ลบบัญชี'
const deleteDate = (ms) =>
  new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })

// แถบเตือนบนทุกหน้า ระหว่างรอลบ
export function DeletingBanner() {
  const account = useCurrentAccount()
  const at = account.user?.deleteAfter
  if (!at) return null
  return (
    <div className="mx-auto max-w-6xl px-4 pt-3">
      <Notice type="warn">
        บัญชีนี้จะถูกลบวันที่ {deleteDate(at)} · ตอนนี้อ่านและดาวน์โหลดได้ แต่แปลหรือแก้ไม่ได้ ·{' '}
        <a href="#/account" className="font-medium text-brand underline">
          ดาวน์โหลดงาน / ยกเลิกการลบ
        </a>
      </Notice>
    </div>
  )
}

function MyAccount() {
  const account = useCurrentAccount()
  const [series, setSeries] = useState(null)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(null) // seriesId
  const [feedback, setFeedback] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null) // { type, text }
  const user = account.user
  const [nick, setNick] = useState(user?.name ?? '')
  const deleting = Boolean(user?.deleteAfter)
  const isAdmin = user?.role === 'admin'

  useEffect(() => {
    let alive = true
    apiRequest('/series')
      .then((list) => alive && setSeries(list))
      .catch((err) => alive && setError(err.message))
    return () => {
      alive = false
    }
  }, [])

  const run = async (work, done) => {
    setBusy(true)
    setNotice(null)
    try {
      await work()
      await account.recheck?.()
      setNotice({ type: 'ok', text: done })
      setTyped('')
    } catch (err) {
      setNotice({ type: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }
  // server ตัดช่องว่างเกินให้ → ใส่ชื่อที่เก็บจริงกลับในช่อง
  const saveName = () =>
    run(
      async () => setNick((await apiRequest('/me/name', { method: 'PUT', body: { name: nick } })).user.name),
      nick.trim() ? 'บันทึกชื่อเล่นแล้ว' : 'ลบชื่อเล่นแล้ว'
    )
  const requestDelete = () =>
    run(
      () => apiRequest('/me/delete', { method: 'POST', body: { confirm: typed.trim() } }),
      'รับคำขอลบแล้ว คีย์ Gemini ถูกลบแล้ว ข้อมูลอื่นจะลบเมื่อครบ 7 วัน'
    )
  const cancelDelete = () =>
    run(() => apiRequest('/me/delete/cancel', { method: 'POST', body: {} }), 'ยกเลิกการลบแล้ว ใช้งานได้ตามเดิม ถ้าจะแปลต่อ ใส่คีย์ Gemini ใหม่ที่หน้าคีย์')

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <title>บัญชีของฉัน · NMT</title>
      <div>
        <a href="#/settings" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
          <ArrowLeft size={18} aria-hidden="true" /> ตั้งค่า
        </a>
        <h1 className="font-reading text-2xl font-semibold">บัญชีของฉัน</h1>
      </div>
      {account.auth && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">ชื่อเล่น</h2>
          <p className="text-sm text-text-muted">ชื่อที่โชว์ในเว็บแทนอีเมล ซ้ำกับคนอื่นได้ ยาวไม่เกิน 40 ตัวอักษร</p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              saveName()
            }}
          >
            <label htmlFor="nickname" className="sr-only">
              ชื่อเล่น
            </label>
            <input
              id="nickname"
              className={`${inputClass} min-w-0 flex-1 basis-48`}
              value={nick}
              maxLength={40}
              placeholder="เช่น วัฒน์"
              onChange={(event) => setNick(event.target.value)}
            />
            <Button type="submit" disabled={busy || nick.trim() === (user?.name ?? '')}>
              บันทึก
            </Button>
          </form>
          {user?.email && <p className="text-sm text-text-muted">อีเมลเข้าสู่ระบบ (เห็นคนเดียว): {user.email}</p>}
        </section>
      )}
      {notice && (
        <Notice type={notice.type} onClose={() => setNotice(null)}>
          {notice.text}
        </Notice>
      )}

      {deleting && (
        <section className="space-y-3 rounded-lg border border-accent/60 bg-accent-soft p-4">
          <h2 className="text-lg font-semibold">บัญชีนี้รอลบ</h2>
          <p>
            จะลบเรื่อง ตอน คำแปล และคลังศัพท์ทั้งหมดวันที่ <strong>{deleteDate(user.deleteAfter)}</strong> · ก่อนถึงวันนั้นดาวน์โหลดงานไว้ได้ข้างล่าง
          </p>
          <Button variant="brand" icon={RotateCcw} onClick={cancelDelete} disabled={busy}>
            ยกเลิกการลบ
          </Button>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">ดาวน์โหลดงานของฉัน</h2>
        <p className="text-sm text-text-muted">เลือกเรื่อง แล้วเลือกช่วงตอนและชนิดไฟล์ (PDF / Word / TXT)</p>
        {error ? (
          <LoadError message={error} />
        ) : !series ? (
          <Spinner />
        ) : series.length === 0 ? (
          <p className="text-text-muted">ยังไม่มีเรื่อง</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {series.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="text-sm text-text-muted">
                    แปลแล้ว {formatNumber(s.doneCount)}/{formatNumber(s.chapterCount)} ตอน
                    {s.suspendedAt && <span className="ml-2 text-danger">ถูกระงับ</span>}
                  </p>
                </div>
                <Button size="sm" icon={Download} onClick={() => setDownloading(s.id)} disabled={!s.doneCount}>
                  ดาวน์โหลด
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">ตั้งค่าและช่วยเหลือ</h2>
        <div className="flex flex-wrap gap-2">
          <Button icon={Sparkles} onClick={() => (window.location.hash = '#/keys')}>
            คีย์ Gemini
          </Button>
          {account.auth && (
            <Button icon={KeyRound} onClick={() => (window.location.hash = '#/password')}>
              เปลี่ยนรหัสผ่าน
            </Button>
          )}
          <Button icon={FileText} onClick={() => (window.location.hash = '#/terms')}>
            ข้อตกลงการใช้
          </Button>
          <Button icon={MessageSquare} onClick={() => setFeedback(true)}>
            แจ้งเรา
          </Button>
        </div>
      </section>

      {account.auth && !deleting && (
        <section className="space-y-3 rounded-lg border border-danger/40 p-4">
          <h2 className="text-lg font-semibold">ลบบัญชี</h2>
          {isAdmin ? (
            <p className="text-text-muted">บัญชีผู้ดูแลลบจากหน้านี้ไม่ได้ (เว็บต้องมีผู้ดูแลเสมอ)</p>
          ) : (
            <>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                <li>
                  <strong>ทันที:</strong> คีย์ Gemini ถูกลบจากเว็บ และหยุดงานแปลที่ค้างในคิว (คีย์ที่ Google ยังใช้ได้ ถ้าเปลี่ยนใจ ใส่คีย์เดิมได้)
                </li>
                <li>
                  <strong>หลัง 7 วัน:</strong> เรื่อง ตอน คำแปล คลังศัพท์ และข้อความที่เคยส่ง ลบถาวร
                </li>
                <li>ระหว่าง 7 วันนี้ ยังเข้ามาอ่าน ดาวน์โหลด และกดยกเลิกได้</li>
                <li>ถ้าอยากปิดคีย์จริงๆ ให้ลบที่ Google AI Studio ด้วย (เราปิดคีย์ที่ Google ให้ไม่ได้)</li>
              </ul>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">พิมพ์คำว่า “{DELETE_CONFIRM}” เพื่อยืนยัน</span>
                <input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
              <Button variant="danger" icon={Trash2} onClick={requestDelete} disabled={busy || typed.trim() !== DELETE_CONFIRM}>
                ขอลบบัญชี
              </Button>
            </>
          )}
        </section>
      )}

      {downloading && <DownloadSheet seriesId={downloading} onClose={() => setDownloading(null)} />}
      {feedback && <FeedbackSheet onClose={() => setFeedback(false)} />}
    </div>
  )
}

export default MyAccount
