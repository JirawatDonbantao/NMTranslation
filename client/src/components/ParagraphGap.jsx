// ย่อหน้าต้นฉบับที่ AI ตกหล่น (ไม่มีคำแปลคู่) · ซ่อมเฉพาะจุด: ให้ AI แปลย่อหน้านี้ (1 คำขอ) หรือพิมพ์เอง แล้วแทรกเข้าที่เดิม
// ตำแหน่งมาจากตัวจับคู่ (เดาจากเบาะแส) → บอกว่า "น่าจะ" และให้ผู้ใช้ตรวจก่อนบันทึก (2 ธ.ค. 2026)
// ไม่แน่ใจว่าย่อหน้าไหน (บทสั้น/บรรทัดคล้ายกัน) → แสดงทุกย่อหน้าที่เป็นไปได้ ให้ผู้ใช้เลือกเอง ระบบไม่เดาใส่ให้
import { useState } from 'react'
import { AlertTriangle, Keyboard } from 'lucide-react'
import { Button } from './ui'
import { ParagraphEditor } from './ParagraphTools'

function ParagraphGap({ gap, busy, onSuggest, onInsert }) {
  const [open, setOpen] = useState(false)
  const options = gap.unsure ? gap.candidates : [{ sourceIndex: gap.sourceIndexes[0], before: gap.before, source: gap.source }]
  const [choice, setChoice] = useState(gap.unsure ? null : options[0])
  const ready = Boolean(choice)

  return (
    <li id={`desk-gap-${gap.sourceIndexes[0]}`} className="grid gap-x-4 gap-y-1 rounded-md border border-dashed border-accent bg-accent-soft/50 p-2 md:grid-cols-2">
      <div lang="en" className="text-sm text-text-muted" style={{ lineHeight: 1.6 }}>
        {gap.unsure ? (
          <fieldset>
            <legend className="mb-1 font-ui text-text">
              ย่อหน้าไหนที่ยังไม่มีคำแปล? (ต้นฉบับ {gap.span[0]}–{gap.span[1]})
            </legend>
            {options.map((c) => (
              <label key={c.sourceIndex} className="flex min-h-11 cursor-pointer items-start gap-2 py-1 sm:min-h-0">
                <input
                  type="radio"
                  name={`gap-${gap.sourceIndexes[0]}`}
                  className="mt-1"
                  checked={choice?.sourceIndex === c.sourceIndex}
                  onChange={() => setChoice(c)}
                />
                <span>
                  <span className="mr-1 font-mono text-xs opacity-60">{c.sourceIndex}</span>
                  {c.source}
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p>
            <span className="mr-1 font-mono text-xs opacity-60">ต้นฉบับ {gap.sourceIndexes.join('–')}</span>
            {gap.source}
          </p>
        )}
      </div>
      <div lang="th" className="min-w-0 space-y-2">
        <p className="flex items-start gap-1 text-sm font-medium text-text">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          {gap.unsure
            ? 'AI ตกหล่น 1 ย่อหน้าแถวนี้ แต่ระบบไม่แน่ใจว่าย่อหน้าไหน · เทียบต้นฉบับกับคำแปลรอบๆ แล้วเลือกทางซ้าย'
            : 'AI น่าจะตกหล่นย่อหน้านี้ (ไม่มีคำแปลคู่)'}
        </p>
        {open && ready ? (
          <ParagraphEditor
            key={choice.sourceIndex}
            initial=""
            placeholder="พิมพ์คำแปล หรือกด “ขอ AI ช่วย” (1 คำขอ) แล้วตรวจก่อนบันทึก"
            suggest={() => onSuggest(choice.sourceIndex)}
            busy={busy}
            onSave={async (text) => {
              await onInsert(choice.before, text)
              setOpen(false)
            }}
            onCancel={() => setOpen(false)}
          />
        ) : (
          <Button size="sm" variant="translator" icon={Keyboard} disabled={busy || !ready} onClick={() => setOpen(true)}>
            {ready ? 'เติมคำแปลย่อหน้านี้' : 'เลือกย่อหน้าทางซ้ายก่อน'}
          </Button>
        )}
      </div>
    </li>
  )
}

export default ParagraphGap
