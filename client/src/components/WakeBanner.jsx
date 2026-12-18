// แถบแจ้งเมื่อ server บนเว็บกำลังตื่น (Render แผนฟรีหลับเมื่อว่าง ~15 นาที) · api.js ส่ง event nmt:waking
import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { isWaking } from '../api'

function WakeBanner() {
  const [waking, setWaking] = useState(isWaking)
  useEffect(() => {
    const onChange = (e) => setWaking(e.detail)
    window.addEventListener('nmt:waking', onChange)
    return () => window.removeEventListener('nmt:waking', onChange)
  }, [])
  if (!waking) return null
  return (
    <div role="status" className="fixed inset-x-0 bottom-[calc(var(--nmt-nav-h)+1rem)] z-40 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm shadow-lg">
      <Loader2 size={16} className="shrink-0 animate-spin text-brand" aria-hidden="true" />
      กำลังปลุก server… ครั้งแรกหลังว่างนานอาจใช้ 30–60 วินาที
    </div>
  )
}

export default WakeBanner
