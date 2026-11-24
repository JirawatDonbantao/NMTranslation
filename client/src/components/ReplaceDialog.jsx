// กล่องยืนยันการแทนที่ทุกตอน (หลังแก้คำแปลของศัพท์ หรือสั่งค้น-แทนที่เอง)
// preview = ผล dryRun จาก POST /series/:id/replace → { from, to, total, chapters: [{ id, title, count, examples }], protectedTerms }
import { useEffect, useRef } from 'react'
import { Replace } from 'lucide-react'
import { Button } from './ui'

function ReplaceDialog({ preview, busy, onApply, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  const { from, to, total, chapters, protectedTerms, extras = {} } = preview
  const others = [
    [extras.summaries, 'สรุปตอน (AI ใช้ตอนแปลบทถัดไป)'],
    [extras.titles, 'ชื่อตอนที่ตั้งเอง'],
    [extras.notes, 'โน้ตในคลังศัพท์'],
    [extras.profiles, 'ข้อมูลตัวละคร'],
  ].filter(([n]) => n > 0)
  const all = total + others.reduce((n, [count]) => n + count, 0)
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="replace-title"
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-lg border border-control bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="space-y-3 p-4">
        <h2 id="replace-title" className="text-lg font-semibold">
          เปลี่ยน “{from}” → “{to}”
        </h2>
        <p>
          พบ <strong>{total} จุด</strong> ใน {chapters.length} ตอน
        </p>
        <ul className="max-h-64 space-y-2 overflow-y-auto rounded-md bg-surface-2 p-2 text-sm">
          {chapters.map((c) => (
            <li key={c.id}>
              <span className="font-medium">{c.title}</span> · {c.count} จุด
              {c.examples.map((ex, i) => (
                <span key={i} className="block truncate text-text-muted">
                  …{ex.before}
                  <mark className="rounded bg-accent-soft px-0.5 text-text line-through">{from}</mark>
                  <mark className="rounded bg-translator-soft px-0.5 text-translator">{to}</mark>
                  {ex.after}…
                </span>
              ))}
            </li>
          ))}
        </ul>
        {others.length > 0 && (
          <ul className="list-disc pl-5 text-sm" aria-label="ที่อื่นที่จะเปลี่ยนด้วย">
            {others.map(([n, label]) => (
              <li key={label}>
                {label} {n} จุด
              </li>
            ))}
          </ul>
        )}
        {protectedTerms.length > 0 && (
          <p className="text-sm text-text-muted">
            ไม่แตะคำที่เป็นส่วนของศัพท์อื่น: {protectedTerms.join(', ')}
          </p>
        )}
        <p className="text-sm text-text-muted">เนื้อเรื่องบันทึกเป็นฉบับแก้ ฉบับ AI ยังเก็บไว้ · อยากย้อน: เปลี่ยนชื่อกลับแล้วแทนที่อีกครั้ง · ไม่ใช้คำขอ</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="translator" icon={Replace} disabled={busy} onClick={onApply}>
            แทนที่ทั้งหมด ({all} จุด)
          </Button>
          <Button onClick={() => ref.current?.close()}>แก้เฉพาะในตารางศัพท์</Button>
        </div>
      </div>
    </dialog>
  )
}

export default ReplaceDialog
