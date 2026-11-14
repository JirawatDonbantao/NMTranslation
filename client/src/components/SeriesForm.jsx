import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Chip } from './ui'
import { inputClass } from '../lib/styles'

// แนวเรื่องที่เลือกได้ (เพิ่มเองได้) — ส่งเข้า prompt ให้ AI เลือกน้ำเสียง/คำศัพท์ให้เข้าแนว
const GENRES = [
  'แฟนตาซี',
  'ดาร์กแฟนตาซี',
  'แอคชั่น',
  'ผจญภัย',
  'สยองขวัญ',
  'ลึกลับ',
  'ระบบ/เกม',
  'ต่างโลก',
  'กำลังภายใน',
  'ไซไฟ',
  'โรแมนซ์',
  'ดราม่า',
  'ตลก',
  'ชีวิตประจำวัน',
]

// ฟอร์มข้อมูลเรื่อง (ใช้ทั้งหน้าเพิ่มเรื่องใหม่และแก้เรื่อง)
// value = { name, genres, styleNote } · onChange(ค่าใหม่ทั้งก้อน)
function SeriesForm({ value, onChange }) {
  const [custom, setCustom] = useState('')
  const set = (patch) => onChange({ ...value, ...patch })
  const toggle = (genre) =>
    set({ genres: value.genres.includes(genre) ? value.genres.filter((g) => g !== genre) : [...value.genres, genre] })
  const addCustom = () => {
    const genre = custom.trim()
    if (genre && !value.genres.includes(genre) && value.genres.length < 10) set({ genres: [...value.genres, genre] })
    setCustom('')
  }
  const options = [...GENRES, ...value.genres.filter((g) => !GENRES.includes(g))]

  return (
    <div className="space-y-5">
      <label className="block">
        <span className="mb-1 block font-medium">ชื่อเรื่อง</span>
        <input
          className={inputClass}
          value={value.name}
          onChange={(e) => set({ name: e.target.value })}
          placeholder="เช่น Shadow Slave"
          maxLength={100}
          required
        />
      </label>

      <fieldset>
        <legend className="mb-1 font-medium">แนวเรื่อง (เลือกได้หลายแนว)</legend>
        <p className="mb-2 text-sm text-text-muted">AI จะเลือกน้ำเสียงและคำศัพท์ให้เข้ากับแนวที่เลือก</p>
        <div className="flex flex-wrap gap-2">
          {options.map((genre) => (
            <Chip key={genre} selected={value.genres.includes(genre)} onClick={() => toggle(genre)}>
              {genre}
            </Chip>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <input
            className={`${inputClass} max-w-56`}
            value={custom}
            maxLength={30}
            placeholder="แนวอื่น..."
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addCustom()
              }
            }}
          />
          <button
            type="button"
            onClick={addCustom}
            disabled={!custom.trim()}
            aria-label="เพิ่มแนวเรื่อง"
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded-md border border-border disabled:opacity-40"
          >
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
      </fieldset>

      <label className="block">
        <span className="mb-1 block font-medium">
          น้ำเสียง / โน้ตสไตล์ <span className="text-sm font-normal text-text-muted">(ไม่บังคับ)</span>
        </span>
        <textarea
          className={`${inputClass} h-24`}
          value={value.styleNote}
          maxLength={1000}
          onChange={(e) => set({ styleNote: e.target.value })}
          placeholder="เช่น ตัวเอกพูดประชดประชัน ใช้ “ฉัน” · บรรยายมืดหม่น"
        />
      </label>
    </div>
  )
}

export default SeriesForm
