import { useEffect, useRef, useState } from 'react'
import { Clock } from 'lucide-react'
import { apiRequest } from './api'
import { QUOTA_EVENT, timeTH } from './lib/quota'

// ป้ายโควตา Gemini (เฉพาะโหมดนักแปล): "เหลือ 61/80 · รีเซ็ต 15:00" กดเพื่อดูรายโมเดล
// โหลดตัวเลขใหม่เมื่อมีการแปล (refreshQuota() ส่ง event มา)
function QuotaBadge() {
  const [quota, setQuota] = useState(null)
  const [open, setOpen] = useState(false)
  const boxRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    const load = () =>
      apiRequest('/quota')
        .then((data) => !cancelled && setQuota(data))
        .catch(() => !cancelled && setQuota(null))
    load()
    window.addEventListener(QUOTA_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(QUOTA_EVENT, load)
    }
  }, [])

  // กดนอกกล่อง = ปิด
  useEffect(() => {
    if (!open) return
    const close = (e) => !boxRef.current?.contains(e.target) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  if (!quota) return null
  const ratio = quota.limitQuality ? quota.remainingQuality / quota.limitQuality : 0
  const tone = ratio > 0.3 ? 'text-brand' : ratio > 0 ? 'text-text' : 'text-danger'

  return (
    <div className="relative text-sm" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-translator/40 bg-translator-soft px-3 text-text"
        title="โควตา Gemini ฟรีของวันนี้ (ตัวหนึ่งหมด ระบบสลับไปตัวถัดไปเอง)"
      >
        <Clock size={15} strokeWidth={1.75} aria-hidden="true" className="text-translator" />
        <span className={tone}>
          เหลือ {quota.remainingQuality}/{quota.limitQuality}
        </span>
        <span className="hidden text-text-muted sm:inline">· รีเซ็ต {timeTH(quota.resetAt)}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-surface p-3 shadow-lg">
          <p className="mb-1 font-medium">โควตา Gemini วันนี้ · รีเซ็ต {timeTH(quota.resetAt)} น.</p>
          <p className="mb-2 text-xs text-text-muted">ลำดับที่ระบบใช้ (ตัวบนหมด → ใช้ตัวล่างต่อเอง) · แปลทีละตอน = 1 คำขอ · คิวแปลรวด 3 ตอน = 1 คำขอ</p>
          <ul className="space-y-1">
            {quota.models.map((m) => (
              <li key={m.id} className={`flex justify-between gap-2 ${m.inChain ? '' : 'text-text-muted'}`}>
                <span>
                  {m.inChain ? `${m.order + 1}. ` : ''}
                  {m.label}
                  {m.inChain && m.tier === 'lite' && ' (รุ่นเบา)'}
                  {!m.inChain && ' (ไม่ได้ใช้)'}
                </span>
                <span className="whitespace-nowrap">
                  {m.blockedUntil ? `หมด ถึง ${timeTH(m.blockedUntil)}` : `${m.used}/${m.limit}`}
                </span>
              </li>
            ))}
          </ul>
          {quota.remainingLite > 0 && (
            <p className="mt-2 text-xs text-text-muted">รุ่นเบาเหลืออีก {quota.remainingLite} คำขอ (คุณภาพรองลงมา)</p>
          )}
          <p className="mt-2 text-xs text-text-muted">นับจากคำขอที่แอปนี้ส่ง (รวมที่ error) อาจต่างจาก AI Studio เล็กน้อย</p>
        </div>
      )}
    </div>
  )
}

export default QuotaBadge
