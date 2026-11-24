// รายการตอนในห้องอ่าน (เฟส 3.9 C): มือถือ = แผ่นจากขอบล่าง · คอม = แผงด้านขวา · ใช้ <dialog> (Esc ปิด, โฟกัสอยู่ในแผ่น, ปิดแล้วกลับปุ่มเดิม)
import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, CheckCircle2, ChevronDown, ChevronRight, Circle, Search, X } from 'lucide-react'
import { readPath } from '../lib/router'
import { hasNumber } from '../lib/chapters'
import { filterChapters, groupChapters, groupKeys } from '../lib/chapterList'
import { inputClass } from '../lib/styles'
import { IconButton } from './ui'

function ReaderChapters({ chapters, currentId, onClose }) {
  const ref = useRef(null)
  const closeRef = useRef(null)
  const listRef = useRef(null)
  const [query, setQuery] = useState('')
  const [toggled, setToggled] = useState({})

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog.open) dialog.showModal()
    closeRef.current?.querySelector('button')?.focus()
    // เลื่อนเฉพาะรายการ (scrollIntoView จะดันหัวแผ่นหายไปด้วย)
    const list = listRef.current
    const here = list.querySelector('[aria-current]')
    if (here) list.scrollTop += here.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 2
    return () => {
      dialog.close()
      opener?.focus?.({ preventScroll: true })
    }
  }, [])

  const visible = useMemo(() => filterChapters(chapters, { query }), [chapters, query])
  const groups = useMemo(() => groupChapters(chapters, visible), [chapters, visible])
  const currentKey = useMemo(() => groupKeys(chapters).get(currentId), [chapters, currentId])
  const searching = query.trim() !== ''
  const isOpen = (g) => toggled[g.key] ?? (groups.length === 1 || (searching ? visible.length <= 100 || g === groups[0] : g.key === currentKey))

  return (
    <dialog
      ref={ref}
      aria-label="รายการตอน"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 mt-auto h-[80dvh] max-h-none w-full max-w-none overflow-hidden rounded-t-xl border border-control bg-surface p-0 font-ui text-text backdrop:bg-black/40 md:mt-0 md:ml-auto md:h-dvh md:w-96 md:rounded-none md:border-y-0 md:border-r-0"
    >
      <div className="flex h-full flex-col">
        <div ref={closeRef} className="flex items-center gap-2 border-b border-border py-1 pr-1 pl-4">
          <p className="min-w-0 flex-1 font-semibold">รายการตอน</p>
          <IconButton label="ปิดรายการตอน" icon={X} onClick={onClose} />
        </div>
        <label className="relative m-3 block">
          <span className="sr-only">ค้นหาหรือไปบทที่</span>
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setToggled({})
            }}
            placeholder="ค้นหาตอน"
            className={`${inputClass} min-h-11 pl-9`}
          />
        </label>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {visible.length === 0 && <p className="p-6 text-center text-text-muted">ไม่พบตอนที่แปลแล้วตรงกับที่ค้นหา</p>}
          {groups.map((g) => {
            const open = isOpen(g)
            return (
              <div key={g.key}>
                {groups.length > 1 && (
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setToggled((t) => ({ ...t, [g.key]: !open }))}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm font-medium text-text-muted hover:bg-surface-2"
                  >
                    {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                    <span className="flex-1">{g.label}</span>
                    {g.chapters.length}
                  </button>
                )}
                {open && (
                  <ul>
                    {g.chapters.map((c) => {
                      const here = c.id === currentId
                      const Icon = here ? BookOpen : c.readAt ? CheckCircle2 : Circle
                      return (
                        <li key={c.id}>
                          <a
                            href={`#${readPath(c)}`}
                            aria-current={here ? 'page' : undefined}
                            onClick={here ? (e) => (e.preventDefault(), onClose()) : undefined}
                            className={`flex min-h-11 items-center gap-2 rounded-md px-2 py-1 -outline-offset-2 ${here ? 'bg-brand-soft font-medium text-brand' : 'hover:bg-surface-2'}`}
                          >
                            <Icon size={15} className={here ? '' : 'text-text-muted'} aria-hidden="true" />
                            <span className="sr-only">{here ? 'กำลังอ่าน' : c.readAt ? 'อ่านแล้ว' : 'ยังไม่อ่าน'}</span>
                            <span className="min-w-0 flex-1">{c.titleTh ?? c.title}</span>
                            {here && <span className="shrink-0 text-xs">อยู่ตรงนี้</span>}
                            {!hasNumber(c) && <span className="shrink-0 text-xs text-text-muted">ตอนนำ</span>}
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </dialog>
  )
}

export default ReaderChapters
