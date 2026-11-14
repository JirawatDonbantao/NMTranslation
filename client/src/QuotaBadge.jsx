import { useEffect, useState } from 'react'
import { apiRequest } from './api'

const timeTH = (ms) =>
  new Date(ms).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })

// ป้ายโควตา Gemini ที่หัวเว็บ: "เหลือ 61/80 คำขอ · รีเซ็ต 15:00" กดเพื่อดูรายโมเดล
// refreshKey เปลี่ยนเมื่อไร (เช่น แปลเสร็จ) จะโหลดตัวเลขใหม่
function QuotaBadge({ refreshKey }) {
  const [quota, setQuota] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    apiRequest('/quota')
      .then((data) => {
        if (!cancelled) setQuota(data)
      })
      .catch(() => {
        if (!cancelled) setQuota(null)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  if (!quota) return null
  const ratio = quota.limitQuality ? quota.remainingQuality / quota.limitQuality : 0
  const color = ratio > 0.3 ? 'text-emerald-300' : ratio > 0 ? 'text-amber-300' : 'text-red-300'

  return (
    <div className="relative mt-2 text-xs">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="cursor-pointer rounded-full border border-neutral-700 px-2.5 py-1 text-neutral-300 hover:bg-neutral-800"
        title="โควตา Gemini ฟรี นับรวมทุกโมเดลที่ระบบใช้ (ตัวหนึ่งหมด ระบบสลับไปตัวถัดไปเอง)"
      >
        โควตาวันนี้ <span className={color}>เหลือ {quota.remainingQuality}/{quota.limitQuality}</span> คำขอ
        {quota.remainingLite > 0 && <span className="text-neutral-500"> (+{quota.remainingLite} รุ่นเบา)</span>} · รีเซ็ต{' '}
        {timeTH(quota.resetAt)} น. {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="absolute z-10 mt-1 w-80 rounded-lg border border-neutral-700 bg-[#1e1e26] p-3 shadow-lg">
          <p className="mb-2 text-neutral-400">ลำดับที่ระบบใช้ (ตัวบนหมด → ใช้ตัวล่างต่อเอง)</p>
          <ul className="space-y-1">
            {quota.models.map((m) => (
              <li key={m.id} className={`flex justify-between gap-2 ${m.inChain ? 'text-neutral-200' : 'text-neutral-500'}`}>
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
          <p className="mt-2 text-neutral-500">
            นับจากคำขอที่แอปนี้ส่ง (รวมที่ error เพราะ Google นับด้วย) อาจต่างจาก AI Studio เล็กน้อย
          </p>
        </div>
      )}
    </div>
  )
}

export default QuotaBadge
