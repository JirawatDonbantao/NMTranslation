// 4.9: แจ้งเมื่อเกลาบทเสร็จ/ล้ม แสดงทุกหน้า (เกลาต่อเบื้องหลังหลังออกจากหน้า) · มีลิงก์กลับไปดูบทนั้น
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { setNotice, useRefineNotice } from '../lib/refineJobs'

export default function RefineNotice() {
  const notice = useRefineNotice()
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.href ? 15000 : 7000)
    return () => clearTimeout(timer)
  }, [notice])
  if (!notice) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-[max(5rem,calc(env(safe-area-inset-bottom)+4rem))] z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl bg-text px-4 py-2.5 font-ui text-sm text-bg shadow-lg"
    >
      <span>{notice.text}</span>
      {notice.href && (
        <a href={notice.href} className="shrink-0 font-medium underline" onClick={() => setNotice(null)}>
          ไปดู
        </a>
      )}
      <button type="button" aria-label="ปิด" className="-mr-1 grid min-h-8 min-w-8 cursor-pointer place-items-center" onClick={() => setNotice(null)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}
