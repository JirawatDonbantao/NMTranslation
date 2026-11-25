// ลากเลือกคำในบท → ปุ่ม "เพิ่มเป็นศัพท์" / "สำนวน" (เฉพาะคำแปลไทย) → แผ่นเพิ่ม/แก้ โดยไม่ออกจากบท (โต๊ะนักแปล + ห้องอ่านโหมดนักแปล)
// ข้อความที่เลือกได้ต้องอยู่ในกล่อง data-pick="source|target" data-para="เลขย่อหน้า"
import { useEffect, useRef, useState } from 'react'
import { BookPlus, MessageSquareWarning } from 'lucide-react'
import { MAX_STYLE, pickedText } from '../lib/pickText'
import QuickStyle from './QuickStyle'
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
  const [opened, setOpened] = useState(null) // คำที่เลือก + as: 'term' | 'style'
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

  // ศัพท์ = คำที่ต้องแปลแบบนี้ทุกตอน · สำนวน = คำไทยที่ไม่อยากเห็นบ่อย
  const choose = (as) => {
    setOpened({ ...pick, as })
    setPick(null)
    window.getSelection()?.removeAllRanges()
  }
  const asStyle = pick?.side === 'target' && pick.text.length >= 2 && pick.text.length <= MAX_STYLE
  const half = asStyle ? 160 : 100 // ครึ่งความกว้างโดยประมาณ กันล้นขอบจอ

  const coarse = window.matchMedia('(pointer: coarse)').matches
  // จอสัมผัส: ปุ่มอยู่ล่างจอ (เมนูคัดลอกของระบบลอยอยู่ข้างคำที่เลือก) · เมาส์: ปุ่มอยู่ใต้คำ ถ้าล่างสุดจอก็ขึ้นไปอยู่เหนือคำ
  const below = pick && pick.bottom + 56 < window.innerHeight
  const place = coarse
    ? { left: '50%', bottom: 'max(1.25rem, env(safe-area-inset-bottom))', transform: 'translateX(-50%)' }
    : pick && {
        left: Math.min(Math.max(pick.left, half), window.innerWidth - half),
        top: Math.max(8, below ? pick.bottom + 8 : pick.top - 52),
        transform: 'translateX(-50%)',
      }

  return (
    <>
      {pick && !opened && (
        <div
          // กดแล้วข้อความที่เลือกไว้ต้องไม่หายก่อน
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-40 flex w-max max-w-[min(24rem,calc(100vw-2rem))] divide-x divide-bg/30 overflow-hidden rounded-full bg-text font-ui text-sm font-medium text-bg shadow-lg"
          style={place}
        >
          <button type="button" onClick={() => choose('term')} className="inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-2 px-4 -outline-offset-4">
            <BookPlus size={17} className="shrink-0" aria-hidden="true" />
            <span className="truncate">
              เพิ่มเป็นศัพท์ <span className="opacity-80">“{pick.text}”</span>
            </span>
          </button>
          {asStyle && (
            <button type="button" aria-label="เพิ่มเป็นสำนวน" title="เพิ่มเป็นสำนวนที่ให้เตือน" onClick={() => choose('style')} className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 px-4 -outline-offset-4">
              <MessageSquareWarning size={17} className="shrink-0" aria-hidden="true" /> สำนวน
            </button>
          )}
        </div>
      )}
      {opened?.as === 'style' && <QuickStyle key={opened.text} seriesId={seriesId} word={opened.text} showToast={showToast} onClose={() => setOpened(null)} onChanged={onReplaced} />}
      {opened?.as === 'term' && (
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
