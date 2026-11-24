// กล่องยืนยันในเว็บ (เฟส 3.9 B) แทน window.confirm · ใช้ผ่าน lib/useConfirm
// tone 'danger' = งานที่กู้คืนไม่ได้: โฟกัสเริ่มที่ปุ่มยกเลิก (กด Enter ทันทีจะไม่ลบ) · Esc/คลิกฉากหลัง = ยกเลิกเสมอ
import { useEffect, useId, useRef } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from './ui'

const VARIANT = { danger: 'dangerSolid', brand: 'brand', translator: 'translator' }

function ConfirmDialog({ title, lines = [], confirmLabel, cancelLabel = 'ยกเลิก', tone = 'translator', onAnswer }) {
  const ref = useRef(null)
  const cancelRef = useRef(null)
  const confirmRef = useRef(null)
  const titleId = useId()
  const bodyId = useId()
  const danger = tone === 'danger'

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog.open) dialog.showModal()
    ;(danger ? cancelRef : confirmRef).current?.focus()
    return () => {
      dialog.close()
      opener?.focus?.({ preventScroll: true }) // ปิดแล้วกลับไปที่ปุ่มเดิม
    }
  }, [danger])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(e) => {
        e.preventDefault()
        onAnswer(false)
      }}
      onClick={(e) => e.target === ref.current && onAnswer(false)}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-control bg-surface p-0 font-ui text-text shadow-lg backdrop:bg-black/50"
    >
      <div className="p-5">
        <h2 id={titleId} className="flex items-start gap-2 text-lg font-semibold break-words">
          {danger && <AlertTriangle size={20} className="mt-1 shrink-0 text-danger" aria-hidden="true" />}
          <span className="min-w-0">{title}</span>
        </h2>
        <ul id={bodyId} className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed">
          {lines.filter(Boolean).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button ref={cancelRef} onClick={() => onAnswer(false)}>
            {cancelLabel}
          </Button>
          <Button ref={confirmRef} variant={VARIANT[tone]} onClick={() => onAnswer(true)}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  )
}

export default ConfirmDialog
