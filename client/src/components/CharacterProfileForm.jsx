import { useState } from 'react'
import { ChevronDown, Plus, Trash2, X } from 'lucide-react'
import { useConfirm } from '../lib/useConfirm'
import { FORM_LABEL, NAME_TYPES, NAME_TYPE_LABEL, WORLD_LABEL, aliasThai, clashingTerm, groupLabels } from '../lib/characterProfile'
import { FormChoice } from './FormChoice'
import { Button } from './ui'

// ข้อมูลตัวละคร (AI ใช้ตอนแปล) · เห็นก่อน = สิ่งที่ใช้ทุกบท (สรรพนาม เพศ โลก) · ที่เหลือพับไว้ บอกสรุปบนหัวแถว กดเปิดทีละเรื่อง
const base = 'min-h-11 rounded-md border border-control bg-bg px-3 py-1.5 text-base text-text focus:border-translator'
const field = `${base} w-full`
const label = 'mb-1 block text-sm text-text-muted'

const chapterFrom = (value) => (Number(value) > 0 ? Number(value) : null)

// entries = ศัพท์ทั้งเรื่อง (ใช้แนะนำชื่อเรียกอื่น)
// draft/onDraft = ที่พิมพ์ค้างไว้ (หน้าที่ครอบเก็บให้ ปิดแผ่นหรือไปหน้าอื่นแล้วกลับมายังอยู่)
function CharacterProfileForm({ entry, entries = [], draft, onDraft, onSave, onCancel }) {
  const p = entry.profile ?? {}
  const [form, setForm] = useState(
    () =>
      draft?.form ?? {
        gender: p.gender ?? '',
        world: p.world ?? '',
        role: p.role ?? '',
        self: p.self ?? '',
        others: p.others ?? '',
        special: p.special ?? [],
        firstChapter: p.firstChapter ?? '',
        nameType: p.nameType ?? '',
        aliases: p.aliases ?? [],
        groups: p.groups ?? [],
        groupFrom: p.groupFrom ?? {},
        newGroup: '',
      }
  )
  const [open, setOpen] = useState(null) // หัวข้อที่กางอยู่ (ทีละหัวข้อ)
  const [openAlias, setOpenAlias] = useState(null)
  const [openGroup, setOpenGroup] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dialog, confirm] = useConfirm()

  const set = (patch) => {
    const next = { ...form, ...patch }
    setForm(next)
    onDraft?.({ form: next, dirty: true })
  }
  const setAt = (key, i, patch) => set({ [key]: form[key].map((item, k) => (k === i ? { ...item, ...patch } : item)) })
  const removeAt = (key, i) => set({ [key]: form[key].filter((_, k) => k !== i) })
  const toggle = (key) => setOpen(open === key ? null : key)

  const listId = `names-${entry.id}`
  const groupListId = `groups-${entry.id}`
  const names = entries.filter((e) => e.kind === 'character' && e.id !== entry.id)
  const groupEntries = entries.filter((e) => e.kind === 'group')
  const addGroup = () => form.newGroup.trim() && set({ groups: [...form.groups, form.newGroup.trim()], newGroup: '' })
  const halfPairs = form.special.some((s) => Boolean(s.to.trim()) !== Boolean(s.use.trim()))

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
                special: form.special.filter((s) => s.to.trim() && s.use.trim()),
                firstChapter: Number.isInteger(firstChapter) ? firstChapter : null,
                nameType: form.nameType,
                aliases: form.aliases.filter((a) => a.name.trim()).map((a) => ({ ...a, target: a.target?.trim() ?? '', from: chapterFrom(a.from) })),
                groups: [...form.groups, form.newGroup].map((g) => g.trim()).filter(Boolean),
                groupFrom: Object.fromEntries(Object.entries(form.groupFrom).map(([g, n]) => [g, chapterFrom(n)])),
                suggested: p.suggested, // ข้อเสนอที่ยังไม่ได้ตอบ ต้องไม่หายเพราะแก้ช่องอื่น
                notSame: p.notSame,
                noSuggest: p.noSuggest, // ผู้ใช้เคยทิ้งข้อเสนอแล้ว ไม่ต้องเสนออีก
                form: p.form, // แปล/ทับศัพท์ของชื่อหลัก (แก้ที่การ์ดศัพท์)
                alt: p.alt,
              },
              profileBase: entry.profile ?? {}, // server แก้เฉพาะช่องที่เปลี่ยน (เปิดฟอร์มค้างไว้แล้ว AI เพิ่มข้อมูล ไม่ถูกทับ)
            }
      )
    } finally {
      setBusy(false)
    }
  }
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

  // สรุปบนหัวแถว: รู้ว่ามีอะไรโดยไม่ต้องกาง
  const namesSummary = form.aliases.map((a) => a.name.trim()).filter(Boolean).join(', ')
  const groups = groupLabels({ groups: form.groups }, entries)
  const aboutSummary = [form.role.trim(), form.firstChapter !== '' && `เริ่มบทที่ ${form.firstChapter}`].filter(Boolean).join(', ')

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !halfPairs) save()
      }}
    >
      {dialog}
      <div>
        <p className="font-reading text-2xl leading-snug font-semibold break-words">{entry.target}</p>
        <p lang="en" className="text-sm text-text-muted">
          {entry.source}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className={label}>แทนตัวเองว่า</span>
          <input className={field} value={form.self} placeholder="เช่น ฉัน" onChange={(e) => set({ self: e.target.value })} />
        </label>
        <label className="block">
          <span className={label}>เรียกคนอื่นว่า</span>
          <input className={field} value={form.others} placeholder="เช่น นาย/แก" onChange={(e) => set({ others: e.target.value })} />
        </label>
      </div>
      <Choice
        label="เพศ"
        value={form.gender}
        onChange={(gender) => set({ gender })}
        options={[
          ['male', 'ชาย'],
          ['female', 'หญิง'],
          ['', 'ไม่ระบุ'],
        ]}
      />
      <Choice
        label="มาจากโลกไหน"
        value={form.world}
        onChange={(world) => set({ world })}
        options={[
          ['modern', 'ปัจจุบัน', WORLD_LABEL.modern],
          ['ancient', 'โบราณ', WORLD_LABEL.ancient],
          ['', 'ไม่ระบุ'],
        ]}
      />

      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        <Section title="พูดกับบางคนต่างออกไป" summary={form.special.map((s) => s.to.trim()).filter(Boolean).join(', ')} open={open === 'special'} onToggle={() => toggle('special')}>
          {form.special.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <input className={`${base} min-w-0 flex-1`} aria-label={`ผู้ฟังที่ ${i + 1}`} placeholder="พูดกับ เช่น ตำรวจ" value={s.to} onChange={(e) => setAt('special', i, { to: e.target.value })} />
              <input className={`${base} min-w-0 flex-1`} aria-label={`สรรพนามกับผู้ฟังที่ ${i + 1}`} placeholder="ใช้ เช่น ผม/ครับ" value={s.use} onChange={(e) => setAt('special', i, { use: e.target.value })} />
              <RemoveButton label={`เอา ${s.to || `แถวที่ ${i + 1}`} ออก`} onClick={() => removeAt('special', i)} />
            </div>
          ))}
          {halfPairs && <p className="text-sm text-danger">ใส่ให้ครบทั้งสองช่อง หรือเอาแถวนั้นออก</p>}
          <AddButton onClick={() => set({ special: [...form.special, { to: '', use: '' }] })}>เพิ่มคน</AddButton>
        </Section>

        <Section title="ชื่ออื่นของคนนี้" summary={namesSummary} open={open === 'names'} onToggle={() => toggle('names')}>
          <p className="text-sm text-text-muted">ทุกชื่อใช้สรรพนามชุดเดียวกัน ต้นฉบับเขียนชื่อไหน AI แปลชื่อนั้น</p>
          <div className="flex items-center gap-2">
            <span lang="en" className="min-w-0 flex-1 break-words">
              {entry.source} <span className="text-sm text-text-muted">ชื่อหลัก</span>
            </span>
            <TypeSelect label={`ชนิดของ ${entry.source}`} value={form.nameType} onChange={(nameType) => set({ nameType })} />
          </div>
          <ul className="space-y-1">
            {form.aliases.map((a, i) => (
              <Item
                key={i}
                open={openAlias === i}
                onToggle={() => setOpenAlias(openAlias === i ? null : i)}
                title={a.name.trim() || 'ชื่อใหม่'}
                note={[aliasThai(a, entries) && `${aliasThai(a, entries)}${a.target && a.form ? ` (${FORM_LABEL[a.form]})` : ''}`, NAME_TYPE_LABEL[a.type], chapterFrom(a.from) && `ตั้งแต่บท ${a.from}`].filter(Boolean).join(', ')}
              >
                <label className="block">
                  <span className={label}>ชื่อในต้นฉบับ</span>
                  <input autoFocus={!a.name} className={field} lang="en" list={listId} value={a.name} placeholder="เช่น Sunless" onChange={(e) => setAt('aliases', i, { name: e.target.value })} />
                </label>
                <AliasThai alias={a} entries={entries} onChange={(patch) => setAt('aliases', i, patch)} />
                <div className="flex flex-wrap items-end gap-3">
                  <TypeSelect label="ชนิดของชื่อ" value={a.type ?? ''} onChange={(type) => setAt('aliases', i, { type })} />
                  <FromChapter name={a.name || `ชื่อที่ ${i + 1}`} value={a.from} onChange={(from) => setAt('aliases', i, { from })} />
                  <RemoveButton
                    label={`เอา ${a.name || 'ชื่อนี้'} ออก`}
                    onClick={() => {
                      setOpenAlias(null)
                      removeAt('aliases', i)
                    }}
                  />
                </div>
              </Item>
            ))}
          </ul>
          <AddButton
            onClick={() => {
              setOpenAlias(form.aliases.length)
              set({ aliases: [...form.aliases, { name: '', type: '' }] })
            }}
          >
            เพิ่มชื่อ
          </AddButton>
          <datalist id={listId}>
            {names.map((e) => (
              <option key={e.id} value={e.source}>
                {e.target}
              </option>
            ))}
          </datalist>
        </Section>

        <Section title="ตระกูล/สังกัด" summary={groups.map((g) => g.label).join(', ')} open={open === 'groups'} onToggle={() => toggle('groups')}>
          <ul className="space-y-1">
            {groups.map((g, i) => (
              <Item
                key={g.name}
                open={openGroup === g.name}
                onToggle={() => setOpenGroup(openGroup === g.name ? null : g.name)}
                title={g.label}
                note={chapterFrom(form.groupFrom[g.name.toLowerCase()]) ? `ตั้งแต่บท ${form.groupFrom[g.name.toLowerCase()]}` : ''}
              >
                <div className="flex flex-wrap items-end gap-3">
                  <FromChapter
                    name={g.name}
                    value={form.groupFrom[g.name.toLowerCase()]}
                    onChange={(n) => set({ groupFrom: { ...form.groupFrom, [g.name.toLowerCase()]: n } })}
                  />
                  <RemoveButton label={`เอา ${g.name} ออก`} onClick={() => removeAt('groups', i)} />
                </div>
              </Item>
            ))}
          </ul>
          <div className="flex gap-2">
            <input
              className={`${base} min-w-0 flex-1`}
              lang="en"
              list={groupListId}
              value={form.newGroup}
              aria-label="เพิ่มตระกูล/สังกัด"
              placeholder={groupEntries[0] ? `เช่น ${groupEntries[0].source}` : 'เช่น Han Li'}
              onChange={(e) => set({ newGroup: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                addGroup()
              }}
            />
            <Button disabled={!form.newGroup.trim()} onClick={addGroup}>
              เพิ่ม
            </Button>
          </div>
          <datalist id={groupListId}>
            {groupEntries.map((e) => (
              <option key={e.id} value={e.source}>
                {e.target}
              </option>
            ))}
          </datalist>
        </Section>

        <Section title="บทบาทและบทแรก" summary={aboutSummary} open={open === 'about'} onToggle={() => toggle('about')}>
          <label className="block">
            <span className={label}>บทบาทหรือลักษณะ สั้นๆ</span>
            <input className={field} value={form.role} maxLength={80} placeholder="เช่น ทหารหนุ่ม สุภาพ" onChange={(e) => set({ role: e.target.value })} />
          </label>
          <label className="block">
            <span className={label}>ปรากฏตัวครั้งแรกบทที่ (อยู่ในฉากจริง)</span>
            <input className={`${base} w-28`} type="number" min="0" inputMode="numeric" value={form.firstChapter} onChange={(e) => set({ firstChapter: e.target.value })} />
          </label>
        </Section>
      </div>

      {entry.profile && (
        <Button variant="ghostDanger" icon={Trash2} className="text-sm" disabled={busy} onClick={remove}>
          ลบข้อมูลตัวละคร
        </Button>
      )}
      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex gap-2 border-t border-border bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button type="submit" variant="translator" className="flex-1" disabled={busy || halfPairs}>
          {busy ? 'กำลังบันทึก…' : 'บันทึกข้อมูล'}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          ยกเลิก
        </Button>
      </div>
    </form>
  )
}

