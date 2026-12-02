// เมนู ⋮ (เฟส 3.9) · items = [{ label, icon, onSelect, disabled, danger }] · ค่า false/null ถูกข้าม · 'line' = เส้นคั่น
// แป้น: ↑ ↓ Home End เลื่อน · Esc ปิดแล้วกลับไปที่ปุ่ม · Tab ปิด
import { useEffect, useRef, useState } from 'react'
import { MoreVertical } from 'lucide-react'
import { IconButton } from './ui'

function Menu({ label, items, disabled, icon = MoreVertical }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const list = useRef(null)
  const close = (refocus) => {
    setOpen(false)
    if (refocus) box.current?.querySelector('button')?.focus()
  }

  useEffect(() => {
    if (!open) return
    list.current?.scrollIntoView({ block: 'nearest' })
    list.current?.querySelector('[role=menuitem]:not(:disabled)')?.focus({ preventScroll: true })
    const onDown = (e) => !box.current?.contains(e.target) && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      return close(true)
    }
    if (e.key === 'Tab') return close(false)
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const all = [...list.current.querySelectorAll('[role=menuitem]:not(:disabled)')]
    const at = all.indexOf(document.activeElement)
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key]
    all[next]?.focus()
  }

  return (
    <div ref={box} className="relative shrink-0">
      <IconButton label={label} icon={icon} disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <div
          ref={list}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className="absolute top-full right-0 z-30 w-60 scroll-mb-20 rounded-md border border-control bg-surface p-1 font-ui shadow-lg"
        >
          {items.filter(Boolean).map((item, i) =>
            item === 'line' ? (
              <div key={i} role="separator" className="my-1 border-t border-border" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  close(true) // กลับไปที่ปุ่ม ⋮ ก่อน (กล่องยืนยันปิดแล้วโฟกัสกลับมาที่นี่)
                  item.onSelect()
                }}
                className={`flex min-h-11 w-full cursor-pointer items-center gap-2 rounded px-3 text-left text-sm hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40 ${item.danger ? 'text-danger' : 'text-text'}`}
              >
                {item.icon && <item.icon size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
                {item.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}

export default Menu
