import { useEffect, useState } from 'react'
import { Check, ChevronDown, Minus, Plus, X } from 'lucide-react'
import { READING_FONTS, WEIGHTS, familyOf, fontOf, sizeOf } from '../lib/readingFonts'
import { DEFAULT_READER } from '../lib/prefs'
import { READING_THEMES } from '../lib/readingThemes'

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
        {options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={`inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm ${value === key ? 'border border-control bg-surface font-medium' : 'border border-transparent text-text-muted'}`}
          >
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

// พื้นหลัง: แตะเดียวเปลี่ยนทันที
function ThemeSwatches({ value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm text-text-muted">พื้นหลัง</legend>
      <div className="grid grid-cols-6 gap-1.5">
        {READING_THEMES.map((t) => {
          const on = value === t.id
          return (
            <button
              key={t.id}
              type="button"
              aria-label={`พื้นหลัง ${t.name}`}
              aria-pressed={on}
              title={t.name}
              onClick={() => onChange(t.id)}
              className="flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-md py-1 text-xs text-text-muted"
            >
              <span
                aria-hidden="true"
                className={`relative flex size-11 items-center justify-center rounded-full border text-base font-medium ${on ? 'border-brand ring-2 ring-brand ring-offset-2 ring-offset-surface' : 'border-control'}`}
                style={{ background: t.bg, color: t.text }}
              >
                ก
                {on && (
                  <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-brand text-bg">
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className={`w-full truncate text-center ${on ? 'font-medium text-text' : ''}`}>{t.name}</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

// ตัวอักษร: เห็นทุกแบบพร้อมกัน แต่ละปุ่มเขียนด้วยฟอนต์ของตัวเอง แตะเดียวเปลี่ยน
function FontChoices({ value, weight, onChange }) {
  const current = fontOf(value).id // ค่าเก่า (serif/sans) ก็ชี้ถูกปุ่ม
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm text-text-muted">ตัวอักษร</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {READING_FONTS.map((f) => {
          const on = current === f.id
          return (
            <button
              key={f.id}
              type="button"
              aria-label={`ตัวอักษร ${f.name}`}
              aria-pressed={on}
              title={f.look}
              onClick={() => onChange(f.id)}
              className={`flex min-h-12 min-w-0 cursor-pointer flex-col items-start justify-center rounded-md border px-2.5 py-1 text-left ${on ? 'border-brand bg-brand-soft' : 'border-control bg-surface hover:bg-surface-2'}`}
            >
              <span className="w-full truncate text-lg leading-snug" style={{ fontFamily: familyOf(f), fontWeight: weight }}>
                อ่านนิยาย
              </span>
              <span className={`w-full truncate text-xs ${on ? 'font-medium text-text' : 'text-text-muted'}`}>{f.name}</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

// ส่วนที่ปรับบ่อย (พื้นหลัง ตัวอักษร ขนาด) ใช้ทั้งในห้องอ่านและหน้าตั้งค่า
export function ReadingLook({ settings, onChange }) {
  const set = (patch) => onChange({ ...settings, ...patch })
  return (
    <div className="space-y-4">
      <ThemeSwatches value={settings.theme} onChange={(theme) => set({ theme })} />
      <FontChoices value={settings.font} weight={WEIGHTS[settings.weight] ?? 400} onChange={(font) => set({ font })} />
      <Stepper
        label="ขนาดตัวอักษร"
        value={`${settings.size}px`}
        less="ตัวอักษรเล็กลง"
        more="ตัวอักษรใหญ่ขึ้น"
        canLess={settings.size > 15}
        canMore={settings.size < 26}
        onStep={(d) => set({ size: settings.size + d })}
      />
    </div>
  )
}

// ส่วนที่ปรับนานๆ ครั้ง (พับไว้ใต้ "ตั้งค่าเพิ่ม")
export function ReadingMore({ settings, onChange }) {
  const set = (patch) => onChange({ ...settings, ...patch })
  return (
    <div className="space-y-4">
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

      <button type="button" onClick={() => onChange(DEFAULT_READER)} className="min-h-11 cursor-pointer text-sm text-text-muted underline">
        คืนค่าเริ่มต้น
      </button>
    </div>
  )
}

// ตัวอย่างข้อความ: เห็นผลทันทีในหน้าตั้งค่า
export function ReadingPreview({ settings }) {
  const theme = READING_THEMES.find((t) => t.id === settings.theme) ?? READING_THEMES[1]
  const font = fontOf(settings.font)
  return (
    <p
      lang="th"
      className="rounded-lg border border-border px-4 py-3"
      style={{
        background: theme.bg,
        color: theme.text,
        fontFamily: familyOf(font),
        fontWeight: WEIGHTS[settings.weight] ?? 400,
        fontSize: `${sizeOf(font, settings.size)}px`,
        lineHeight: settings.lineHeight,
      }}
    >
      ลมเย็นพัดผ่านยอดไม้ เขาเงยหน้ามองฟ้าที่เริ่มสว่าง แล้วก้าวเดินต่อไปอย่างช้าๆ
    </p>
  )
}

// 04 ตั้งค่าการอ่าน (ปุ่ม Aa): มือถือ = แผ่นเลื่อนจากขอบล่าง · คอม = กล่องลอยมุมขวาบน
// ที่ปรับบ่อยอยู่บนสุด แตะแล้วเห็นผลทันทีโดยไม่ปิดแผง · ที่เหลือพับไว้
function ReaderSettings({ settings, onChange, onClose }) {
  const [more, setMore] = useState(false)
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30 md:bg-transparent" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="ตั้งค่าการอ่าน"
        className="fixed inset-x-0 bottom-0 z-40 max-h-[85dvh] space-y-4 overflow-y-auto rounded-t-xl border border-control bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] font-ui text-text shadow-xl md:inset-x-auto md:top-16 md:right-[max(1rem,calc((100vw-64rem)/2+1rem))] md:bottom-auto md:w-[22rem] md:rounded-xl"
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
        <ReadingLook settings={settings} onChange={onChange} />
        <button
          type="button"
          aria-expanded={more}
          onClick={() => setMore(!more)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-md border-t border-border pt-2 text-sm text-text-muted"
        >
          ตั้งค่าเพิ่ม (ระยะบรรทัด ย่อหน้า ต้นฉบับ)
          <ChevronDown size={18} aria-hidden="true" className={more ? 'rotate-180' : ''} />
        </button>
        {more && <ReadingMore settings={settings} onChange={onChange} />}
      </div>
    </>
  )
}

export default ReaderSettings
