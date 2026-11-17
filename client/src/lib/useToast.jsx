import { useCallback, useEffect, useRef, useState } from 'react'

// ข้อความแจ้งสั้นๆ ลอยด้านล่าง หายเองใน 2.5 วิ · const [toast, showToast] = useToast()
export function useToast() {
  const [message, setMessage] = useState(null)
  const timer = useRef(null)
  const show = useCallback((text) => {
    setMessage(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(null), 2500)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const element = message ? (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-text px-4 py-2 font-ui text-sm text-bg shadow-lg"
    >
      {message}
    </div>
  ) : null
  return [element, show]
}
