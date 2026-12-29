// รายการตอนของหน้าเรื่อง (เฟส 3.9 C): ค้นหาแล้วขึ้นทันที · กรอง · แบ่งช่วง 50 พับได้ · เลือกหลายตอนเข้าคิว
import { useMemo, useState } from 'react'
import { ArrowUp, BookOpen, ChevronDown, ChevronRight, Flag, ListChecks, PanelsTopLeft, Keyboard, Pencil, Play, RotateCcw, Search, Sparkles, Trash2, X } from 'lucide-react'
import { navigate, readPath } from '../lib/router'
import { hasNumber } from '../lib/chapters'
import { CHAPTER_FILTERS, canQueue, countFilters, filterChapters, groupChapters, groupKeys } from '../lib/chapterList'
import { inputClass, requestsFor } from '../lib/styles'
import ChapterTitleEditor from './ChapterTitleEditor'
import Menu from './Menu'
import { Button, ChapterStatus, Chip, EmptyState } from './ui'

const MANY = 100 // เกินนี้ไม่กางทุกช่วงให้เอง (หน้าจะยาวและช้า)
const titleOf = (c) => c.titleTh ?? c.title

function ChapterList({ initialFilter = 'all', chapters, mode, currentId, runningId, busy, actions, onRenamed, onQueue, queueBusy, pending }) {
  const translator = mode === 'translator'
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(CHAPTER_FILTERS.some((f) => f.key === initialFilter) ? initialFilter : 'all')
  const [toggled, setToggled] = useState({}) // ช่วงที่ผู้ใช้พับ/กางเอง { key: เปิดไหม }
  const [editingId, setEditingId] = useState(null)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState(new Set())

  const counts = useMemo(() => countFilters(chapters), [chapters])
  const visible = useMemo(() => filterChapters(chapters, { filter, query }), [chapters, filter, query])
  const groups = useMemo(() => groupChapters(chapters, visible), [chapters, visible])
  const keys = useMemo(() => groupKeys(chapters), [chapters])
  const searching = query.trim() !== ''
  const narrowed = filter !== 'all' || searching
  const currentKey = keys.get(currentId) ?? null
  // กำลังค้นแล้วเจอเยอะ → กางช่วงแรก (เลขที่พิมพ์ตรงตัวอยู่ช่วงนี้) · ไม่ได้ค้น → ช่วงที่อ่านค้าง
  const homeKey = !searching && groups.some((g) => g.key === currentKey) ? currentKey : groups[0]?.key
  const isOpen = (g) => toggled[g.key] ?? ((narrowed && visible.length <= MANY) || groups.length === 1 || g.key === homeKey)

  const change = (fn) => {
    setToggled({})
    fn()
  }
  const clear = () =>
    change(() => {
      setFilter('all')
      setQuery('')
    })

  // ตอนที่เข้าคิว/แปลไปแล้วระหว่างเลือก ไม่นับ
  const selectable = chapters.filter(canQueue)
  const chosen = selectable.filter((c) => picked.has(c.id)).map((c) => c.id)
  const pick = (ids, on) =>
    setPicked((set) => {
      const next = new Set(set)
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
      return next
    })
  const setSelectMode = (on) => {
    setSelecting(on)
    setPicked(new Set())
    change(() => {
      setFilter(on ? 'todo' : 'all')
      setQuery('')
    })
  }

  if (!chapters.length) {
    return (
      <EmptyState icon={BookOpen} title={translator ? 'ยังไม่มีตอน' : 'ยังไม่มีตอนที่พร้อมอ่าน'}>
        {translator ? 'กด “เพิ่มตอน” ด้านบน ใส่ไฟล์ (Word, PDF, EPUB, ZIP, .txt) หรือวางข้อความจากเว็บได้' : 'ตอนที่แปลแล้วจะขึ้นที่นี่'}
      </EmptyState>
    )
  }

  return (
    <section aria-label="รายการตอน" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-full flex-1 sm:min-w-64">
          <span className="sr-only">ค้นหาตอน</span>
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => change(() => setQuery(e.target.value))} placeholder="ค้นหาตอน" className={`${inputClass} pl-9`} />
        </label>
        {translator && (selectable.length > 0 || selecting) && (
          <Button className="whitespace-nowrap max-sm:flex-auto max-sm:px-2" icon={selecting ? X : ListChecks} aria-pressed={selecting} onClick={() => setSelectMode(!selecting)}>
            {selecting ? 'เลิกเลือก' : 'เลือกหลายตอน'}
          </Button>
        )}
        {translator && pending.length > 0 && !selecting && (
          <Button className="whitespace-nowrap max-sm:flex-auto max-sm:px-2" icon={Play} disabled={busy || queueBusy} onClick={() => onQueue(pending.map((c) => c.id))}>
            แปลที่เหลือ {pending.length} ตอน
          </Button>
        )}
      </div>

      {translator && (
        <div role="group" aria-label="กรองตอน" className="-mx-1 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
          {CHAPTER_FILTERS.filter((f) => f.key === 'all' || f.key === filter || counts[f.key] > 0).map((f) => (
            <Chip key={f.key} tone="translator" selected={filter === f.key} onClick={() => change(() => setFilter(f.key))}>
              {f.label} {counts[f.key]}
            </Chip>
          ))}
        </div>
      )}

      {visible.length === 0 && (
        <EmptyState icon={Search} title={searching ? `ไม่พบ “${query.trim()}”` : 'ไม่มีตอนในกลุ่มนี้'} action={<Button onClick={clear}>ดูทุกตอน</Button>} />
      )}

      {groups.map((g) => {
        const open = isOpen(g)
        const groupIds = g.chapters.filter(canQueue).map((c) => c.id)
        const allPicked = groupIds.length > 0 && groupIds.every((id) => picked.has(id))
        return (
          <div key={g.key} className="rounded-lg border border-border bg-surface">
            <div className="flex items-center">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setToggled((t) => ({ ...t, [g.key]: !open }))}
                className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-3 text-left font-medium hover:bg-surface-2"
              >
                {open ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate">
                  {g.label}
                  {g.key === currentKey && <span className="ml-2 text-sm font-normal text-brand">อ่านอยู่ช่วงนี้</span>}
                </span>
                <span className="shrink-0 text-sm font-normal text-text-muted">{g.chapters.length} ตอน</span>
              </button>
              {selecting && groupIds.length > 0 && (
                <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 px-3 text-sm">
                  <input type="checkbox" className="size-5 accent-[var(--color-translator)]" checked={allPicked} onChange={(e) => pick(groupIds, e.target.checked)} />
                  ทั้งช่วง
                </label>
              )}
            </div>
            {open && (
              <ul className="divide-y divide-border border-t border-border">
                {g.chapters.map((c) =>
                  editingId === c.id ? (
                    <li key={c.id} className="p-2">
                      <ChapterTitleEditor
                        chapter={c}
                        onCancel={() => setEditingId(null)}
                        onSaved={(saved) => {
                          onRenamed(saved)
                          setEditingId(null)
                        }}
                      />
                    </li>
                  ) : (
                    <ChapterRow
                      key={c.id}
                      chapter={c}
                      mode={mode}
                      current={c.id === currentId}
                      running={runningId === c.id}
                      busy={busy}
                      actions={actions}
                      onEdit={() => setEditingId(c.id)}
                      selecting={selecting}
                      picked={picked.has(c.id)}
                      onPick={(on) => pick([c.id], on)}
                    />
                  )
                )}
              </ul>
            )}
          </div>
        )
      })}

      {chapters.length > 50 && (
        <Button variant="ghost" icon={ArrowUp} onClick={() => window.scrollTo({ top: 0 })}>
          กลับขึ้นบน
        </Button>
      )}

      {selecting && (
        <div className="sticky bottom-[calc(var(--nmt-nav-h)+0.75rem)] z-20 flex flex-wrap items-center gap-2 rounded-lg border border-control bg-surface p-3 shadow-lg">
          <span className="min-w-0 flex-1 text-sm" aria-live="polite">
            เลือก <strong>{chosen.length}</strong> ตอน
            {chosen.length > 0 && ` · ประมาณ ${requestsFor(chosen.length)} คำขอ`}
          </span>
          <Button
            variant="translator"
            icon={Play}
            disabled={!chosen.length || busy}
            onClick={async () => {
              if (await onQueue(chosen)) setSelectMode(false)
            }}
          >
            เข้าคิวแปล
          </Button>
        </div>
      )}
    </section>
  )
}

