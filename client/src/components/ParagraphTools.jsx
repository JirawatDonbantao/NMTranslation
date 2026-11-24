// เครื่องมือรายย่อหน้า ใช้ร่วมกันในห้องอ่านและโต๊ะนักแปล: ฟอร์มแจ้งว่าแปลแปลก + กล่องแก้คำแปล
import { useEffect, useRef, useState } from 'react'
import { Flag, RotateCcw, Sparkles } from 'lucide-react'
import { Button, Chip } from './ui'
import { FLAG_REASONS, flagLabel } from '../lib/flags'

export function FlagForm({ onSubmit, onCancel, busy }) {
  const [reason, setReason] = useState(null)
  const [note, setNote] = useState('')
  return (
    <div className="mt-2 w-full space-y-2 rounded-md border border-accent/60 bg-accent-soft p-3 font-ui text-sm" style={{ lineHeight: 1.4 }}>
      <p className="font-medium">ย่อหน้านี้แปลกตรงไหน?</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="เหตุผล">
        {FLAG_REASONS.map((r) => (
          <Chip key={r.id} selected={reason === r.id} onClick={() => setReason(r.id)}>
            {r.label}
          </Chip>
        ))}
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="บอกเพิ่ม (ไม่บังคับ) เช่น ควรเป็นชื่ออะไร"
        aria-label="รายละเอียดเพิ่มเติม"
        className="min-h-11 w-full rounded-md border border-control bg-surface px-3"
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="accent" icon={Flag} disabled={!reason || busy} onClick={() => onSubmit(reason, note.trim())}>
          ส่งแจ้ง
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          ยกเลิก
        </Button>
      </div>
    </div>
  )
}

// แก้ย่อหน้าเดียว · ขึ้นบรรทัดใหม่ไม่ได้ (หนึ่งย่อหน้า = หนึ่งบรรทัด) Enter = บันทึก, Shift+Enter ถูกตัดเป็นเว้นวรรค
// autosave (เฟส 3.8 B แปลเอง): คลิกออกนอกกล่อง = บันทึกให้เลย (ไม่ทิ้งสิ่งที่พิมพ์) · placeholder = ข้อความในกล่องว่าง
// suggest (เฟส 3.8 C): ฟังก์ชันขอคำแปลจาก AI ของย่อหน้านี้ (+1 คำขอ) → ใส่ลงกล่องให้แก้ต่อ ไม่บันทึกเอง
export function ParagraphEditor({ initial, onSave, onCancel, onRevert, busy, source, autosave = false, placeholder, suggest, revertLabel = 'ย้อนเป็นฉบับ AI' }) {
  const [text, setText] = useState(initial)
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState('')
  const box = useRef(null)
  // มือถือ: แป้นพิมพ์ขึ้นแล้วเลื่อนให้เห็นทั้งช่องและปุ่มบันทึก
  useEffect(() => {
    const show = () => box.current?.scrollIntoView({ block: 'nearest' })
    show()
    window.visualViewport?.addEventListener('resize', show)
    return () => window.visualViewport?.removeEventListener('resize', show)
  }, [])
  const askAi = async () => {
    setAsking(true)
    setAskError('')
    try {
      setText(await suggest())
    } catch (err) {
      setAskError(err.message || 'ขอ AI ช่วยไม่สำเร็จ')
    } finally {
      setAsking(false)
    }
  }
  const clean = text.replace(/\s*\n+\s*/g, ' ').trim()
  const save = () => clean && clean !== initial && onSave(clean)
  return (
    <div
      ref={box}
      className="mt-2 w-full scroll-mt-32 scroll-mb-3 space-y-2 font-ui text-sm"
      style={{ lineHeight: 1.5 }}
      onBlur={(e) => {
        if (autosave && !box.current?.contains(e.relatedTarget)) save()
      }}
    >
      {source && (
        <p lang="en" className="border-l-2 border-border pl-3 text-text-muted">
          {source}
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            save()
          } else if (e.key === 'Escape') onCancel()
        }}
        autoFocus
        rows={Math.min(10, Math.max(3, Math.ceil(Math.max(initial.length, (source ?? '').length) / 60)))}
        placeholder={placeholder}
        aria-label="แก้คำแปลย่อหน้านี้"
        className="max-h-[35dvh] w-full rounded-md border border-translator bg-surface p-3 text-base sm:max-h-none"
        style={{ lineHeight: 1.7 }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="translator" disabled={!clean || clean === initial || busy} onClick={save}>
          บันทึก
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          ยกเลิก
        </Button>
        {onRevert && (
          <Button size="sm" variant="ghost" icon={RotateCcw} disabled={busy} onClick={onRevert}>
            {revertLabel}
          </Button>
        )}
        {suggest && (
          <Button size="sm" variant="ghost" icon={Sparkles} disabled={busy || asking} onClick={askAi} title="ใช้โควตา 1 คำขอ · ได้คำแปลมาใส่กล่องให้แก้ต่อ ยังไม่บันทึก">
            {asking ? 'AI กำลังแปล…' : 'ขอ AI ช่วยย่อหน้านี้'}
          </Button>
        )}
        <span className="text-xs text-text-muted">Enter = บันทึก · Esc = ยกเลิก{autosave ? ' · คลิกที่อื่น = บันทึกให้เอง' : ''}</span>
        {askError && <span className="w-full text-xs text-danger">{askError}</span>}
      </div>
    </div>
  )
}

// ป้ายของย่อหน้า (เฉพาะนักแปล): แก้แล้ว (ม่วง) / นักอ่านแจ้ง (เหลือง) · สี + ข้อความเสมอ
export function ParagraphBadges({ edited, flags = [] }) {
  if (!edited && !flags.length) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1 font-ui text-xs" style={{ lineHeight: 1.4 }}>
      {edited && <span className="rounded-full bg-translator-soft px-2 py-0.5 text-translator">แก้แล้ว</span>}
      {flags.map((f) => (
        <span key={f.id} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-text">
          <Flag size={12} aria-hidden="true" /> นักอ่านแจ้ง: {flagLabel(f.reason)}
          {f.note ? ` · ${f.note}` : ''}
        </span>
      ))}
    </span>
  )
}
