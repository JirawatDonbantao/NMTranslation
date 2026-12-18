// เฟส 3 ก้อน B: แถบ "เกลาบทนี้" + กล่องข้อเสนอรายย่อหน้า (โต๊ะนักแปล / ห้องอ่านโหมดนักแปล)
import { Check, CheckCheck, Loader2, Square, WandSparkles, X } from 'lucide-react'
import { Button } from './ui'
import { attemptText } from '../lib/attempt'
import { useElapsed } from '../lib/useTranslateRunner'

// เกลาจริงบท 9: ~84 วิ · ใช้เป็นตัวประมาณแถบรอ (เกินแล้วแถบค้างที่ 95% ไม่วิ่งถอยหลัง)
const TYPICAL_SECONDS = 90

function RefineWait({ running }) {
  const elapsed = useElapsed(running.startedAt)
  const percent = Math.min(95, Math.round((elapsed / TYPICAL_SECONDS) * 100))
  return (
    <span className="mt-1 block">
      <span
        role="progressbar"
        aria-label="เวลารอเกลา"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="block h-1.5 overflow-hidden rounded-full bg-translator/15"
      >
        <span className="block h-full rounded-full bg-translator transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </span>
      <span className="mt-1 block text-xs">
        {elapsed} วิ · ปกติ 1–2 นาที · {running.count ? `ได้ข้อเสนอแล้ว ${running.count} ข้อ (ดูใต้ย่อหน้าได้เลย)` : 'ยังไม่มีข้อเสนอ'} · ไปหน้าอื่นได้ เสร็จแล้วจะแจ้ง
      </span>
    </span>
  )
}

// refine = ข้อเสนอที่ค้าง (chapter.refine) · r = ค่าจาก useRefine
export function RefineBar({ refine, r, className = '' }) {
  if (r.running) {
    return (
      <div role="status" className={`flex flex-wrap items-center gap-2 rounded-lg border border-translator/40 bg-translator-soft p-3 text-sm ${className}`}>
        <Loader2 size={18} className="animate-spin text-translator" aria-hidden="true" />
        <span className="min-w-48 flex-1">
          AI กำลังตรวจทั้งบท (ความหมาย · สำนวนแปล · ศัพท์ · สรรพนาม)
          <RefineWait running={r.running} />
          {r.running.attempt && (
            <span className="block text-xs">
              {r.running.attempt.previous ? attemptText(r.running.attempt) : `ตรวจด้วย ${r.running.attempt.model.label}`}
            </span>
          )}
        </span>
        <Button size="sm" icon={Square} onClick={r.stop}>
          หยุด
        </Button>
      </div>
    )
  }

  if (r.failure) {
    return (
      <div role="alert" className={`flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger-soft p-3 text-sm ${className}`}>
        <span className="min-w-48 flex-1">เกลาไม่สำเร็จ: {r.failure.message}</span>
        {r.failure.modelUnavailable && (
          <Button size="sm" variant="translator" onClick={() => r.start('auto')}>
            ใช้อัตโนมัติครั้งนี้
          </Button>
        )}
        <Button size="sm" icon={WandSparkles} onClick={() => r.start()}>
          ลองใหม่
        </Button>
        <Button size="sm" variant="ghost" icon={X} onClick={r.clearFailure} aria-label="ปิด" />
      </div>
    )
  }

  if (refine) {
    const count = refine.items.length
    return (
      <div className={`flex flex-wrap items-center gap-2 rounded-lg border border-translator/40 bg-translator-soft p-3 text-sm ${className}`}>
        <WandSparkles size={18} className="text-translator" aria-hidden="true" />
        <span className="min-w-48 flex-1">
          <span className="font-medium">{count ? `AI เสนอแก้ ${count} ย่อหน้า` : 'AI ตรวจแล้ว ไม่พบจุดที่ต้องแก้'}</span>
          <span className="block text-xs text-text-muted">
            {count ? 'ดูทีละข้อใต้ย่อหน้า · ' : ''}
            {refine.model?.label ? `ตรวจด้วย ${refine.model.label}` : ''}
          </span>
        </span>
        {count > 0 && (
          <Button size="sm" variant="translator" icon={CheckCheck} disabled={r.busy} onClick={() => r.resolve({ acceptAll: true })}>
            รับทั้งหมด
          </Button>
        )}
        <Button size="sm" variant="ghost" icon={X} disabled={r.busy} onClick={() => r.resolve({ rejectAll: true })}>
          {count ? 'ไม่รับทั้งหมด' : 'ปิด'}
        </Button>
      </div>
    )
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 text-sm ${className}`}>
      <Button size="sm" variant="translator" icon={WandSparkles} onClick={() => r.start()}>
        เกลาบทนี้
      </Button>
      <span className="text-xs text-text-muted">AI ตรวจทั้งบทแล้วเสนอแก้รายย่อหน้า · 1 คำขอ · ยังไม่แก้จนกว่าจะกดรับ</span>
    </div>
  )
}

// ข้อเสนอของย่อหน้าเดียว · current = คำแปลที่แสดงอยู่ (ถ้าไม่ตรงกับตอนเกลา = ถูกแก้ไปแล้ว รับไม่ได้)
export function RefineSuggestion({ item, current, r }) {
  const stale = (current ?? '').trim() !== item.original
  const waiting = Boolean(r.live)
  return (
    <div className="mt-1 rounded-md border border-translator/50 bg-translator-soft/60 p-2 font-ui text-sm" style={{ lineHeight: 1.6 }}>
      <p className="text-xs font-medium text-translator">
        AI เสนอ{item.reason ? ` · ${item.reason}` : ''}
      </p>
      <p lang="th" className="font-reading text-base">{item.text}</p>
      {waiting ? (
        <p className="mt-1 text-xs text-text-muted">รอ AI ตรวจจบทั้งบทก่อน แล้วจึงกดรับ/ไม่รับได้</p>
      ) : stale ? (
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
          ย่อหน้านี้ถูกแก้ไปแล้วหลังกดเกลา
          <Button size="sm" variant="ghost" icon={X} disabled={r.busy} onClick={() => r.resolve({ reject: [item.index] })}>
            ทิ้งข้อเสนอ
          </Button>
        </p>
      ) : (
        <div className="mt-1 flex flex-wrap gap-2">
          <Button size="sm" variant="translator" icon={Check} disabled={r.busy} onClick={() => r.resolve({ accept: [item.index] })}>
            รับ
          </Button>
          <Button size="sm" variant="ghost" icon={X} disabled={r.busy} onClick={() => r.resolve({ reject: [item.index] })}>
            ไม่รับ
          </Button>
        </div>
      )}
    </div>
  )
}
