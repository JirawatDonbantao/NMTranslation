// แจ้งเรา (เฟส 4.7): ส่งข้อความถึงผู้ดูแล → แท็บข้อความในหน้าผู้ดูแล
// แนบหน้าที่เปิดอยู่ให้เอง · ขอทบทวนเรื่องที่ถูกระงับ = ส่ง seriesId ไปด้วย · ใช้ได้แม้บัญชีถูกระงับ
import { useState } from 'react'
import { Send } from 'lucide-react'
import Sheet from './Sheet'
import { Button, Notice, Segmented } from './ui'
import { inputClass } from '../lib/styles'
import { apiRequest } from '../api'

const FEEDBACK_KINDS = [
  { value: 'bug', label: 'แจ้งปัญหา', hint: 'อะไรไม่ทำงาน หรือทำงานแปลกๆ เล่าว่ากดอะไรแล้วเกิดอะไรขึ้น' },
  { value: 'abuse', label: 'แจ้งละเมิด', hint: 'งานที่ละเมิดลิขสิทธิ์หรือผิดข้อตกลง บอกว่าเป็นเรื่องไหน และเกี่ยวข้องอย่างไร' },
  { value: 'contact', label: 'ติดต่อทั่วไป', hint: 'คำถาม ข้อเสนอ หรือเรื่องอื่น' },
  { value: 'appeal', label: 'ขอทบทวน', hint: 'บอกว่าทำไมคิดว่าการระงับผิดพลาด' },
]
const MAX = 2000

function FeedbackSheet({ initialKind = 'bug', seriesId = null, seriesName = '', onClose }) {
  const [kind, setKind] = useState(initialKind)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  // ขอทบทวนแสดงเฉพาะตอนที่เปิดมาจากเรื่อง/บัญชีที่ถูกระงับ
  const kinds = FEEDBACK_KINDS.filter((k) => k.value !== 'appeal' || initialKind === 'appeal')
  const current = FEEDBACK_KINDS.find((k) => k.value === kind)

  const send = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await apiRequest('/feedback', { method: 'POST', body: { kind, message, page: window.location.hash.slice(0, 200), seriesId } })
      setSent(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="แจ้งเรา" onClose={onClose}>
      {sent ? (
        <div className="space-y-4">
          <Notice type="ok">ส่งแล้ว ผู้ดูแลจะเห็นในหน้าผู้ดูแล ถ้าต้องตอบกลับจะติดต่อทางอีเมลของบัญชีนี้</Notice>
          <Button variant="brand" className="w-full" onClick={onClose}>
            ปิด
          </Button>
        </div>
      ) : (
        <form onSubmit={send} className="space-y-4">
          {seriesName && <p className="text-sm text-text-muted">เรื่อง: {seriesName}</p>}
          {kinds.length > 1 && <Segmented label="ประเภท" options={kinds.map(({ value, label }) => [value, label])} value={kind} onChange={setKind} />}
          <label className="block">
            <span className="mb-1 block font-medium">ข้อความ</span>
            <textarea
              className={`${inputClass} min-h-40`}
              value={message}
              maxLength={MAX}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={current?.hint}
              required
            />
            <span className="mt-1 block text-right text-xs text-text-muted">
              {message.length}/{MAX}
            </span>
          </label>
          <p className="text-sm text-text-muted">ระบบแนบหน้าที่คุณเปิดอยู่ไปให้ด้วย ไม่แนบเนื้อหาเรื่อง</p>
          {error && <Notice type="error">{error}</Notice>}
          <Button type="submit" variant="brand" icon={Send} className="w-full" disabled={busy || !message.trim()}>
            {busy ? 'กำลังส่ง…' : 'ส่ง'}
          </Button>
        </form>
      )}
    </Sheet>
  )
}

export default FeedbackSheet
