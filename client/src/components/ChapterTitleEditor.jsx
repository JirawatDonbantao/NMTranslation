// ฟอร์มแก้ชื่อตอน: เลขบท + ชื่อต้นฉบับ + ชื่อไทย → server ประกอบเป็น "Chapter N: …" / "บทที่ N: …" ให้
// เลขบทเว้นว่าง = ตอนนำ (ไม่มีเลข) · ชื่อไทยเว้นว่าง = ใช้ชื่อจากคำแปล
import { useState } from 'react'
import { apiRequest } from '../api'
import { Button } from './ui'
import { inputClass } from '../lib/styles'

function ChapterTitleEditor({ chapter, onSaved, onCancel }) {
  const [number, setNumber] = useState(chapter.number > 0 ? String(chapter.number) : '')
  const [name, setName] = useState(chapter.name ?? '')
  const [nameTh, setNameTh] = useState(chapter.titleCustom || chapter.nameTh ? (chapter.nameTh ?? '') : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const n = number.trim() ? Number(number) : null
  const preview = (prefix, label) => (n > 0 ? `${prefix} ${n}${label ? `: ${label}` : ''}` : label)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = { number: n, name: name.trim() }
      // ส่งชื่อไทยเฉพาะเมื่อผู้ใช้เปลี่ยน (ไม่งั้นชื่อจากคำแปลจะกลายเป็น "ตั้งเอง")
      if (nameTh.trim() !== (chapter.nameTh ?? '') || (chapter.titleCustom && !nameTh.trim())) body.nameTh = nameTh.trim()
      const saved = await apiRequest(`/chapters/${chapter.id}`, { method: 'PUT', body })
      onSaved(saved)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 rounded-lg border border-translator/40 bg-surface p-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-[6rem_1fr]">
        <label className="space-y-1">
          <span className="block font-medium">เลขบท</span>
          <input
            className={inputClass}
            inputMode="numeric"
            value={number}
            onChange={(e) => setNumber(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="ตอนนำ"
            aria-describedby={`number-help-${chapter.id}`}
          />
        </label>
        <label className="space-y-1">
          <span className="block font-medium">ชื่อต้นฉบับ</span>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="block font-medium">ชื่อไทย</span>
        <input
          className={inputClass}
          value={nameTh}
          onChange={(e) => setNameTh(e.target.value)}
          maxLength={200}
          placeholder="เว้นว่าง = ใช้ชื่อจากคำแปล"
        />
      </label>
      <p id={`number-help-${chapter.id}`} className="text-xs text-text-muted">
        จะแสดงเป็น “{preview('บทที่', nameTh.trim() || chapter.nameTh) || '—'}” · “{preview('Chapter', name.trim()) || '—'}” · เลขบทเว้นว่าง = ตอนนำ
        (ไม่มีเลข)
      </p>
      {error && <p className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="translator" size="sm" disabled={busy || (n === null && !name.trim())}>
          บันทึก
        </Button>
        <Button size="sm" onClick={onCancel} disabled={busy}>
          ยกเลิก
        </Button>
      </div>
    </form>
  )
}

export default ChapterTitleEditor
