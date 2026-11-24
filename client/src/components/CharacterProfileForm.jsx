import { useState } from 'react'
import { useConfirm } from '../lib/useConfirm'
import { NAME_TYPES, WORLD_LABEL, groupLabels } from '../lib/characterProfile'

// เฟส 3.8 A: ข้อมูลตัวละครแบบมีช่อง → AI ได้ "ตารางสรรพนาม" ใน prompt แทนโน้ตอิสระ
// special เก็บเป็น [{ to, use }] · ในฟอร์มพิมพ์บรรทัดละคู่ "ผู้ฟัง = สรรพนาม"
const field = 'min-h-11 w-full rounded-md border border-control bg-bg px-3 py-1.5 text-base text-text focus:border-translator'

const toLines = (special) => (special ?? []).map((s) => `${s.to} = ${s.use}`).join('\n')
const fromLines = (text) =>
  text
    .split('\n')
    .map((line) => line.split(/\s*[=:]\s*/))
    .filter(([to, use]) => to?.trim() && use?.trim())
    .map(([to, ...rest]) => ({ to: to.trim(), use: rest.join(' ').trim() }))

// entries = ศัพท์ทั้งเรื่อง (ใช้แนะนำชื่อเรียกอื่น)
// onDirty = เริ่มแก้แล้ว (ให้หน้าที่ครอบถามก่อนปิด)
function CharacterProfileForm({ entry, entries = [], onSave, onCancel, onDirty }) {
  const p = entry.profile ?? {}
  const [form, setForm] = useState({
    gender: p.gender ?? '',
    world: p.world ?? '',
    role: p.role ?? '',
    self: p.self ?? '',
    others: p.others ?? '',
    special: toLines(p.special),
    firstChapter: p.firstChapter ?? '',
    nameType: p.nameType ?? '',
    aliases: p.aliases ?? [],
    groups: p.groups ?? [],
    newGroup: '',
  })
  const setAlias = (i, patch) => set({ aliases: form.aliases.map((a, k) => (k === i ? { ...a, ...patch } : a)) })
  const listId = `names-${entry.id}`
  const groupListId = `groups-${entry.id}`
  const groupEntries = entries.filter((e) => e.kind === 'group')
  const addGroup = () => form.newGroup.trim() && set({ groups: [...form.groups, form.newGroup.trim()], newGroup: '' })
  const names = entries.filter((e) => e.kind === 'character' && e.id !== entry.id)
  const [busy, setBusy] = useState(false)
  const [dialog, confirm] = useConfirm()
  const remove = async () => {
    const ok = await confirm({
      title: `ลบข้อมูลตัวละครของ ${entry.target}?`,
      lines: [
        'เพศ โลก บทบาท และสรรพนามหายถาวร กู้คืนไม่ได้',
        p.aliases?.length && `ชื่อที่ผูกไว้ (${p.aliases.map((a) => a.name).join(', ')}) จะแยกเป็นคนละคน`,
        'ชื่อและคำแปลในคลังศัพท์ยังอยู่ · ไม่ใช้คำขอ',
      ],
      confirmLabel: 'ลบข้อมูลตัวละคร',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (ok) save(true)
  }
  const set = (patch) => {
    onDirty?.()
    setForm((f) => ({ ...f, ...patch }))
  }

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
                nameType: form.nameType,
                aliases: form.aliases.filter((a) => a.name.trim()),
                groups: [...form.groups, form.newGroup].map((g) => g.trim()).filter(Boolean),
                notSame: p.notSame,
                noSuggest: p.noSuggest, // ผู้ใช้เคยทิ้งข้อเสนอแล้ว ไม่ต้องเสนออีก
              },
            }
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 text-sm">
      {dialog}
      <p className="font-medium">
        {entry.target} ({entry.source})
        <span className="block font-normal text-text-muted">AI ใช้ตารางสรรพนามนี้ทุกครั้งที่ตัวละครนี้อยู่ในบท · เห็นเฉพาะโหมดนักแปล</span>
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
          <span className="mb-1 block text-text-muted">ปรากฏตัวครั้งแรกบทที่ (อยู่ในฉากจริง)</span>
          <input
            className={field}
            type="number"
            min="0"
            value={form.firstChapter}
            onChange={(e) => set({ firstChapter: e.target.value })}
          />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-text-muted">ตระกูล/สังกัด (ชื่อในต้นฉบับ) · คำแปลดึงจากคลังศัพท์</legend>
        {groupLabels({ groups: form.groups }, entries).map((g, i) => (
          <div key={g.name} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 break-words">{g.label}</span>
            <button type="button" aria-label={`เอา ${g.name} ออก`} className="min-h-11 cursor-pointer rounded px-3 text-danger hover:bg-surface-2" onClick={() => set({ groups: form.groups.filter((_, k) => k !== i) })}>
              เอาออก
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <input
            className={`${field} min-w-40 flex-1`}
            list={groupListId}
            value={form.newGroup}
            aria-label="เพิ่มตระกูล/สังกัด"
            placeholder={groupEntries[0] ? `เช่น ${groupEntries[0].source}` : 'เช่น Han Li'}
            onChange={(e) => set({ newGroup: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addGroup())}
          />
          <button type="button" disabled={!form.newGroup.trim()} className="min-h-11 cursor-pointer rounded-md border border-control bg-bg px-3 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40" onClick={addGroup}>
            + เพิ่มสังกัด
          </button>
        </div>
        <datalist id={groupListId}>
          {groupEntries.map((e) => (
            <option key={e.id} value={e.source}>
              {e.target}
            </option>
          ))}
        </datalist>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-text-muted">ชื่อของคนนี้ (ชื่อในต้นฉบับ) · ทุกชื่อใช้สรรพนามชุดเดียวกัน ต้นฉบับเขียนชื่อไหน AI แปลชื่อนั้น</legend>
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 font-medium">{entry.source} (ชื่อหลัก)</span>
          <TypeSelect label={`ชนิดของ ${entry.source}`} value={form.nameType} onChange={(nameType) => set({ nameType })} />
        </div>
        {form.aliases.map((a, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              className={`${field} min-w-40 flex-1`}
              list={listId}
              value={a.name}
              aria-label={`ชื่อเรียกอื่น ${i + 1}`}
              placeholder="เช่น Sunless"
              onChange={(e) => setAlias(i, { name: e.target.value })}
            />
            <TypeSelect label={`ชนิดของ ${a.name || `ชื่อที่ ${i + 1}`}`} value={a.type ?? ''} onChange={(type) => setAlias(i, { type })} />
            <button type="button" className="min-h-11 cursor-pointer rounded px-3 text-danger hover:bg-surface-2" onClick={() => set({ aliases: form.aliases.filter((_, k) => k !== i) })}>
              เอาออก
            </button>
          </div>
        ))}
        <datalist id={listId}>
          {names.map((e) => (
            <option key={e.id} value={e.source}>
              {e.target}
            </option>
          ))}
        </datalist>
        <button type="button" className="min-h-11 cursor-pointer rounded-md border border-control bg-bg px-3 hover:bg-surface-2" onClick={() => set({ aliases: [...form.aliases, { name: '', type: '' }] })}>
          + เพิ่มชื่อ
        </button>
      </fieldset>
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
          <button type="button" disabled={busy} onClick={remove} className="ml-auto min-h-11 cursor-pointer rounded-md px-3 py-1.5 text-danger hover:bg-surface-2">
            ลบข้อมูลตัวละคร
          </button>
        )}
      </div>
    </div>
  )
}

function TypeSelect({ label, value, onChange }) {
  return (
    <select aria-label={label} className={`${field} max-w-44`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">ไม่ระบุชนิด</option>
      {NAME_TYPES.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  )
}

export default CharacterProfileForm
