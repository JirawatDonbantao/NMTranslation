import { useEffect } from 'react'
import { ChevronLeft, ChevronRight, Minus, Moon, Plus, ScrollText, Sun, X } from 'lucide-react'
import { READING_FONTS, WEIGHTS, familyOf, fontOf, loadFont, stepFont } from '../lib/readingFonts'
import { DEFAULT_READER } from '../lib/prefs'

const THEMES = [
  ['light', 'สว่าง', Sun],
  ['paper', 'กระดาษ', ScrollText],
  ['dark', 'กลางคืน', Moon],
]
const LINE = { min: 1.4, max: 3, step: 0.1 }
const round1 = (n) => Math.round(n * 10) / 10
const WIDTHS = [
  ['narrow', 'แคบ'],
  ['medium', 'กลาง'],
  ['wide', 'กว้าง'],
]

function Segmented({ label, options, value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm text-text-muted">{label}</legend>
      <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
        {options.map(([key, text, Icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={`inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm ${value === key ? 'border border-control bg-surface font-medium' : 'border border-transparent text-text-muted'}`}
          >
            {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden="true" />}
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

// ปรับทีละขั้น: − ค่า +
function Stepper({ label, value, less, more, canLess, canMore, onStep }) {
  const button = 'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-control hover:bg-surface-2 disabled:cursor-default disabled:opacity-40'
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 text-sm text-text-muted">{label}</p>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={less} disabled={!canLess} onClick={() => onStep(-1)} className={button}>
          <Minus size={18} aria-hidden="true" />
        </button>
        <span className="flex-1 text-center tabular-nums" aria-live="polite">
          {value}
        </span>
        <button type="button" aria-label={more} disabled={!canMore} onClick={() => onStep(1)} className={button}>
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

// เลือกฟอนต์: ‹ ชื่อฟอนต์ (แสดงด้วยตัวมันเอง) › วนรอบ
function FontStepper({ value, weight, onChange }) {
  const font = fontOf(value)
  // ตัวข้างๆ โหลดรอไว้ กดแล้วเห็นทันที
  useEffect(() => {
    ;[-1, 0, 1].forEach((step) => loadFont(stepFont(value, step), weight))
  }, [value, weight])
  const button = 'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-control hover:bg-surface-2'
  return (
    <div role="group" aria-label="ตัวอักษร">
      <p className="mb-1.5 text-sm text-text-muted">ตัวอักษร</p>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="ตัวอักษรแบบก่อนหน้า" onClick={() => onChange(stepFont(value, -1).id)} className={button}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1 text-center" aria-live="polite">
          <p className="truncate text-lg leading-snug" style={{ fontFamily: familyOf(font), fontWeight: weight }}>
            {font.name}
          </p>
          <p className="truncate text-sm text-text-muted" style={{ fontFamily: familyOf(font), fontWeight: weight }}>
            {font.look}
          </p>
        </div>
        <button type="button" aria-label="ตัวอักษรแบบถัดไป" onClick={() => onChange(stepFont(value, 1).id)} className={button}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" className="mt-2 flex justify-center gap-1.5">
        {READING_FONTS.map((f) => (
          <span key={f.id} className={`size-1.5 rounded-full ${f === font ? 'bg-brand' : 'bg-control'}`} />
        ))}
      </div>
    </div>
  )
}

// 04 ตั้งค่าการอ่าน: มือถือ = แผ่นเลื่อนจากขอบล่าง · คอม = กล่องลอยมุมขวาบนใต้ปุ่ม Aa
function ReaderSettings({ settings, onChange, onClose }) {
  const set = (patch) => onChange({ ...settings, ...patch })

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/40 md:bg-transparent" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="ตั้งค่าการอ่าน"
        className="fixed inset-x-0 bottom-0 z-40 max-h-[85dvh] space-y-4 overflow-y-auto rounded-t-xl border border-control bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] font-ui text-text shadow-xl md:inset-x-auto md:top-16 md:right-[max(1rem,calc((100vw-64rem)/2+1rem))] md:bottom-auto md:w-80 md:rounded-xl"
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-border md:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <p className="font-medium">ตั้งค่าการอ่าน</p>
          <button
            type="button"
            aria-label="ปิด"
            onClick={onClose}
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded-md hover:bg-surface-2"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <Segmented label="ธีม" options={THEMES} value={settings.theme} onChange={(theme) => set({ theme })} />
        <FontStepper value={settings.font} weight={WEIGHTS[settings.weight] ?? 400} onChange={(font) => set({ font })} />
        <Segmented
          label="ความหนา"
          options={[
            ['light', 'บาง'],
            ['normal', 'ปกติ'],
          ]}
          value={settings.weight}
          onChange={(weight) => set({ weight })}
        />

        <Stepper
          label="ขนาดตัวอักษร"
          value={`${settings.size}px`}
          less="ตัวอักษรเล็กลง"
          more="ตัวอักษรใหญ่ขึ้น"
          canLess={settings.size > 15}
          canMore={settings.size < 26}
          onStep={(d) => set({ size: settings.size + d })}
        />
        <Stepper
          label="ระยะบรรทัด"
          value={Number.isInteger(settings.lineHeight) ? settings.lineHeight.toFixed(1) : String(settings.lineHeight)}
          less="ลดระยะบรรทัด"
          more="เพิ่มระยะบรรทัด"
          canLess={settings.lineHeight > LINE.min}
          canMore={settings.lineHeight < LINE.max}
          onStep={(d) => set({ lineHeight: Math.min(LINE.max, Math.max(LINE.min, round1(settings.lineHeight + d * LINE.step))) })}
        />
        <Segmented
          label="ย่อหน้า"
          options={[
            ['web', 'แบบเว็บ'],
            ['book', 'แบบหนังสือ'],
          ]}
          value={settings.paragraph}
          onChange={(paragraph) => set({ paragraph })}
        />
        <div className="hidden md:block">
          <Segmented label="ความกว้างคอลัมน์" options={WIDTHS} value={settings.width} onChange={(width) => set({ width })} />
        </div>

        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <span>แสดงต้นฉบับใต้ทุกย่อหน้า</span>
          <input
            type="checkbox"
            className="size-5 accent-[var(--color-brand)]"
            checked={settings.showSource}
            onChange={(e) => set({ showSource: e.target.checked })}
          />
        </label>

        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <span>ซ่อนแถบบนเมื่อเลื่อนลง</span>
          <input
            type="checkbox"
            className="size-5 accent-[var(--color-brand)]"
            checked={settings.autoHide}
            onChange={(e) => set({ autoHide: e.target.checked })}
          />
        </label>

        <button
          type="button"
          onClick={() => onChange(DEFAULT_READER)}
          className="min-h-11 cursor-pointer text-sm text-text-muted underline"
        >
          คืนค่าเริ่มต้น
        </button>
      </div>
    </>
  )
}

export default ReaderSettings
