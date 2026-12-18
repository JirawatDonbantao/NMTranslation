// แท็บข้อความของผู้ดูแล (เฟส 4.7): ข้อความจาก "แจ้งเรา" + บันทึกจากระบบ (ลบบัญชีครบแล้ว → ลบล็อกอินใน Supabase เอง)
// ยังไม่มีตอบในเว็บ: ตอบทางอีเมลของผู้ส่งเอง · กดทำเสร็จแล้ว = ย้ายไปรายการจัดการแล้ว ย้อนกลับได้
import { useCallback, useEffect, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, LoadError, Notice, Segmented, Spinner } from './ui'
import { refreshInbox } from '../lib/useAdminInbox'

const KIND = {
  bug: 'แจ้งปัญหา',
  abuse: 'แจ้งละเมิด',
  contact: 'ติดต่อ',
  appeal: 'ขอทบทวน',
  account_deleted: 'ระบบ: ลบบัญชีครบแล้ว',
}
const timeOf = (ms) =>
  new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })

function AdminMessages({ onChange }) {
  const [state, setState] = useState('open')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      setList(await apiRequest(`/admin/feedback?state=${state}`))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [state])
  useEffect(() => {
    load() // eslint-disable-line react-hooks/set-state-in-effect -- โหลดเมื่อเปิดแท็บ/สลับรายการ
  }, [load])

  const resolve = async (item, resolved) => {
    setNotice('')
    try {
      await apiRequest(`/admin/feedback/${item.id}/resolve`, { method: 'POST', body: { resolved } })
    } catch (err) {
      setNotice(err.message)
    }
    await load()
    refreshInbox()
    onChange?.()
  }

  return (
    <section className="space-y-3">
      <Segmented
        label="รายการ"
        options={[
          ['open', 'ยังไม่จัดการ'],
          ['done', 'จัดการแล้ว'],
        ]}
        value={state}
        onChange={(value) => {
          setList(null)
          setState(value)
        }}
      />
      <p className="text-sm text-text-muted">ยังตอบในเว็บไม่ได้ ถ้าต้องตอบ ส่งอีเมลหาผู้ส่งเอง</p>
      {notice && (
        <Notice type="error" onClose={() => setNotice('')}>
          {notice}
        </Notice>
      )}
      {error ? (
        <LoadError message={error} />
      ) : !list ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="text-text-muted">{state === 'open' ? 'ไม่มีข้อความค้าง' : 'ยังไม่มีข้อความที่จัดการแล้ว'}</p>
      ) : (
        <ul className="space-y-3">
          {list.map((item) => (
            <li key={item.id} className="space-y-2 rounded-lg border border-border bg-surface p-3">
              <p className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className={`font-semibold ${item.kind === 'abuse' || item.kind === 'account_deleted' ? 'text-danger' : ''}`}>{KIND[item.kind] || item.kind}</span>
                <span className="text-text-muted">
                  {item.name || item.email || 'บัญชีที่ลบแล้ว'} · {timeOf(item.createdAt)}
                </span>
              </p>
              {item.seriesName && (
                <p className="text-sm">
                  เรื่อง: {item.seriesName}
                  {item.seriesSuspendedAt ? <span className="ml-2 text-danger">ระงับอยู่</span> : null}
                  <span className="ml-2 text-text-muted">(จัดการได้ที่แท็บเรื่อง)</span>
                </p>
              )}
              <p className="whitespace-pre-line break-words">{item.message}</p>
              {item.page && <p className="text-xs break-all text-text-muted">เปิดจากหน้า {item.page}</p>}
              {item.resolvedAt ? (
                <Button size="sm" icon={RotateCcw} onClick={() => resolve(item, false)}>
                  ย้ายกลับไปยังไม่จัดการ
                </Button>
              ) : (
                <Button size="sm" icon={Check} onClick={() => resolve(item, true)}>
                  ทำเสร็จแล้ว
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default AdminMessages
