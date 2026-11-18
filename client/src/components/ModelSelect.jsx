import { inputClass } from '../lib/styles'
import { modelNote, useModels } from '../lib/models'

// เลือกโมเดลที่ใช้แปล (เฟส 3 ก้อน D) · ตัวเลือกบอกโควตาที่เหลือของแต่ละตัว
// value: '' = ค่าแรกของรายการ (firstLabel) · 'auto' = อัตโนมัติ · id โมเดล = ใช้ตัวนั้นตัวเดียว ไม่สลับเอง
// firstLabel = ข้อความของค่า '' เช่น "อัตโนมัติ (แนะนำ)" หรือ "ตามที่ตั้งไว้ในเรื่อง"
// withAuto = เพิ่มตัวเลือก "อัตโนมัติ" แยก (ใช้เมื่อ '' หมายถึง "ตามเรื่อง")
function ModelSelect({ value, onChange, firstLabel = 'อัตโนมัติ (แนะนำ)', withAuto = false, className = '', id, label }) {
  const models = useModels()
  return (
    <select id={id} aria-label={label} className={`${inputClass} ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{firstLabel}</option>
      {withAuto && <option value="auto">อัตโนมัติ (สลับโมเดลให้เอง)</option>}
      {/* ตัวที่เลือกไว้แต่ไม่อยู่ในรายการ (เช่น โหลดรายการไม่สำเร็จ) ก็ยังแสดงค่าเดิม */}
      {value && value !== 'auto' && !models.some((m) => m.id === value) && <option value={value}>{value}</option>}
      {models.map((m) => (
        <option key={m.id} value={m.id}>
          {m.label}
          {m.tier === 'lite' ? ' (รุ่นเบา)' : ''} · {modelNote(m)}
        </option>
      ))}
    </select>
  )
}

export default ModelSelect
