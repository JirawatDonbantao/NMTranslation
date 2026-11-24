import { useCallback, useEffect, useRef, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'

// กล่องยืนยัน: const [dialog, confirm] = useConfirm() · if (!(await confirm({ title, lines, confirmLabel }))) return · วาง {dialog} ในหน้า
export function useConfirm() {
  const [pending, setPending] = useState(null) // { options, key }
  const current = useRef(null)

  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        current.current?.(false) // เปิดซ้อน = ถือว่ากล่องเดิมถูกยกเลิก
        current.current = resolve
        setPending({ options, key: Date.now() })
      }),
    []
  )
  const answer = useCallback((value) => {
    current.current?.(value)
    current.current = null
    setPending(null)
  }, [])
  useEffect(() => () => current.current?.(false), [])

  return [pending ? <ConfirmDialog key={pending.key} {...pending.options} onAnswer={answer} /> : null, confirm]
}
