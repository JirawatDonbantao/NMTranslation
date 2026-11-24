import { useState } from 'react'
import { ImagePlus, Plus, Trash2 } from 'lucide-react'
import { Chip, Cover } from './ui'
import { inputClass } from '../lib/styles'
import { coverUrl, resizeCover } from '../lib/cover'
import ModelSelect from './ModelSelect'
import PronounRule from './PronounRule'
import { RIGHTS } from '../lib/rights'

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
// value = { name, genres, styleNote, synopsis, cover? } · onChange(ค่าใหม่ทั้งก้อน)
// cover: undefined = ไม่เปลี่ยน, data URL = รูปใหม่, 'remove' = เอารูปออก · series = เรื่องเดิม (ไว้แสดงรูปปกเดิม)
function SeriesForm({ value, onChange, series }) {
  const [custom, setCustom] = useState('')
  const [coverError, setCoverError] = useState('')
  const set = (patch) => onChange({ ...value, ...patch })
  const toggle = (genre) =>
    set({ genres: value.genres.includes(genre) ? value.genres.filter((g) => g !== genre) : [...value.genres, genre] })
  const addCustom = () => {
    const genre = custom.trim()
    if (genre && !value.genres.includes(genre) && value.genres.length < 10) set({ genres: [...value.genres, genre] })
    setCustom('')
  }
  const options = [...GENRES, ...value.genres.filter((g) => !GENRES.includes(g))]
  const preview = value.cover === 'remove' ? null : value.cover || coverUrl(series)
  const pickCover = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCoverError('')
    try {
      set({ cover: await resizeCover(file) })
    } catch (err) {
      setCoverError(err.message)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        <Cover series={{ id: series?.id ?? 0, name: value.name }} src={preview} className="w-20 text-2xl" />
        <div className="min-w-0 space-y-2">
          <span className="block font-medium">
            รูปปก <span className="text-sm font-normal text-text-muted">(ไม่บังคับ)</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-2 rounded-md border border-control bg-surface px-3 text-sm hover:bg-surface-2 focus-within:outline-2">
              <ImagePlus size={16} aria-hidden="true" />
              {preview ? 'เปลี่ยนรูป' : 'เลือกรูป'}
              <input type="file" accept="image/*" className="sr-only" onChange={pickCover} />
            </label>
            {preview && (
              <button
                type="button"
                onClick={() => set({ cover: series?.coverVersion ? 'remove' : undefined })}
                className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm text-danger hover:bg-danger-soft"
              >
                <Trash2 size={16} aria-hidden="true" /> เอารูปออก
              </button>
            )}
          </div>
          <p className="text-sm text-text-muted">ระบบย่อรูปให้เป็นแนวตั้ง 3:4 เอง</p>
          {coverError && <p className="text-sm text-danger">{coverError}</p>}
        </div>
      </div>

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
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded-md border border-control disabled:opacity-40"
          >
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
      </fieldset>

      <label className="block">
        <span className="mb-1 block font-medium">
          เรื่องย่อ <span className="text-sm font-normal text-text-muted">(ไม่บังคับ · ไว้อ่านเอง ไม่ส่งให้ AI)</span>
        </span>
        <textarea
          className={`${inputClass} h-32`}
          value={value.synopsis ?? ''}
          maxLength={3000}
          onChange={(e) => set({ synopsis: e.target.value })}
          placeholder="เรื่องย่อหรือคำโปรย"
        />
      </label>

      <label className="block">
        <span className="mb-1 block font-medium">
          สไตล์การเขียน <span className="text-sm font-normal text-text-muted">(ไม่บังคับ)</span>
        </span>
        <span className="mb-1 block text-sm text-text-muted">
          บอก AI ว่าเรื่องนี้เขียนแบบไหน: การบรรยาย บรรยากาศ จังหวะประโยค ระดับภาษา อารมณ์ขัน
        </span>
        <textarea
          className={`${inputClass} h-24`}
          value={value.styleNote}
          maxLength={1000}
          onChange={(e) => set({ styleNote: e.target.value })}
          placeholder="เช่น เล่าบุคคลที่สามตามตัวเอก ประชดแห้งๆ · บรรยากาศมืดหม่น กดดัน · ฉากต่อสู้ประโยคสั้น กระชับ · ภาษาแฟนตาซี ไม่ใช้ศัพท์วัยรุ่น"
        />
      </label>

      <PronounRule value={value.pronounRule} onChange={(pronounRule) => set({ pronounRule })} />

      <div>
        <label htmlFor="series-model" className="mb-1 block font-medium">
          โมเดลที่ใช้แปล
        </label>
        <span className="mb-1 block text-sm text-text-muted">
          อัตโนมัติ = ตัวหลักหมด/ไม่ว่าง/ไม่ยอมแปล ระบบสลับไปตัวถัดไปเอง · เลือกตัวเดียว = ใช้ตัวนั้นเสมอ ถ้าใช้ไม่ได้จะถามก่อน ไม่สลับเอง
        </span>
        <ModelSelect id="series-model" value={value.modelPref ?? ''} onChange={(modelPref) => set({ modelPref })} />
      </div>

      <div>
        <label htmlFor="series-rights" className="mb-1 block font-medium">
          สิทธิ์ของเรื่องนี้
        </label>
        <span className="mb-1 block text-sm text-text-muted">
          {RIGHTS.find((r) => r.value === (value.rights ?? 'private'))?.hint}
        </span>
        <select
          id="series-rights"
          className={inputClass}
          value={value.rights ?? 'private'}
          onChange={(e) => set({ rights: e.target.value })}
        >
          {RIGHTS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

export default SeriesForm
