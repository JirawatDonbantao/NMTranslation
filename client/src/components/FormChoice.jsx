// คำไทยเป็นแบบ แปล (ความหมาย) หรือ ทับศัพท์ (ถอดเสียง) · กดซ้ำ = ไม่ระบุ (17 ธ.ค. 2026)
import { FORM_LABEL } from '../lib/characterProfile'

export function FormChoice({ value, onChange }) {
  return (
    <div role="radiogroup" aria-label="คำไทยเป็นแบบไหน" className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-text-muted">คำไทยนี้เป็น</span>
      {Object.entries(FORM_LABEL).map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => onChange(value === key ? '' : key)}
          className={`min-h-11 cursor-pointer rounded-md border px-3 text-sm ${value === key ? 'border-translator bg-translator-soft text-text' : 'border-control text-text-muted hover:bg-surface'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
