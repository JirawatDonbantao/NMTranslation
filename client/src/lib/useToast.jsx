import { useCallback, useEffect, useRef, useState } from 'react'
import Toast from '../components/Toast'

// ข้อความแจ้งสั้นๆ หายเองตามความยาว · const [toast, showToast] = useToast()
export function useToast() {
  const [message, setMessage] = useState(null)
  const timer = useRef(null)
  const show = useCallback((text) => {
    setMessage(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(null), Math.min(7000, 2500 + text.length * 40))
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return [message ? <Toast message={message} /> : null, show]
}
