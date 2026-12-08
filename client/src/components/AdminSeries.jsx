// แท็บเรื่องของผู้ดูแล (เฟส 4.7): ชื่อเรื่อง เจ้าของ จำนวนตอน · ระงับ (ต้องใส่เหตุผล เจ้าของเห็น) / ปลด
// ไม่เปิดอ่านเนื้อหา · ระงับ = เจ้าของยังอ่าน ดาวน์โหลด ลบได้ แต่แปล/แก้/เพิ่มไม่ได้ และงานแปลที่ค้างหยุด
import { useCallback, useEffect, useState } from 'react'
import { Ban, RotateCcw } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, LoadError, Notice, Spinner } from './ui'
import { inputClass } from '../lib/styles'
import { useConfirm } from '../lib/useConfirm'

const REASON_MAX = 300

function AdminSeries() {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // id เรื่องที่กำลังใส่เหตุผล
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, confirm] = useConfirm()

  const load = useCallback(async () => {
    try {
      setList(await apiRequest('/admin/series'))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [])
  useEffect(() => {
    load() // eslint-disable-line react-hooks/set-state-in-effect -- โหลดเมื่อเปิดแท็บ
  }, [load])

  const act = async (work) => {
    setBusy(true)
    setNotice('')
    try {
      await work()
      setEditing(null)
      setReason('')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setBusy(false)
    }
    await load()
  }
  const suspend = async (series) => {
    const text = reason.trim()
    const ok = await confirm({
      title: `ระงับเรื่อง “${series.name}”?`,
      lines: [`เจ้าของ: ${series.ownerEmail || '–'}`, `เหตุผลที่เจ้าของจะเห็น: ${text}`, 'งานแปลที่ค้างของเรื่องนี้จะหยุด · ปลดทีหลังได้'],
      confirmLabel: 'ระงับเรื่อง',
      tone: 'danger',
    })
    if (ok) act(() => apiRequest(`/admin/series/${series.id}/suspend`, { method: 'POST', body: { reason: text } }))
  }
  const unsuspend = async (series) => {
    const ok = await confirm({ title: `ปลดระงับ “${series.name}”?`, lines: ['เจ้าของแปลและแก้ได้ตามเดิม'], confirmLabel: 'ปลดระงับ', tone: 'brand' })
    if (ok) act(() => apiRequest(`/admin/series/${series.id}/unsuspend`, { method: 'POST', body: {} }))
  }

  return (
    <section className="space-y-3">
      {dialog}
      <p className="text-sm text-text-muted">เห็นแค่ชื่อเรื่องและจำนวนตอน ไม่เห็นเนื้อหา · ใช้เมื่อมีคนแจ้งละเมิด หรือเรื่องผิดข้อตกลง</p>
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
        <p className="text-text-muted">ยังไม่มีเรื่อง</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {list.map((series) => (
            <li key={series.id} className="space-y-2 px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate font-medium">
                    {series.name}
                    {series.suspendedAt && <span className="ml-2 text-sm font-normal text-danger">ระงับอยู่</span>}
                  </p>
                  <p className="text-sm text-text-muted">
                    {series.ownerEmail || 'ในเครื่อง'} · {series.chapterCount} ตอน
                  </p>
                  {series.suspendedAt && series.suspendReason && <p className="text-sm">เหตุผล: {series.suspendReason}</p>}
                </div>
                {series.suspendedAt ? (
                  <Button size="sm" icon={RotateCcw} disabled={busy} onClick={() => unsuspend(series)}>
                    ปลดระงับ
                  </Button>
                ) : editing !== series.id ? (
                  <Button
                    size="sm"
                    variant="ghostDanger"
                    icon={Ban}
                    onClick={() => {
                      setEditing(series.id)
                      setReason('')
                    }}
                  >
                    ระงับ
                  </Button>
                ) : null}
              </div>
              {editing === series.id && !series.suspendedAt && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 basis-60">
                    <span className="mb-1 block text-sm font-medium">เหตุผล (เจ้าของเรื่องจะเห็น)</span>
                    <input
                      className={inputClass}
                      value={reason}
                      maxLength={REASON_MAX}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="เช่น มีผู้แจ้งว่าเผยแพร่งานที่ไม่มีสิทธิ์"
                      autoFocus
                    />
                  </label>
                  <Button size="sm" variant="danger" disabled={busy || !reason.trim()} onClick={() => suspend(series)}>
                    ระงับเรื่องนี้
                  </Button>
                  <Button size="sm" onClick={() => setEditing(null)}>
                    ยกเลิก
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default AdminSeries
