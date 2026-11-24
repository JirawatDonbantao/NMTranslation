import { useEffect, useRef, useState } from 'react'
import { Clock, X } from 'lucide-react'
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
        className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-info/30 bg-info-soft px-2 text-text sm:px-3"
        title="โควตา Gemini ฟรีของวันนี้ (ตัวหนึ่งหมด ระบบสลับไปตัวถัดไปเอง)"
      >
        <Clock size={15} strokeWidth={1.75} aria-hidden="true" className="text-info" />
        <span className={tone}>
          <span className="hidden min-[400px]:inline">เหลือ </span>
          {quota.remainingQuality}/{quota.limitQuality}
        </span>
        <span className="hidden text-text-muted sm:inline">· รีเซ็ต {timeTH(quota.resetAt)}</span>
      </button>
      {/* มือถือ: กล่องยึดขอบจอซ้ายขวา (ป้ายไม่ได้อยู่ชิดขวา ถ้ายึดกับป้ายกล่องจะล้นจอด้านซ้าย) */}
      {open && (
        <div className="fixed inset-x-4 top-16 z-30 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-lg border border-border bg-surface p-3 shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
          <div className="mb-1 flex items-start justify-between gap-2">
            <p className="font-medium">โควตา Gemini วันนี้ · รีเซ็ต {timeTH(quota.resetAt)} น.</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="ปิด"
              className="-mr-1 -mt-1 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-2 hover:text-text"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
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
                  {m.blockedUntil
                    ? `หมด ถึง ${timeTH(m.blockedUntil)}`
                    : m.busyUntil
                      ? `${m.used}/${m.limit} · ไม่ว่าง พักถึง ${timeTH(m.busyUntil)}`
                      : `${m.used}/${m.limit}`}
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
