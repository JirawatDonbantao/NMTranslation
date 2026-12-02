// ย่อหน้าต้นฉบับที่ AI ตกหล่น (ไม่มีคำแปลคู่) · ซ่อมเฉพาะจุด: ให้ AI แปลย่อหน้านี้ (1 คำขอ) หรือพิมพ์เอง แล้วแทรกเข้าที่เดิม
// ตำแหน่งมาจากตัวจับคู่ (เดาจากเบาะแส) → บอกว่า "น่าจะ" และให้ผู้ใช้ตรวจก่อนบันทึก (2 ธ.ค. 2026)
import { useState } from 'react'
import { AlertTriangle, Keyboard } from 'lucide-react'
import { Button } from './ui'
import { ParagraphEditor } from './ParagraphTools'

function ParagraphGap({ gap, busy, onSuggest, onInsert }) {
  const [open, setOpen] = useState(false)
  return (
    <li id={`desk-gap-${gap.sourceIndexes[0]}`} className="grid gap-x-4 gap-y-1 rounded-md border border-dashed border-accent bg-accent-soft/50 p-2 md:grid-cols-2">
      <p lang="en" className="text-sm text-text-muted" style={{ lineHeight: 1.6 }}>
        <span className="mr-1 font-mono text-xs opacity-60">ต้นฉบับ {gap.sourceIndexes.join('–')}</span>
        {gap.source}
      </p>
      <div lang="th" className="min-w-0 space-y-2">
        <p className="flex items-start gap-1 text-sm font-medium text-text">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          AI น่าจะตกหล่นย่อหน้านี้ (ไม่มีคำแปลคู่)
        </p>
        {open ? (
          <ParagraphEditor
            initial=""
            placeholder="พิมพ์คำแปล หรือกด “ขอ AI ช่วย” (1 คำขอ) แล้วตรวจก่อนบันทึก"
            suggest={onSuggest}
            busy={busy}
            onSave={async (text) => {
              await onInsert(text)
              setOpen(false)
            }}
            onCancel={() => setOpen(false)}
          />
        ) : (
          <Button size="sm" variant="translator" icon={Keyboard} disabled={busy} onClick={() => setOpen(true)}>
            เติมคำแปลย่อหน้านี้
          </Button>
        )}
      </div>
    </li>
  )
}

export default ParagraphGap
