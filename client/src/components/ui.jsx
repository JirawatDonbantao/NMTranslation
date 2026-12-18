// ชิ้นส่วนหน้าเว็บที่ใช้ซ้ำ (ปุ่ม, ปก, ป้ายสถานะ, กล่องแจ้ง) — สีทั้งหมดมาจากโทเคนใน index.css
import { useEffect, useRef } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Clock, Loader2, RotateCcw, X } from 'lucide-react'
import { ICON } from '../lib/styles'
import { coverUrl } from '../lib/cover'
import { useApiImage } from '../lib/useApiImage'

const BUTTON_VARIANTS = {
  brand: 'bg-brand text-bg hover:opacity-90',
  translator: 'bg-translator text-bg hover:opacity-90',
  accent: 'bg-accent text-on-accent hover:opacity-90',
  outline: 'border border-control bg-surface text-text hover:bg-surface-2',
  ghost: 'text-text hover:bg-surface-2',
  danger: 'border border-danger text-danger hover:bg-danger-soft',
  ghostDanger: 'text-danger hover:bg-danger-soft',
  dangerSolid: 'bg-danger text-bg hover:opacity-90',
}

export function Button({ variant = 'outline', size = 'md', className = '', icon: Icon, children, ...props }) {
  const sizes = { sm: 'min-h-11 sm:min-h-9 px-3 text-sm', md: 'min-h-11 px-4', lg: 'min-h-12 px-5 text-lg' }
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-md font-medium transition-[background-color,opacity,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${sizes[size]} ${BUTTON_VARIANTS[variant]} ${className}`}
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
const COVER_COLORS = ['#1565B0', '#0E6377', '#31526D', '#4A4FA0', '#8A6410', '#A0412F']
function initialsOf(name) {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2 && /^[A-Za-z]/.test(words[0])) return (words[0][0] + words[1][0]).toUpperCase()
  return Array.from((name ?? '').trim()).slice(0, 2).join('').toUpperCase() || '?'
}
export function Cover({ series, src, className = 'w-16 text-xl' }) {
  const image = useApiImage(src === undefined ? coverUrl(series) : src)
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

// ภาพปกจางๆ เป็นพื้นหลังของกล่องหัวเรื่อง
export function CoverWash({ series }) {
  const image = useApiImage(coverUrl(series))
  if (!image) return null
  return <div className="nmt-wash" aria-hidden="true" style={{ backgroundImage: `url("${image}")` }} />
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
  if (chapter.hasTranslation) return <Status icon={CheckCircle2} className="text-success" text="แปลแล้ว" />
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
  // error ขึ้นนอกจอ (ฟอร์มยาว/แผ่นข้างเลื่อนลงไปแล้ว) = ผู้ใช้คิดว่ากดแล้วเงียบ → เลื่อนมาให้เห็น (ตรวจก่อน 4.8)
  const box = useRef(null)
  const text = typeof children === 'string' ? children : ''
  useEffect(() => {
    if (type === 'error') box.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [type, text])
  const styles = {
    info: 'border-info/30 bg-info-soft text-text',
    ok: 'border-success/40 bg-success-soft text-text',
    warn: 'border-accent/60 bg-accent-soft text-text',
    error: 'border-danger/40 bg-danger-soft text-text',
  }
  return (
    <div ref={box} role={type === 'error' ? 'alert' : 'status'} className={`flex scroll-my-20 items-start gap-2 rounded-md border p-3 text-sm ${styles[type]}`}>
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
    <p className="nmt-late flex items-center justify-center gap-2 py-16 text-text-muted" role="status">
      <Loader2 {...ICON} className="animate-spin" aria-hidden="true" /> {text}
    </p>
  )
}

// โครงหน้าระหว่างโหลดครั้งแรก (4.9 แทน "กำลังโหลด" ทั้งจอ): เห็นรูปร่างหน้าก่อนข้อมูลมา
// list = หัวเรื่อง + แถวรายการ · reading = หัวบท + ย่อหน้า · ขึ้นช้า 0.25 วิ (โหลดเร็ว = ไม่กะพริบ)
const BAR = 'rounded bg-border/60 motion-safe:animate-pulse'
export function PageSkeleton({ variant = 'list' }) {
  const reading = variant === 'reading'
  return (
    <div className={`nmt-late mx-auto w-full space-y-5 py-6 ${reading ? 'max-w-2xl px-4' : 'max-w-5xl'}`} role="status" aria-label="กำลังโหลด">
      <div className={`${BAR} h-8 w-2/3 max-w-md`} />
      <div className={`${BAR} h-4 w-1/3 max-w-xs`} />
      {reading
        ? [92, 100, 84, 97, 70, 95, 88].map((w, i) => <div key={i} className={`${BAR} h-4`} style={{ width: `${w}%` }} />)
        : [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className={`${BAR} h-14 w-full`} />)}
    </div>
  )
}

// โหลดหน้าไม่ได้: บอกสาเหตุ + ปุ่มลองใหม่ + ทางกลับ
export function LoadError({ message }) {
  return (
    <EmptyState
      icon={AlertTriangle}
      title="เปิดหน้านี้ไม่ได้"
      action={
        <>
          <Button variant="brand" icon={RotateCcw} onClick={() => window.location.reload()}>
            ลองใหม่
          </Button>
          <a href="#/" className="inline-flex min-h-11 items-center px-3 underline">
            กลับห้องสมุด
          </a>
        </>
      }
    >
      <span role="alert">{message}</span>
    </EmptyState>
  )
}

// ว่าง/ไม่พบ: บอกว่าทำอะไรต่อได้
export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface px-5 py-12 text-center">
      {Icon && <Icon size={30} strokeWidth={1.5} className="text-text-muted" aria-hidden="true" />}
      <p className="text-lg font-semibold break-words">{title}</p>
      {children && <p className="max-w-md text-text-muted">{children}</p>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

// ตัวเลือกแบบแถบ (เลือกได้หนึ่ง)
export function Segmented({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-lg bg-surface-2 p-1">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`min-h-11 flex-1 cursor-pointer rounded-md border text-sm ${value === key ? 'border-control bg-surface font-medium' : 'border-transparent text-text-muted hover:text-text'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function Progress({ value, label, className = '' }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className={`h-1.5 overflow-hidden rounded-full bg-surface-2 ${className}`}>
      <div className="h-full rounded-full bg-brand" style={{ width: `${value}%` }} />
    </div>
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
