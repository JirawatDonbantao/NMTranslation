// รายละเอียดศัพท์หนึ่งคำ: คำแปล โน้ต เจอที่ไหน + ตรวจ/แก้/ลบ · แก้ค้างไว้แล้วไปคำอื่นได้ (draft)
import { useEffect, useState } from 'react'
import { BookOpen, Check, ChevronRight, Pencil, Trash2, UserRound } from 'lucide-react'
import { apiRequest } from '../api'
import { KIND_LABEL, glossaryStatus } from '../glossaryKinds'
import { FORM_LABEL, profileAt, profileSummary } from '../lib/characterProfile'
import { termFormOf } from '../lib/glossaryList'
import { readPath } from '../lib/router'
import TermFields from './TermFields'
import { Button, Notice } from './ui'

function TermDetail({ entry, entries, latest, duplicates = [], draft, onDraft, onSave, onConfirm, onDelete, onSelect, busy, error, onCloseError }) {
  const status = glossaryStatus(entry)
  const startEdit = () => onDraft({ form: termFormOf(entry), dirty: false })
  const errorBox = error && (
    <Notice type="error" onClose={onCloseError}>
      {error}
    </Notice>
  )
  if (draft) {
    const { form } = draft
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (form.target.trim()) onSave(entry, form)
        }}
      >
        <p lang="en" className="text-lg font-medium break-words">
          {entry.source}
        </p>
        <TermFields form={form} focus="target" onChange={(next) => onDraft({ form: next, dirty: JSON.stringify(next) !== JSON.stringify(termFormOf(entry)) })} />
        {errorBox}
        <div className="flex gap-2">
          <Button type="submit" variant="translator" className="flex-1" disabled={busy || !form.target.trim()}>
            {busy ? 'กำลังบันทึก…' : status.key === 'trial' ? 'บันทึกและใช้คำนี้' : 'บันทึก'}
          </Button>
          <Button disabled={busy} onClick={() => onDraft(null)}>
            ยกเลิก
          </Button>
        </div>
      </form>
    )
  }

  // ชื่อเรียกอื่นของตัวละครที่สะกดเหมือนคำนี้แต่ใช้คำไทยอื่น (Saint = นักบุญ / เซนต์ของนักบุญหิน)
  const otherSenses = entries.flatMap((e) =>
    e.id === entry.id ? [] : (e.profile?.aliases ?? []).filter((a) => a.target && a.target !== entry.target && a.name.toLowerCase() === entry.source.toLowerCase()).map((a) => ({ owner: e.target, target: a.target }))
  )
  const members = entry.kind === 'group' ? entries.filter((e) => profileAt(e, latest).profile?.groups?.some((g) => g.toLowerCase() === entry.source.toLowerCase())) : []
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-text-muted">{KIND_LABEL[entry.kind] ?? entry.kind}</p>
        <p className="font-reading text-2xl leading-snug font-semibold break-words">{entry.target}</p>
        <p lang="en" className="break-words text-text-muted">
          {entry.source}
        </p>
        {(entry.profile?.form || entry.profile?.alt) && (
          <p className="text-sm text-text-muted">
            {[FORM_LABEL[entry.profile.form], entry.profile.alt && `อีกแบบ: ${entry.profile.alt}`].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      {otherSenses.length > 0 && (
        <p className="rounded-lg bg-info-soft p-3 text-sm">
          คำ <span lang="en">{entry.source}</span> ยังเป็นชื่อของ {otherSenses.map((o) => `${o.owner} = ${o.target}`).join(', ')} · AI ดูบริบทเลือกคำไทยให้ และโต๊ะนักแปลจะบอกบทที่มีทั้งสองแบบ
        </p>
      )}
      {errorBox}
      {status.key === 'trial' && (
        <div className="rounded-lg border border-accent/60 bg-accent-soft p-3">
          <p className="mb-2 text-sm">AI จดคำนี้ไว้ ใช้คำแปลนี้ไหม</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="translator" icon={Check} disabled={busy} onClick={() => onConfirm(entry)}>
              ใช้คำนี้
            </Button>
            <Button icon={Pencil} disabled={busy} onClick={startEdit}>
              แก้ก่อน
            </Button>
          </div>
        </div>
      )}
      {entry.note ? <p className="leading-relaxed whitespace-pre-line break-words">{entry.note}</p> : <p className="text-text-muted">ยังไม่มีโน้ต</p>}
      {entry.avoid && (
        <p className="text-sm break-words">
          <span className="text-text-muted">ห้ามใช้ </span>
          <span className="text-danger">{entry.avoid}</span>
        </p>
      )}
      {duplicates.length > 0 && (
        <div className="rounded-lg bg-surface-2 p-3 text-sm">
          <p>คำอื่นที่แปลว่า “{entry.target}” เหมือนกัน (ตั้งใจให้ซ้ำก็ปล่อยไว้ได้)</p>
          <div className="flex flex-wrap gap-x-4">
            {duplicates.map((d) => (
              <button key={d.id} type="button" lang="en" className="min-h-11 cursor-pointer text-translator underline" onClick={() => onSelect(d.id)}>
                {d.source}
              </button>
            ))}
          </div>
        </div>
      )}
      {entry.kind === 'character' && (
        <a
          href={`#/s/${entry.seriesId}/characters?q=${encodeURIComponent(entry.source)}`}
          className="flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 py-2 hover:bg-surface-2"
        >
          <UserRound size={18} className="shrink-0 text-translator" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block">ดูการ์ดตัวละคร</span>
            {profileSummary(entry.profile) && <span className="block text-sm text-text-muted">{profileSummary(entry.profile)}</span>}
          </span>
          <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
        </a>
      )}
      {members.length > 0 && (
        <p className="text-sm">
          <span className="text-text-muted">คนในสังกัดนี้ </span>
          {members.map((m) => m.target).join(', ')}{' '}
          <a className="inline-flex min-h-11 items-center text-translator underline" href={`#/s/${entry.seriesId}/characters?view=groups&focus=${encodeURIComponent(entry.source)}`}>
            ดูหน้าตระกูล
          </a>
        </p>
      )}
      <Usage key={entry.id} entry={entry} />
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {status.key === 'confirmed' && (
          <Button icon={Check} disabled={busy} onClick={() => onConfirm(entry)}>
            คำนี้ถูกแล้ว
          </Button>
        )}
        {status.key !== 'trial' && (
          <Button icon={Pencil} className="flex-1" disabled={busy} onClick={startEdit}>
            แก้
          </Button>
        )}
        <Button variant="ghostDanger" icon={Trash2} disabled={busy} onClick={() => onDelete(entry)}>
          ลบ
        </Button>
      </div>
    </div>
  )
}

// เจอในบทที่แปลแล้วกี่บท + ประโยคตัวอย่าง (โหลดเมื่อเปิดดู · โหลดไม่ได้ก็ไม่กวน)
function Usage({ entry }) {
  const [usage, setUsage] = useState(null)
  useEffect(() => {
    let cancelled = false
    apiRequest(`/glossary/${entry.id}/usage`).then(
      (data) => !cancelled && setUsage(data),
      () => !cancelled && setUsage('error')
    )
    return () => {
      cancelled = true
    }
  }, [entry.id])

  if (usage === 'error') return null
  if (!usage) return <div className="h-24 rounded-md bg-surface-2" aria-hidden="true" />
  if (!usage.count) return <p className="text-sm text-text-muted">ยังไม่เจอใน {usage.translated} บทที่แปลแล้ว</p>
  const { first } = usage
  return (
    <div className="space-y-1 text-sm">
      <p className="text-text-muted">
        เจอ {usage.count} จาก {usage.translated} บทที่แปลแล้ว
      </p>
      {first.excerpt && (
        <p lang="en" className="border-l-2 border-translator pl-3 leading-relaxed break-words">
          {first.excerpt}
        </p>
      )}
      <a href={`#${readPath({ seriesId: entry.seriesId, number: first.number, id: first.chapterId })}`} className="inline-flex min-h-11 items-center gap-1.5 text-translator underline">
        <BookOpen size={15} aria-hidden="true" /> เจอครั้งแรก{first.number > 0 ? `บทที่ ${first.number}` : 'ตอนนำ'}
      </a>
    </div>
  )
}

export default TermDetail
