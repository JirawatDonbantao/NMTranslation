// ถังขยะตอน (4.3d): ตอนที่ลบอยู่ที่นี่ 30 วัน กู้คืนได้ แล้วระบบลบจริงเอง · โหมดนักแปล หน้าเรื่อง
import { useEffect, useState } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, Notice } from './ui'

const dateTH = (ms) => new Date(ms).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' })

// refreshKey เปลี่ยน = โหลดใหม่ (เพิ่งลบตอน) · onRestored = รายการตอนต้องโหลดใหม่
function TrashPanel({ seriesId, refreshKey, onRestored, confirm, showToast }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    apiRequest(`/series/${seriesId}/trash`).then(
      (d) => !cancelled && setData(d),
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId, refreshKey])

  if (!data?.chapters.length && !error) return null
  const run = async (task, message) => {
    setBusy(true)
    setError('')
    try {
      await task()
      setData(await apiRequest(`/series/${seriesId}/trash`))
      if (message) showToast(message)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const name = (c) => c.titleTh ?? c.title
  const restore = (c) =>
    run(async () => {
      await apiRequest(`/chapters/${c.id}/restore`, { method: 'POST' })
      onRestored()
    }, `กู้คืน “${name(c)}” แล้ว`)
  const purge = async (c) => {
    const ok = await confirm({
      title: `ลบ “${name(c)}” ถาวร?`,
      lines: ['ต้นฉบับ คำแปล และจุดที่แก้ของตอนนี้หายถาวร กู้คืนไม่ได้', 'ไม่ใช้คำขอ'],
      confirmLabel: 'ลบถาวร',
      cancelLabel: 'เก็บไว้ในถัง',
      tone: 'danger',
    })
    if (ok) await run(() => apiRequest(`/chapters/${c.id}/permanent`, { method: 'DELETE' }), 'ลบถาวรแล้ว')
  }
  const empty = async () => {
    const ok = await confirm({
      title: `ล้างถังขยะ ${data.chapters.length} ตอน?`,
      lines: ['ทุกตอนในถังหายถาวร กู้คืนไม่ได้', 'ตอนที่ใช้อยู่ไม่ถูกแตะ'],
      confirmLabel: 'ล้างถังขยะ',
      cancelLabel: 'ยกเลิก',
      tone: 'danger',
    })
    if (ok) await run(() => apiRequest(`/series/${seriesId}/trash`, { method: 'DELETE' }), 'ล้างถังขยะแล้ว')
  }

  return (
    <details className="rounded-lg border border-border bg-surface text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 text-text-muted">
        <Trash2 size={16} aria-hidden="true" /> ถังขยะ ({data?.chapters.length ?? 0} ตอน) · ลบจริงเองเมื่อครบ {data?.days ?? 30} วัน
      </summary>
      <div className="space-y-3 border-t border-border p-4">
        {error && (
          <Notice type="error" onClose={() => setError('')}>
            {error}
          </Notice>
        )}
        <ul className="divide-y divide-border">
          {data?.chapters.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1 break-words">
                {name(c)}
                <span className="block text-xs text-text-muted">
                  ลบเมื่อ {dateTH(c.deletedAt)} · ลบจริง {dateTH(c.purgeAt)}
                  {c.hasTranslation ? ' · มีคำแปล' : ''}
                </span>
              </span>
              <Button size="sm" icon={RotateCcw} disabled={busy} onClick={() => restore(c)}>
                กู้คืน
              </Button>
              <Button size="sm" variant="ghostDanger" disabled={busy} onClick={() => purge(c)} aria-label={`ลบ ${name(c)} ถาวร`}>
                ลบถาวร
              </Button>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="danger" icon={Trash2} disabled={busy} onClick={empty}>
          ล้างถังขยะ
        </Button>
      </div>
    </details>
  )
}

export default TrashPanel
