// แผ่นรายละเอียด: มือถือ = เลื่อนขึ้นจากล่าง · จอใหญ่ = แผงด้านขวา · ปิดด้วย ✕ / Esc / แตะฉากหลัง (Android: ปุ่มย้อนกลับ)
import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './ui'

function Sheet({ title, onClose, children }) {
  const ref = useRef(null)
  const pressedBackdrop = useRef(false) // ลากเลือกข้อความแล้วปล่อยนอกแผ่น ต้องไม่ปิด
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog.open) dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus?.({ preventScroll: true })
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== ref.current) return
        e.preventDefault()
        onClose()
      }}
      onClose={(e) => {
        // เบราว์เซอร์บังคับปิดเอง (กด Esc ซ้ำ) → เปิดกลับก่อน แล้วให้หน้าเว็บตัดสิน (อาจมีของยังไม่บันทึก)
        const dialog = ref.current
        if (!dialog || e.target !== dialog || dialog.open || !dialog.isConnected) return
        dialog.showModal()
        onClose()
      }}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === ref.current
      }}
      onClick={(e) => e.target === ref.current && pressedBackdrop.current && onClose()}
      className="nmt-sheet fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-xl border border-border bg-surface p-0 font-ui text-text shadow-lg backdrop:bg-black/50 sm:inset-y-0 sm:right-0 sm:left-auto sm:h-dvh sm:max-h-none sm:w-[min(32rem,92vw)] sm:rounded-none sm:rounded-l-xl"
    >
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-surface py-1 pr-2 pl-5">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm text-text-muted">
          {title}
        </h2>
        <IconButton label="ปิด" icon={X} onClick={onClose} />
      </div>
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}

export default Sheet
