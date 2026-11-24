// ช่องกรอกของศัพท์หนึ่งคำ (ใช้ทั้งเพิ่มและแก้)
import { KIND_OPTIONS } from '../glossaryKinds'
import { inputClass } from '../lib/styles'

const label = 'mb-1 block text-sm text-text-muted'

function TermFields({ form, onChange, withSource = false, autoFocus = false }) {
  const set = (patch) => onChange({ ...form, ...patch })
  return (
    <div className="space-y-4">
      {withSource && (
        <label className="block">
          <span className={label}>คำต้นฉบับ</span>
          <input autoFocus={autoFocus} className={inputClass} lang="en" value={form.source} placeholder="เช่น Aspect" onChange={(e) => set({ source: e.target.value })} />
        </label>
      )}
      <label className="block">
        <span className={label}>คำแปล</span>
        <input autoFocus={autoFocus && !withSource} className={inputClass} value={form.target} placeholder="เช่น แอสเปกต์" onChange={(e) => set({ target: e.target.value })} />
      </label>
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
