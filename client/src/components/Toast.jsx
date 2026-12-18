import { useEffect, useRef } from 'react'

// ข้อความแจ้งลอยด้านล่าง · popover = ลอยเหนือกล่อง/แผ่นที่เปิดอยู่ด้วย
function Toast({ message }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showPopover?.()
    return () => el.isConnected && el.hidePopover?.()
  }, [message])
  return (
    <div
      ref={ref}
      popover="manual"
      role="status"
      className="fixed inset-x-0 top-auto bottom-[max(1.5rem,calc(var(--nmt-nav-h)+0.75rem),env(safe-area-inset-bottom))] z-50 mx-auto my-0 w-fit max-w-[calc(100vw-2rem)] rounded-xl border-0 bg-text px-4 py-2.5 text-center font-ui text-sm text-bg shadow-lg"
    >
      {message}
    </div>
  )
}

export default Toast
