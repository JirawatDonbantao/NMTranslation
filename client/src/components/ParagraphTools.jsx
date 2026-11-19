// เครื่องมือรายย่อหน้า ใช้ร่วมกันในห้องอ่านและโต๊ะนักแปล: ฟอร์มแจ้งว่าแปลแปลก + กล่องแก้คำแปล
import { useRef, useState } from 'react'
import { Flag, RotateCcw } from 'lucide-react'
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
        className="min-h-10 w-full rounded-md border border-border bg-surface px-3"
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
export function ParagraphEditor({ initial, onSave, onCancel, onRevert, busy, source, autosave = false, placeholder }) {
  const [text, setText] = useState(initial)
  const box = useRef(null)
  const clean = text.replace(/\s*\n+\s*/g, ' ').trim()
  const save = () => clean && clean !== initial && onSave(clean)
  return (
    <div
      ref={box}
      className="mt-2 w-full space-y-2 font-ui text-sm"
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
        className="w-full rounded-md border border-translator bg-surface p-3 text-base"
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
            ย้อนเป็นฉบับ AI
          </Button>
        )}
        <span className="text-xs text-text-muted">Enter = บันทึก · Esc = ยกเลิก{autosave ? ' · คลิกที่อื่น = บันทึกให้เอง' : ''}</span>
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