// หัวข้อพับได้: ชื่อ + สรุปหนึ่งบรรทัด
function Section({ title, summary, open, onToggle, children }) {
  return (
    <section>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left -outline-offset-2 hover:bg-surface-2">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          {!open && <span className="block truncate text-sm text-text-muted">{summary || 'ไม่มี'}</span>}
        </span>
        <ChevronDown size={18} className={`shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="space-y-3 px-4 pt-1 pb-4">{children}</div>}
    </section>
  )
}

// แถวย่อในหัวข้อ: เห็นชื่อกับรายละเอียดสั้น กดเพื่อแก้
function Item({ title, note, open, onToggle, children }) {
  return (
    <li className={`rounded-md ${open ? 'bg-surface-2' : ''}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-left -outline-offset-2 hover:bg-surface-2">
        <span className="min-w-0 flex-1 break-words">{title}</span>
        {note && <span className="shrink-0 text-sm text-text-muted">{note}</span>}
        <ChevronDown size={16} className={`shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="space-y-3 px-3 pt-1 pb-3">{children}</div>}
    </li>
  )
}

function Choice({ label: text, value, options, onChange }) {
  return (
    <div role="group" aria-label={text}>
      <p className={label}>{text}</p>
      <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
        {options.map(([key, name, hint]) => (
          <button
            key={key}
            type="button"
            title={hint}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={`min-h-11 flex-1 cursor-pointer rounded-md border px-1 text-sm ${value === key ? 'border-control bg-surface font-medium' : 'border-transparent text-text-muted hover:text-text'}`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

function FromChapter({ name, value, onChange }) {
  return (
    <label className="block" title="ก่อนถึงบทนี้ไม่แสดงและไม่ส่งให้ AI (กันสปอยล์) · ว่าง = รู้ตั้งแต่ต้น">
      <span className={label}>รู้ตั้งแต่บท</span>
      <input
        aria-label={`รู้ ${name} ตั้งแต่บท (ว่าง = รู้ตั้งแต่ต้น)`}
        type="number"
        min="1"
        inputMode="numeric"
        placeholder="ต้นเรื่อง"
        className={`${base} w-28`}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </label>
  )
}

// คำไทยของชื่อนี้ (ไม่บังคับ) + แปล/ทับศัพท์ · ชื่อสะกดเหมือนศัพท์อื่น (Saint = นักบุญ) → บอกว่าควรกรอก
function AliasThai({ alias, entries, onChange }) {
  const clash = alias.name.trim() ? clashingTerm(alias.name, entries) : null
  const fallback = aliasThai({ name: alias.name }, entries)
  return (
    <div className="space-y-2">
      <label className="block">
        <span className={label}>คำไทยของชื่อนี้ (ไม่บังคับ)</span>
        <input className={field} value={alias.target ?? ''} placeholder={fallback ? `เว้นว่าง = ${fallback}` : 'เช่น เซนต์'} onChange={(e) => onChange({ target: e.target.value })} />
      </label>
      {clash && !alias.target?.trim() && (
        <p className="text-sm text-info">
          “{alias.name.trim()}” มีในคลังศัพท์แล้ว = {clash.target} · ถ้าชื่อนี้ใช้คำไทยอื่น ใส่ไว้ AI จะดูบริบทเลือกให้ และหน้าโต๊ะนักแปลจะบอกว่าบทไหนมีทั้งสองแบบ
        </p>
      )}
      {alias.target?.trim() && <FormChoice value={alias.form ?? ''} onChange={(form) => onChange({ form })} />}
    </div>
  )
}

function TypeSelect({ label: text, value, onChange }) {
  return (
    <select aria-label={text} className={`${base} w-40 max-w-full`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">ไม่ระบุชนิด</option>
      {NAME_TYPES.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  )
}

function RemoveButton({ label: text, onClick }) {
  return (
    <button type="button" aria-label={text} title="เอาออก" onClick={onClick} className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-danger-soft hover:text-danger">
      <X size={18} aria-hidden="true" />
    </button>
  )
}

function AddButton({ onClick, children }) {
  return (
    <Button variant="ghost" icon={Plus} className="text-sm text-translator" onClick={onClick}>
      {children}
    </Button>
  )
}

export default CharacterProfileForm
