// ช่องกรอกของศัพท์หนึ่งคำ (ใช้ทั้งเพิ่มและแก้)
import { KIND_OPTIONS } from '../glossaryKinds'
import { inputClass } from '../lib/styles'
import { FormChoice } from './FormChoice'

const label = 'mb-1 block text-sm text-text-muted'

function TermFields({ form, onChange, withSource = false, focus = null }) {
  const set = (patch) => onChange({ ...form, ...patch })
  return (
    <div className="space-y-4">
      {withSource && (
        <label className="block">
          <span className={label}>คำต้นฉบับ</span>
          <input autoFocus={focus === 'source'} className={inputClass} lang="en" value={form.source} placeholder="เช่น Aspect" onChange={(e) => set({ source: e.target.value })} />
        </label>
      )}
      <label className="block">
        <span className={label}>คำแปล</span>
        <input autoFocus={focus === 'target'} className={inputClass} value={form.target} placeholder="เช่น แอสเปกต์" onChange={(e) => set({ target: e.target.value })} />
      </label>
      <div className="space-y-2">
        <FormChoice value={form.form ?? ''} onChange={(value) => set({ form: value })} />
        <label className="block">
          <span className={label}>อีกแบบ (เก็บไว้ดู ไม่ส่งให้ AI · ไม่บังคับ)</span>
          <div className="flex gap-2">
            <input className={inputClass} value={form.alt ?? ''} placeholder={form.form === 'transliterate' ? 'คำแปลความหมาย เช่น ไอ้พันธุ์ผสม' : 'คำทับศัพท์ เช่น มังเกรล'} onChange={(e) => set({ alt: e.target.value })} />
            {form.alt?.trim() && (
              <button
                type="button"
                title="ใช้อีกแบบแทน"
                onClick={() => set({ target: form.alt.trim(), alt: form.target, form: form.form === 'translate' ? 'transliterate' : form.form === 'transliterate' ? 'translate' : '' })}
                className="min-h-11 shrink-0 cursor-pointer rounded-md border border-control px-3 text-sm text-text hover:bg-surface"
              >
                สลับ
              </button>
            )}
          </div>
        </label>
      </div>
      <label className="block">
        <span className={label}>ประเภท</span>
        <select className={inputClass} value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
          {KIND_OPTIONS.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={label}>โน้ตถึง AI (ไม่บังคับ)</span>
        <textarea className={`${inputClass} min-h-24`} value={form.note} placeholder="เช่น ใช้เมื่อพูดถึงระดับพลัง" onChange={(e) => set({ note: e.target.value })} />
      </label>
      <label className="block">
        <span className={label}>คำที่ห้าม AI ใช้แทน (ไม่บังคับ คั่นด้วย ,)</span>
        <input className={inputClass} value={form.avoid} placeholder="คำ1, คำ2" onChange={(e) => set({ avoid: e.target.value })} />
      </label>
    </div>
  )
}

export default TermFields