function ChapterRow({ chapter, mode, current, running, busy, actions, onEdit, selecting, picked, onPick }) {
  const translator = mode === 'translator'
  const shown = running ? { ...chapter, status: 'translating' } : chapter
  const locked = running || ['queued', 'translating'].includes(chapter.status)
  // ตอนที่แก้แล้วย่อมแปลแล้ว → แสดงป้ายเดียว ไม่ซ้อนกัน
  const editedOnly = translator && chapter.hasEdit && shown.status === 'done' && !chapter.error && !chapter.manual
  const status = editedOnly ? (
    <span className="rounded-full bg-translator-soft px-2 text-xs text-translator">{chapter.merged ? 'รวมกับ AI' : 'แก้แล้ว'}</span>
  ) : (
    <ChapterStatus chapter={shown} mode={mode} />
  )
  const showPartial = translator && !chapter.hasTranslation && chapter.partialCount > 0 && !running

  return (
    <li className={`flex items-center gap-1 pr-1 pl-3 ${current ? 'bg-brand-soft' : ''}`}>
      {selecting &&
        (canQueue(chapter) ? (
          <label className="-ml-2 flex size-11 shrink-0 cursor-pointer items-center justify-center">
            <span className="sr-only">เลือก {titleOf(chapter)}</span>
            <input type="checkbox" className="size-5 accent-[var(--color-translator)]" checked={picked} onChange={(e) => onPick(e.target.checked)} />
          </label>
        ) : (
          <span className="-ml-2 size-11 shrink-0" aria-hidden="true" />
        ))}
      <a
        id={`ch-${chapter.id}`}
        tabIndex={chapter.hasTranslation ? undefined : -1}
        href={chapter.hasTranslation ? `#${readPath(chapter)}` : undefined}
        aria-disabled={!chapter.hasTranslation}
        className={`flex min-h-14 min-w-0 flex-1 scroll-my-20 items-center gap-3 py-1 -outline-offset-2 ${chapter.hasTranslation ? 'hover:text-brand' : 'cursor-default'}`}
      >
        <span className="w-9 shrink-0 text-right font-reading text-text-muted tabular-nums">{hasNumber(chapter) ? chapter.number : ''}</span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 sm:line-clamp-1">{titleOf(chapter)}</span>
          {current && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-brand">
              <BookOpen size={12} aria-hidden="true" /> อ่านค้างตรงนี้
            </span>
          )}
          {translator && chapter.titleTh && <span className="hidden truncate text-xs text-text-muted sm:block">{chapter.title}</span>}
          <span className="block sm:hidden">{status}</span>
          {translator && chapter.error && ['failed', 'done'].includes(chapter.status) && (
            <span className="block text-xs text-danger">{chapter.error}</span>
          )}
          {translator && chapter.flagCount > 0 && (
            <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 text-xs text-text">
              <Flag size={11} aria-hidden="true" /> นักอ่านแจ้ง {chapter.flagCount}
            </span>
          )}
        </span>
        <span className="hidden shrink-0 sm:inline">{status}</span>
      </a>
      {showPartial && (
        <Button size="sm" variant="translator" disabled={busy} onClick={() => actions.resume(chapter)}>
          แปลต่อ
        </Button>
      )}
      {translator && (
        <Menu
          label={`คำสั่งของ ${titleOf(chapter)}`}
          items={[
            { label: 'แก้ชื่อตอน', icon: Pencil, onSelect: onEdit },
            (chapter.hasTranslation || chapter.hasEdit) && {
              label: chapter.manual ? 'แปลเองต่อที่โต๊ะนักแปล' : 'เปิดในโต๊ะนักแปล',
              icon: PanelsTopLeft,
              onSelect: () => navigate(`/s/${chapter.seriesId}/desk?ch=${chapter.id}`),
            },
            !chapter.hasTranslation && !chapter.hasEdit && { label: 'แปลเอง (ไม่ใช้ AI)', icon: Keyboard, disabled: locked, onSelect: () => actions.manual(chapter) },
            'line',
            showPartial && { label: 'ข้ามย่อหน้าที่ติดแล้วแปลต่อ', icon: Play, disabled: busy, onSelect: () => actions.skip(chapter) },
            showPartial && { label: 'เริ่มใหม่ทั้งตอน…', icon: RotateCcw, disabled: busy, onSelect: () => actions.restart(chapter) },
            !showPartial && {
              label: chapter.manual ? 'แปลที่เหลือด้วย AI…' : chapter.hasTranslation ? 'แปลใหม่ด้วย AI…' : 'แปลด้วย AI (~1 คำขอ)',
              icon: chapter.hasTranslation && !chapter.manual ? RotateCcw : Sparkles,
              disabled: busy || locked,
              onSelect: () => actions.translate(chapter),
            },
            'line',
            { label: 'ลบตอน…', icon: Trash2, danger: true, disabled: running || chapter.status === 'translating', onSelect: () => actions.remove(chapter) },
          ]}
        />
      )}
    </li>
  )
}

export default ChapterList
