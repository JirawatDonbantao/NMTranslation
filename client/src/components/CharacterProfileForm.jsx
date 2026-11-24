import { useState } from 'react'
import { WORLD_LABEL } from '../lib/characterProfile'

// เฟส 3.8 A: ข้อมูลตัวละครแบบมีช่อง → AI ได้ "ตารางสรรพนาม" ใน prompt แทนโน้ตอิสระ
// special เก็บเป็น [{ to, use }] · ในฟอร์มพิมพ์บรรทัดละคู่ "ผู้ฟัง = สรรพนาม"
const field = 'min-h-11 w-full rounded border border-control bg-bg px-2 py-1.5 text-sm text-text focus:border-translator'

const toLines = (special) => (special ?? []).map((s) => `${s.to} = ${s.use}`).join('\n')
const fromLines = (text) =>
  text
    .split('\n')
    .map((line) => line.split(/\s*[=:]\s*/))
    .filter(([to, use]) => to?.trim() && use?.trim())
    .map(([to, ...rest]) => ({ to: to.trim(), use: rest.join(' ').trim() }))

// entries = ศัพท์ทั้งเรื่อง (ใช้แนะนำชื่อเรียกอื่น)
function CharacterProfileForm({ entry, entries = [], onSave, onCancel }) {
  const p = entry.profile ?? {}
  const [form, setForm] = useState({
    gender: p.gender ?? '',
    world: p.world ?? '',
    role: p.role ?? '',
    self: p.self ?? '',
    others: p.others ?? '',
    special: toLines(p.special),
    firstChapter: p.firstChapter ?? '',
    aliases: (p.aliases ?? []).join(', '),
  })
  const names = entries.filter((e) => e.kind === 'character' && e.id !== entry.id)
  const [busy, setBusy] = useState(false)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  const save = async (clear = false) => {
    setBusy(true)
    try {
      const firstChapter = form.firstChapter === '' ? null : Number(form.firstChapter)
      await onSave(
        entry.id,
        clear
          ? { profile: null }
          : {
              profile: {
                gender: form.gender,
                world: form.world,
                role: form.role,
                self: form.self,
                others: form.others,
                special: fromLines(form.special),
                firstChapter: Number.isInteger(firstChapter) ? firstChapter : null,
                aliases: form.aliases.split(',').map((a) => a.trim()).filter(Boolean),
                noSuggest: p.noSuggest, // ผู้ใช้เคยทิ้งข้อเสนอแล้ว ไม่ต้องเสนออีก
              },
            }
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-md border border-translator/40 bg-translator-soft p-3 text-sm">
      <p className="font-medium">
        ข้อมูลตัวละคร: {entry.target} ({entry.source})
        <span className="ml-2 font-normal text-text-muted">AI ใช้ตารางสรรพนามนี้ทุกครั้งที่ตัวละครนี้อยู่ในบท · เห็นเฉพาะโหมดนักแปล</span>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-text-muted">เพศ</span>
          <select className={field} value={form.gender} onChange={(e) => set({ gender: e.target.value })}>
            <option value="">ไม่ระบุ</option>
            <option value="male">ชาย</option>
            <option value="female">หญิง</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-text-muted">มาจากโลกไหน (เลือกสรรพนามตามโลก)</span>
          <select className={field} value={form.world} onChange={(e) => set({ world: e.target.value })}>
            <option value="">ไม่ระบุ</option>
            <option value="modern">{WORLD_LABEL.modern}</option>
            <option value="ancient">{WORLD_LABEL.ancient}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-text-muted">แทนตัวเองว่า</span>
          <input className={field} value={form.self} placeholder="เช่น ข้า / ฉัน / ผม" onChange={(e) => set({ self: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-text-muted">เรียกคนอื่นทั่วไปว่า</span>
          <input className={field} value={form.others} placeholder="เช่น เจ้า/พวกเจ้า · นาย/แก" onChange={(e) => set({ others: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-text-muted">บทบาท/ลักษณะ (สั้นๆ)</span>
          <input className={field} value={form.role} placeholder="เช่น ทหารหนุ่ม สุภาพ" onChange={(e) => set({ role: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-text-muted">ปรากฏครั้งแรกบทที่</span>
          <input
            className={field}
            type="number"
            min="0"
            value={form.firstChapter}
            onChange={(e) => set({ firstChapter: e.target.value })}
          />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-text-muted">ชื่อเรียกอื่นของคนเดียวกัน (ชื่อในต้นฉบับ คั่นด้วย ,) · บทที่มีแต่ชื่อนี้จะได้สรรพนามชุดเดียวกัน</span>
        <input className={field} value={form.aliases} placeholder={names[0] ? `เช่น ${names[0].source}` : 'เช่น Sunless, Lost from Light'} onChange={(e) => set({ aliases: e.target.value })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-text-muted">พูดกับบางคนต่างออกไป (บรรทัดละคู่ “ผู้ฟัง = สรรพนาม”)</span>
        <textarea
          className={`${field} h-20`}
          value={form.special}
          placeholder={'ตำรวจ = ผม/ครับ\nทหาร = ท่าน/ขอรับ'}
          onChange={(e) => set({ special: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => save(false)}
          className="min-h-11 cursor-pointer rounded-md bg-translator px-3 py-1.5 text-bg disabled:opacity-50"
        >
          บันทึกข้อมูลตัวละคร
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className="min-h-11 cursor-pointer rounded-md px-3 py-1.5 text-text-muted hover:bg-surface-2">
          ยกเลิก
        </button>
        {entry.profile && (
          <button type="button" disabled={busy} onClick={() => save(true)} className="ml-auto min-h-11 cursor-pointer rounded-md px-3 py-1.5 text-danger hover:bg-surface-2">
            ลบข้อมูลตัวละคร
          </button>
        )}
      </div>
    </div>
  )
}

export default CharacterProfileForm
