// ชิ้นส่วนหน้าเว็บที่ใช้ซ้ำ (ปุ่ม, ปก, ป้ายสถานะ, กล่องแจ้ง) — สีทั้งหมดมาจากโทเคนใน index.css
import { AlertTriangle, CheckCircle2, Circle, Clock, Loader2, X } from 'lucide-react'
import { ICON } from '../lib/styles'
import { coverUrl } from '../lib/cover'

const BUTTON_VARIANTS = {
  brand: 'bg-brand text-bg hover:opacity-90',
  translator: 'bg-translator text-bg hover:opacity-90',
  accent: 'bg-accent text-on-accent hover:opacity-90',
  outline: 'border border-control bg-surface text-text hover:bg-surface-2',
  ghost: 'text-text hover:bg-surface-2',
  danger: 'border border-danger text-danger hover:bg-danger-soft',
  dangerSolid: 'bg-danger text-bg hover:opacity-90',
}

export function Button({ variant = 'outline', size = 'md', className = '', icon: Icon, children, ...props }) {
  const sizes = { sm: 'min-h-11 sm:min-h-9 px-3 text-sm', md: 'min-h-11 px-4', lg: 'min-h-12 px-5 text-lg' }
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-md font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${sizes[size]} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...props}
    >
      {Icon && <Icon {...ICON} aria-hidden="true" />}
      {children}
    </button>
  )
}

export function IconButton({ label, icon: Icon, className = '', ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text hover:bg-surface-2 ${className}`}
      {...props}
    >
      <Icon {...ICON} aria-hidden="true" />
    </button>
  )
}

// ปกนิยาย (สัดส่วน 3:4): รูปที่ผู้ใช้ใส่ ถ้าไม่มีใช้สีพื้นเรียบ + อักษรย่อ 2 ตัว
// src = ภาพตัวอย่างในฟอร์ม (ก่อนบันทึก) · className กำหนดความกว้างและขนาดตัวอักษร
const COVER_COLORS = ['#135E46', '#563BA8', '#8A6410', '#A32E24', '#1F5FAD', '#52514C']
function initialsOf(name) {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2 && /^[A-Za-z]/.test(words[0])) return (words[0][0] + words[1][0]).toUpperCase()
  return Array.from((name ?? '').trim()).slice(0, 2).join('').toUpperCase() || '?'
}
export function Cover({ series, src, className = 'w-16 text-xl' }) {
  const image = src === undefined ? coverUrl(series) : src
  if (image) {
    return <img src={image} alt="" className={`aspect-[3/4] shrink-0 rounded-lg border border-border object-cover ${className}`} />
  }
  const color = COVER_COLORS[(series?.id ?? 0) % COVER_COLORS.length]
  return (
    <div
      aria-hidden="true"
      className={`flex aspect-[3/4] shrink-0 items-center justify-center rounded-lg font-semibold text-white ${className}`}
      style={{ backgroundColor: color }}
    >
      {initialsOf(series?.name)}
    </div>
  )
}

// สถานะตอน: สี + ไอคอน + ข้อความเสมอ (ไม่ใช้สีอย่างเดียว)
export function ChapterStatus({ chapter, mode }) {
  if (chapter.status === 'translating') {
    return <Status icon={Loader2} spin className="text-info" text="กำลังแปล" />
  }
  // เฟส 3.8 B: แปลเองยังไม่ครบ → เตือนทั้งโหมดนักอ่านและนักแปล (ย่อหน้าที่เหลือยังเป็นภาษาอังกฤษ)
  const manual = chapter.manualCounts
  if (manual && manual.done < manual.total) {
    return <Status icon={AlertTriangle} className="text-text" text={`แปลเองยังไม่ครบ ${manual.done}/${manual.total}`} />
  }
  if (mode === 'reader') {
    return chapter.readAt ? (
      <Status icon={CheckCircle2} className="text-text-muted" text="อ่านแล้ว" />
    ) : (
      <Status icon={Circle} className="text-brand" text="ยังไม่อ่าน" />
    )
  }
  if (chapter.status === 'queued') return <Status icon={Clock} className="text-info" text="รอคิว" />
  // เฟส 3 ก้อน C: แปลไปบางส่วนแล้วถูกบล็อก/ขาด/กดหยุด → เก็บส่วนที่ได้ไว้ แปลต่อได้
  if (!chapter.hasTranslation && chapter.partialCount) {
    return <Status icon={AlertTriangle} className="text-text" text={`แปลค้าง ${chapter.partialCount} ย่อหน้า`} />
  }
  if (chapter.status === 'failed') return <Status icon={AlertTriangle} className="text-danger" text="แปลไม่สำเร็จ" />
  if (chapter.hasTranslation) return <Status icon={CheckCircle2} className="text-brand" text="แปลแล้ว" />
  return <Status icon={Circle} className="text-text-muted" text="ยังไม่แปล" />
}

function Status({ icon: Icon, text, className, spin }) {
  return (
    <span className={`inline-flex items-center gap-1 text-sm whitespace-nowrap ${className}`}>
      <Icon size={16} strokeWidth={1.75} className={spin ? 'animate-spin' : ''} aria-hidden="true" />
      {text}
    </span>
  )
}

export function Notice({ type = 'info', children, onClose }) {
  const styles = {
    info: 'border-info/30 bg-info-soft text-text',
    ok: 'border-brand/40 bg-brand-soft text-text',
    warn: 'border-accent/60 bg-accent-soft text-text',
    error: 'border-danger/40 bg-danger-soft text-text',
  }
  return (
    <div role={type === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${styles[type]}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button type="button" aria-label="ปิด" onClick={onClose} className="cursor-pointer text-text-muted hover:text-text">
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

export function Spinner({ text = 'กำลังโหลด...' }) {
  return (
    <p className="flex items-center gap-2 py-10 text-text-muted" role="status">
      <Loader2 {...ICON} className="animate-spin" aria-hidden="true" /> {text}
    </p>
  )
}

export function Chip({ selected, onClick, children, tone = 'brand' }) {
  const on = tone === 'translator' ? 'border-translator bg-translator-soft text-translator' : 'border-brand bg-brand-soft text-brand'
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`min-h-11 shrink-0 sm:min-h-9 cursor-pointer rounded-full border px-3 text-sm ${selected ? on : 'border-control bg-surface text-text-muted hover:bg-surface-2'}`}
    >
      {children}
    </button>
  )
}
