// แถบคิวแปลในหน้าเรื่อง (โหมดนักแปล) — บอกว่าคิวกำลังทำอะไร เสร็จกี่ตอน รอโควตาถึงกี่โมง และปุ่มยกเลิก
import { Clock, Layers, Loader2, Square } from 'lucide-react'
import { Button, Notice } from './ui'
import { timeTH } from '../lib/quota'
import { useElapsed } from '../lib/useTranslateRunner'

const rangeText = (chapters, ids) => {
  const positions = ids
    .map((id) => chapters.find((c) => c.id === id)?.position)
    .filter((p) => p !== undefined)
    .sort((a, b) => a - b)
  if (!positions.length) return ''
  return positions.length === 1 ? `ตอนที่ ${positions[0]}` : `ตอนที่ ${positions[0]}–${positions[positions.length - 1]}`
}

function QueuePanel({ status, chapters, onCancel, onDismiss }) {
  const elapsed = useElapsed(status.current?.startedAt)
  const { run, phase } = status
  const finished = run.done + run.failed
  const percent = run.total ? Math.round((finished / run.total) * 100) : 0

  // คิวจบแล้ว: สรุปผลรอบที่ผ่านมา (ปิดได้)
  if (phase === 'idle' || phase === 'stopped') {
    if (!run.total || phase === 'idle' && !finished) return null
    return (
      <Notice type={run.failed || phase === 'stopped' ? 'warn' : 'ok'} onClose={onDismiss}>
        {phase === 'stopped' ? `คิวหยุดทำงาน: ${run.lastError}` : `คิวแปลเสร็จแล้ว: แปลได้ ${run.done} ตอน`}
        {run.failed > 0 && ` · ไม่สำเร็จ ${run.failed} ตอน (ดูข้อความสีแดงใต้ชื่อตอน แล้วกดแปลใหม่ทีละตอน)`}
        {run.requests > 0 && ` · ใช้ ${run.requests} คำขอ`}
      </Notice>
    )
  }

  let line
  if (phase === 'translating') {
    const range = rangeText(chapters, status.current.chapterIds)
    line = (
      <>
        กำลังแปล {range}
        {status.current.mode === 'batch' && ` (รวด ${status.current.chapterIds.length} ตอนในคำขอเดียว)`} · {elapsed} วิ
      </>
    )
  } else if (phase === 'waiting_quota') {
    line = <>โควตาวันนี้หมดแล้ว · จะแปลต่อเองราว {timeTH(status.resumeAt)} น. (เปิด server ทิ้งไว้)</>
  } else if (phase === 'waiting_retry') {
    line = <>Gemini คนใช้เยอะ · จะลองใหม่เองราว {timeTH(status.resumeAt)} น.</>
  } else if (phase === 'waiting_other') {
    line = <>รอคิวของเรื่องอื่นแปลเสร็จก่อน</>
  } else {
    line = <>กำลังเริ่มคิว…</>
  }
  const Icon = phase === 'translating' || phase === 'queued' ? Loader2 : Clock

  return (
    <div
      role="status"
      className="sticky top-16 z-10 space-y-2 rounded-lg border border-translator/40 bg-translator-soft p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Icon size={18} className={`text-translator ${Icon === Loader2 ? 'animate-spin' : ''}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">
            <Layers size={14} className="mr-1 inline" aria-hidden="true" />
            คิวแปล {finished}/{run.total} ตอน
          </span>{' '}
          · {line}
          {run.failed > 0 && <span className="text-danger"> · ไม่สำเร็จ {run.failed} ตอน</span>}
          <span className="block text-xs text-text-muted">
            ปิดหน้านี้หรือปิดเว็บได้ ระบบแปลต่อเองบน server · เหลือในคิว {status.queued + status.translating} ตอน (~
            {status.estimate.queuedRequests + (status.translating ? 1 : 0)} คำขอ)
          </span>
          {run.lastError && ['waiting_retry', 'waiting_other'].includes(phase) && (
            <span className="block text-xs text-text-muted">ล่าสุด: {run.lastError}</span>
          )}
        </span>
        <Button size="sm" icon={Square} onClick={onCancel}>
          ยกเลิกคิว
        </Button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden="true">
        <div className="h-full bg-translator transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

export default QueuePanel
