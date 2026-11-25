// ดาวน์โหลดงานแปล (เฟส 4.2): ตอนนี้ / ช่วงบท / ทั้งเรื่อง → PDF Word TXT Markdown · chapterId = ตอนที่เปิดอยู่ (ไม่มี = มาจากหน้าเรื่อง)
import { useEffect, useRef, useState } from 'react'
import { FileDown, FileText, FileType, Hash } from 'lucide-react'
import { apiBlob, apiRequest } from '../api'
import { bookFileName, saveBlob, toDocx, toMarkdown, toTxt } from '../lib/bookFiles'
import { bookPlan } from '../lib/bookPlan'
import { shortLabel } from '../lib/chapters'
import { inputClass } from '../lib/styles'
import Sheet from './Sheet'
import { Button, Notice, Spinner } from './ui'

const FORMATS = [
  { key: 'pdf', label: 'PDF', icon: FileDown },
  { key: 'docx', label: 'Word (.docx)', icon: FileText },
  { key: 'txt', label: 'TXT', icon: FileType },
  { key: 'md', label: 'Markdown', icon: Hash },
]
const titleOf = (c) => c.titleTh ?? c.title
const SHOWN = 5

function NameList({ chapters, label = titleOf, note }) {
  return (
    <ul className="mt-1 list-disc pl-5">
      {chapters.slice(0, SHOWN).map((c) => (
        <li key={c.id}>
          {label(c)}
          {note && ` · ${note(c)}`}
        </li>
      ))}
      {chapters.length > SHOWN && <li>และอีก {chapters.length - SHOWN} ตอน</li>}
    </ul>
  )
}

function DownloadSheet({ seriesId, chapterId = null, onClose }) {
  const [data, setData] = useState(null) // { series, chapters }
  const [scope, setScope] = useState(chapterId ? 'one' : 'all')
  const [range, setRange] = useState(null) // { from, to } (id)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const alive = useRef(true)
  const controller = useRef(null) // ปิดแผ่น = หยุดทำไฟล์

  useEffect(() => {
    alive.current = true
    Promise.all([apiRequest(`/series/${seriesId}`), apiRequest(`/series/${seriesId}/chapters`)]).then(
      ([series, chapters]) => alive.current && setData({ series, chapters }),
      (err) => alive.current && setError(err.message)
    )
    return () => {
      alive.current = false
      controller.current?.abort()
    }
  }, [seriesId])

  const ready = data?.chapters.filter((c) => c.hasTranslation) ?? []
  const ends = range ?? { from: ready[0]?.id, to: ready.at(-1)?.id }
  const plan = data && bookPlan(data.chapters, { scope, chapterId, ...ends })

  const download = async (format) => {
    setBusy(format)
    controller.current = new AbortController()
    setError('')
    setMessage('')
    try {
      const query = plan.from ? `?from=${plan.from}&to=${plan.to}` : ''
      const single = scope === 'one'
      if (format === 'pdf') {
        const name = bookFileName({ series: data.series, chapters: plan.included.map((c) => ({ heading: titleOf(c) })) }, single)
        const { blob, headers } = await apiBlob(`/series/${seriesId}/book.pdf${query}${single ? '&single=1' : ''}`, controller.current.signal)
        saveBlob(blob, `${name}.pdf`)
        const unknown = Number(headers.get('X-NMT-Unknown'))
        if (alive.current) setMessage(`ส่งไฟล์ ${name}.pdf ให้เบราว์เซอร์แล้ว${unknown ? ` · มีอักขระ ${unknown} แบบที่ฟอนต์ไม่มี ใน PDF เป็น ?` : ''}`)
        return
      }
      const book = await apiRequest(`/series/${seriesId}/book${query}`)
      if (!alive.current) return
      const name = bookFileName(book, single)
      const blob =
        format === 'docx'
          ? await toDocx(book, single)
          : new Blob([format === 'md' ? toMarkdown(book) : toTxt(book, single)], { type: 'text/plain;charset=utf-8' })
      saveBlob(blob, `${name}.${format}`)
      if (alive.current) setMessage(`ส่งไฟล์ ${name}.${format} ให้เบราว์เซอร์แล้ว`)
    } catch (err) {
      if (alive.current) setError(err.message)
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  const scopes = [
    chapterId && ['one', 'ตอนนี้'],
    ['all', 'ทั้งเรื่องที่แปลแล้ว'],
    ready.length > 1 && ['range', 'เลือกช่วงบท'],
  ].filter(Boolean)

  return (
    <Sheet title="ดาวน์โหลดงานแปล" onClose={onClose}>
      {error && (
        <div className="mb-4">
          <Notice type="error">{error}</Notice>
        </div>
      )}
      {!data && !error && <Spinner />}
      {data && !ready.length && <p className="text-text-muted">เรื่องนี้ยังไม่มีตอนที่แปลแล้ว</p>}
      {data && ready.length > 0 && (
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-1 font-semibold">เอาตอนไหน</legend>
            {scopes.map(([key, label]) => (
              <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name="scope" className="size-5 accent-[var(--color-brand)]" checked={scope === key} onChange={() => setScope(key)} />
                {label}
                {key === 'all' && <span className="text-sm text-text-muted">แปลแล้ว {ready.length} จาก {data.chapters.length} ตอน</span>}
              </label>
            ))}
            {scope === 'range' && (
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {[
                  ['from', 'ตั้งแต่'],
                  ['to', 'ถึง'],
                ].map(([key, label]) => (
                  <label key={key} className="min-w-0 text-sm">
                    {label}
                    <select className={inputClass} value={ends[key]} onChange={(e) => setRange({ ...ends, [key]: Number(e.target.value) })}>
                      {ready.map((c) => (
                        <option key={c.id} value={c.id}>
                          {shortLabel(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <p className="text-sm" role="status">
            ได้ {plan.included.length} ตอน
          </p>
          {plan.included.length === 0 && <Notice type="warn">ไม่มีตอนที่แปลแล้วในส่วนที่เลือก</Notice>}
          {plan.incomplete.length > 0 && (
            <Notice type="warn">
              ตอนที่ยังไม่สมบูรณ์ {plan.incomplete.length} ตอน โหลดได้ แต่เนื้อหาอาจขาดหรือมีภาษาอังกฤษ
              <NameList chapters={plan.incomplete.map((x) => x.chapter)} note={(c) => plan.incomplete.find((x) => x.chapter === c).reason} />
            </Notice>
          )}
          {plan.skipped.length > 0 && (
            <Notice type="info">
              ข้าม {plan.skipped.length} ตอนที่ยังไม่แปล
              <NameList chapters={plan.skipped} label={shortLabel} />
            </Notice>
          )}
          {data.series.rights === 'private' && <p className="text-sm text-text-muted">เรื่องนี้ตั้งเป็น “ส่วนตัว” โหลดไว้อ่านเองเท่านั้น อย่าเผยแพร่ต่อ</p>}

          <div className="grid gap-2 sm:grid-cols-2">
            {FORMATS.map((f) => (
              <Button key={f.key} icon={f.icon} disabled={Boolean(busy) || !plan.included.length} aria-busy={busy === f.key} onClick={() => download(f.key)}>
                {busy === f.key ? 'กำลังเตรียม…' : f.label}
              </Button>
            ))}
          </div>
          {message && <Notice type="ok">{message}</Notice>}
        </div>
      )}
    </Sheet>
  )
}

export default DownloadSheet
