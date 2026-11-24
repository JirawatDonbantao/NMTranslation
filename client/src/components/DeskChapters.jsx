// รายการตอนด้านซ้ายของโต๊ะนักแปล (เฟส 3.9 C): ค้นหา · กรอง · แบ่งช่วงพับได้ · เลื่อนไปบทที่เปิดอยู่ให้เอง
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Circle, Flag, Search } from 'lucide-react'
import { CHAPTER_FILTERS, countFilters, filterChapters, groupChapters, groupKeys } from '../lib/chapterList'
import { inputClass } from '../lib/styles'

function ChapterItem({ chapter, active }) {
  const icon = chapter.flagCount ? (
    <Flag size={14} className="text-text" aria-hidden="true" />
  ) : chapter.status === 'failed' || chapter.error ? (
    <AlertTriangle size={14} className="text-danger" aria-hidden="true" />
  ) : chapter.hasTranslation ? (
    <CheckCircle2 size={14} className="text-success" aria-hidden="true" />
  ) : (
    <Circle size={14} className="text-text-muted" aria-hidden="true" />
  )
  const manual = chapter.manualCounts
  const note = [
    !chapter.hasTranslation && 'ยังไม่แปล',
    manual && manual.done < manual.total && `แปลเองยังไม่ครบ ${manual.done}/${manual.total}`,
    chapter.hasEdit && (chapter.manual ? 'แปลเอง' : chapter.merged ? 'รวมกับ AI' : 'แก้แล้ว'),
    chapter.flagCount > 0 && `แจ้ง ${chapter.flagCount}`,
    chapter.error && (chapter.status === 'failed' ? 'แปลไม่สำเร็จ' : 'ต้องตรวจย่อหน้า'),
  ].filter(Boolean)
  return (
    <a
      href={`#/s/${chapter.seriesId}/desk?ch=${chapter.id}`}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-11 items-start gap-2 rounded-md px-2 py-2 text-sm -outline-offset-2 ${active ? 'bg-translator-soft font-medium' : 'hover:bg-surface-2'}`}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate">{chapter.titleTh ?? chapter.title}</span>
        {note.length > 0 && <span className="block text-xs text-text-muted">{note.join(' · ')}</span>}
      </span>
    </a>
  )
}

function DeskChapters({ chapters, activeId }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [toggled, setToggled] = useState({})
  const list = useRef(null)
  const counts = useMemo(() => countFilters(chapters), [chapters])
  const visible = useMemo(() => filterChapters(chapters, { filter, query }), [chapters, filter, query])
  const groups = useMemo(() => groupChapters(chapters, visible), [chapters, visible])
  const activeKey = useMemo(() => groupKeys(chapters).get(activeId), [chapters, activeId])
  const narrowed = filter !== 'all' || query.trim() !== ''
  const isOpen = (g) => toggled[g.key] ?? (groups.length === 1 || (narrowed && visible.length <= 100) || g.key === (query.trim() ? groups[0].key : activeKey))

  // เปลี่ยนตอน → เลื่อนรายการให้เห็นตอนที่เปิดอยู่ (เลื่อนเฉพาะรายการนี้)
  useEffect(() => {
    const box = list.current
    const here = box?.querySelector('[aria-current]')
    if (!here) return
    const a = here.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - box.clientHeight / 2
  }, [activeId])

  const change = (fn) => {
    setToggled({})
    fn()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 pb-2">
        <label className="relative block">
          <span className="sr-only">ค้นหาตอน</span>
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => change(() => setQuery(e.target.value))} placeholder="ค้นหาตอน" className={`${inputClass} min-h-11 pl-9 text-sm`} />
        </label>
        <select aria-label="กรองตอน" value={filter} onChange={(e) => change(() => setFilter(e.target.value))} className={`${inputClass} min-h-11 text-sm`}>
          {CHAPTER_FILTERS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label} ({counts[f.key]})
            </option>
          ))}
        </select>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 && <p className="p-3 text-sm text-text-muted">ไม่พบตอนที่ตรงเงื่อนไข</p>}
        {groups.map((g) => {
          const open = isOpen(g)
          return (
            <div key={g.key}>
              {groups.length > 1 && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setToggled((t) => ({ ...t, [g.key]: !open }))}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-1 rounded-md px-1 text-left text-xs font-medium text-text-muted -outline-offset-2 hover:bg-surface-2"
                >
                  {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                  <span className="flex-1">{g.label}</span>
                  {g.chapters.length}
                </button>
              )}
              {open && g.chapters.map((c) => <ChapterItem key={c.id} chapter={c} active={c.id === activeId} />)}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default DeskChapters
