// ลากเลือกคำในบท → ปุ่ม "เพิ่มเป็นศัพท์" → แผ่นเพิ่ม/แก้ศัพท์ โดยไม่ออกจากบท (โต๊ะนักแปล + ห้องอ่านโหมดนักแปล)
// ข้อความที่เลือกได้ต้องอยู่ในกล่อง data-pick="source|target" data-para="เลขย่อหน้า"
import { useEffect, useRef, useState } from 'react'
import { BookPlus } from 'lucide-react'
import { pickedText } from '../lib/pickText'
import QuickTerm from './QuickTerm'

const boxOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('[data-pick]') ?? null

function readSelection() {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  const box = boxOf(range.startContainer)
  if (!box) return null
  // ลากเลยออกนอกย่อหน้านิดหน่อย (ทริปเปิลคลิก/มือถือ) → นับเฉพาะในย่อหน้าแรก
  const inBox = document.createRange()
  inBox.selectNodeContents(box)
  const before = document.createRange()
  before.selectNodeContents(box)
  before.setEnd(range.startContainer, range.startOffset)
  const start = before.toString().length
  const full = inBox.toString()
  let end = full.length
  if (box.contains(range.endContainer)) {
    const until = document.createRange()
    until.selectNodeContents(box)
    until.setEnd(range.endContainer, range.endOffset)
    end = until.toString().length
  } else if (!/^\s*$/.test(range.toString().slice(full.length - start))) return null // เลือกหลายย่อหน้า
  const text = pickedText(full, start, end, box.dataset.pick)
  if (!text) return null
  const rect = range.getBoundingClientRect()
  return { text, side: box.dataset.pick, index: Number(box.dataset.para), top: rect.top, bottom: rect.bottom, left: rect.left + rect.width / 2 }
}

// pairs = [{ source, translation }] ของบทที่เปิดอยู่ · onSaved = บันทึกศัพท์แล้ว · onReplaced = แทนที่ในตอนแล้ว
function TermPicker({ seriesId, pairs, showToast, onSaved, onReplaced }) {
  const [pick, setPick] = useState(null)
  const [opened, setOpened] = useState(null)
  const open = useRef(false)
  useEffect(() => {
    open.current = Boolean(opened)
  }, [opened])

  useEffect(() => {
    let timer = null
    const update = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!open.current) setPick(readSelection())
      }, 150)
    }
    document.addEventListener('selectionchange', update)
    window.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
    }
  }, [])

  const coarse = window.matchMedia('(pointer: coarse)').matches
  // จอสัมผัส: ปุ่มอยู่ล่างจอ (เมนูคัดลอกของระบบลอยอยู่ข้างคำที่เลือก) · เมาส์: ปุ่มอยู่ใต้คำ ถ้าล่างสุดจอก็ขึ้นไปอยู่เหนือคำ
  const below = pick && pick.bottom + 56 < window.innerHeight
  const place = coarse
    ? { left: '50%', bottom: 'max(1.25rem, env(safe-area-inset-bottom))', transform: 'translateX(-50%)' }
    : pick && {
        left: Math.min(Math.max(pick.left, 100), window.innerWidth - 100),
        top: Math.max(8, below ? pick.bottom + 8 : pick.top - 52),
        transform: 'translateX(-50%)',
      }

  return (
    <>
      {pick && !opened && (
        <button
          type="button"
          // กดแล้วข้อความที่เลือกไว้ต้องไม่หายก่อน
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setOpened(pick)
            setPick(null)
            window.getSelection()?.removeAllRanges()
          }}
          className="fixed z-40 inline-flex min-h-11 max-w-[calc(100vw-2rem)] cursor-pointer items-center gap-2 rounded-full bg-text px-4 font-ui text-sm font-medium text-bg shadow-lg"
          style={place}
        >
          <BookPlus size={17} className="shrink-0" aria-hidden="true" />
          <span className="truncate">
            เพิ่มเป็นศัพท์ <span className="opacity-80">“{pick.text}”</span>
          </span>
        </button>
      )}
      {opened && (
        <QuickTerm
          key={`${opened.side}:${opened.index}:${opened.text}`}
          seriesId={seriesId}
          pick={opened}
          sentence={pairs?.[opened.index]?.source ?? ''}
          showToast={showToast}
          onClose={() => setOpened(null)}
          onSaved={onSaved}
          onReplaced={onReplaced}
        />
      )}
    </>
  )
}

export default TermPicker
