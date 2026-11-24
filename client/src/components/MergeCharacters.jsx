// เฟส 3.10: รวมชื่อของคนเดียวกันไว้การ์ดเดียว — กล่องถามทีละคู่ (ระบบหาให้ 0 คำขอ) + กล่อง "รวมกับ…" เลือกเอง
import { useEffect, useId, useRef, useState } from 'react'
import { Check, Link2, X } from 'lucide-react'
import { NAME_TYPES, guessType } from '../lib/characterProfile'
import { inputClass } from '../lib/styles'
import { Button } from './ui'

export function NameTypeSelect({ label, value, onChange, className = '' }) {
  return (
    <select aria-label={label} className={`${inputClass} ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">ไม่ระบุชนิด</option>
      {NAME_TYPES.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  )
}

// รายการคู่ที่น่าจะเป็นคนเดียวกัน · onMerge(main, alias, type) / onRefuse(main, alias)
export function MergeSuggestions({ pairs, characters, onMerge, onRefuse }) {
  const [open, setOpen] = useState(false)
  if (!pairs.length) return null
  const byId = new Map(characters.map((c) => [c.id, c]))
  return (
    <section aria-label="ชื่อที่น่าจะเป็นคนเดียวกัน" className="rounded-lg border border-info bg-info-soft p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">น่าจะเป็นคนเดียวกัน {pairs.length} คู่</span>
          <span className="block text-sm">รวมแล้วอยู่การ์ดเดียว คำแปลของแต่ละชื่อไม่เปลี่ยน แยกกลับได้</span>
        </p>
        <Button icon={Link2} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'ซ่อน' : 'ดูและรวมชื่อ'}
        </Button>
      </div>
      {open && (
        <ul className="mt-3 space-y-2">
          {pairs.map((p) => {
            const main = byId.get(p.mainId)
            const alias = byId.get(p.aliasId)
            return main && alias ? <Pair key={`${p.mainId}:${p.aliasId}`} pair={p} main={main} alias={alias} onMerge={onMerge} onRefuse={onRefuse} /> : null
          })}
        </ul>
      )}
    </section>
  )
}

function Pair({ pair, main, alias, onMerge, onRefuse }) {
  const [type, setType] = useState(pair.type)
  const [busy, setBusy] = useState(false)
  const run = async (task) => {
    setBusy(true)
    await task()
    setBusy(false)
  }
  return (
    <li className="rounded-md border border-border bg-surface p-3 text-sm">
      <p className="text-base font-medium">
        {alias.target} <span className="font-normal text-text-muted">{alias.source}</span> คือ {main.target} <span className="font-normal text-text-muted">{main.source}</span> ใช่ไหม?
      </p>
      <ul className="mt-1 space-y-1 text-text-muted">
        {pair.reasons.map((r) => (
          <li key={r.kind} className="break-words">
            {r.number != null && `บทที่ ${r.number}: `}
            {r.text}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <NameTypeSelect label={`ชนิดของ ${alias.source}`} value={type} onChange={setType} className="max-w-44" />
        <Button variant="translator" icon={Check} disabled={busy} onClick={() => run(() => onMerge(main, alias, type))}>
          ใช่ รวมเลย
        </Button>
        <Button icon={X} disabled={busy} onClick={() => run(() => onRefuse(main, alias))}>
          ไม่ใช่
        </Button>
      </div>
    </li>
  )
}

// รวมเอง: เลือกว่าชื่อนี้ (entry) เป็นชื่อหนึ่งของใคร · mains = การ์ดอื่นทั้งหมด
export function MergeDialog({ entry, mains, onMerge, onClose }) {
  const ref = useRef(null)
  const titleId = useId()
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState(null)
  const [type, setType] = useState(entry.profile?.nameType ?? '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog.open) dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus?.({ preventScroll: true })
    }
  }, [])

  const q = query.trim().toLowerCase()
  const found = mains.filter((c) => c.id !== entry.id && (!q || [c.source, c.target].some((t) => t.toLowerCase().includes(q))))
  const extra = entry.profile?.aliases?.length ?? 0

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-lg border border-control bg-surface p-0 font-ui text-text shadow-lg backdrop:bg-black/50"
    >
      <div className="space-y-3 p-5">
        <h2 id={titleId} className="text-lg font-semibold break-words">
          {entry.target} ({entry.source}) เป็นชื่อหนึ่งของใคร?
        </h2>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาตัวละคร" aria-label="ค้นหาตัวละคร" className={inputClass} />
        <ul className="max-h-56 overflow-y-auto rounded-md border border-border">
          {found.length === 0 && <li className="p-3 text-sm text-text-muted">ไม่พบตัวละครอื่น</li>}
          {found.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={target?.id === c.id}
                onClick={() => {
                  setTarget(c)
                  if (!type) setType(guessType(c, entry.source))
                }}
                className={`flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 py-1 text-left -outline-offset-2 ${target?.id === c.id ? 'bg-translator-soft font-medium' : 'hover:bg-surface-2'}`}
              >
                {target?.id === c.id && <Check size={16} className="shrink-0 text-translator" aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                  {c.target} <span className="text-text-muted">{c.source}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <label className="block text-sm">
          <span className="mb-1 block text-text-muted">{entry.source} เป็นชื่อชนิดไหน</span>
          <NameTypeSelect label="ชนิดชื่อ" value={type} onChange={setType} />
        </label>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{target ? `การ์ดนี้ย้ายไปอยู่ในการ์ดของ ${target.target}` : 'เลือกตัวละครก่อน'} ใช้สรรพนามของการ์ดหลัก</li>
          {extra > 0 && <li>ชื่อที่ผูกไว้ {extra} ชื่อย้ายตามไปด้วย</li>}
          <li>คำแปลไม่เปลี่ยน แยกกลับได้ · ไม่ใช้คำขอ</li>
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>ยกเลิก</Button>
          <Button
            variant="translator"
            disabled={!target || busy}
            onClick={async () => {
              setBusy(true)
              if (await onMerge(target, entry, type)) onClose()
              else setBusy(false)
            }}
          >
            รวม
          </Button>
        </div>
      </div>
    </dialog>
  )
}
