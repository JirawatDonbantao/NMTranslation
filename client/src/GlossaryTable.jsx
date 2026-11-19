import { Fragment, useState } from 'react'
import { KIND_LABEL, KIND_OPTIONS, glossaryStatus } from './glossaryKinds'
import CharacterProfileForm from './components/CharacterProfileForm'
import { profileSummary } from './lib/characterProfile'

const cellInput =
  'w-full rounded border border-border bg-bg px-1.5 py-1 text-sm text-text focus:border-translator focus:outline-none'

const statusOf = glossaryStatus

const STATUS_FILTERS = [
  ['all', 'ทั้งหมด'],
  ['trial', 'ทดลอง'],
  ['confirmed', 'ยืนยันแล้ว'],
  ['mine', 'ของคุณ'],
]

// ส่งออกเป็นไฟล์รูปแบบเดียวกับช่องวาง (นำกลับเข้ามาได้)
function exportEntries(seriesName, entries) {
  const kindLabel = (k) => KIND_LABEL[k] ?? k
  const lines = entries.map((e) =>
    [`${e.source} = ${e.target}`, kindLabel(e.kind), e.note, e.avoid ? `ห้ามใช้: ${e.avoid}` : ''].filter(Boolean).join(' | ')
  )
  const text = [`# Glossary: ${seriesName} (${entries.length} คำ)`, ...lines].join('\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `glossary-${seriesName}.txt`
  link.click()
  URL.revokeObjectURL(url)
}

// ตารางศัพท์: ค้นหา กรองตามสถานะ แก้ในแถว กดยืนยัน ลบ (ลบ = ระบบจะไม่จดคำนี้อีก) และส่งออกไฟล์
function GlossaryTable({ seriesName, entries, onSave, onConfirm, onDelete }) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [editing, setEditing] = useState(null) // { id, target, kind, note, avoid }
  const [profileOf, setProfileOf] = useState(null) // id ของตัวละครที่เปิดฟอร์มข้อมูลตัวละคร (เฟส 3.8 A)

  const counts = entries.reduce((acc, e) => ({ ...acc, [statusOf(e).key]: (acc[statusOf(e).key] ?? 0) + 1 }), {})
  const q = query.trim().toLowerCase()
  const visible = entries.filter(
    (e) =>
      (statusFilter === 'all' || statusOf(e).key === statusFilter) &&
      (!q || e.source.toLowerCase().includes(q) || e.target.includes(query.trim()) || e.note.toLowerCase().includes(q) || (e.avoid ?? '').includes(query.trim()))
  )

  const saveEdit = async () => {
    const { id, ...changes } = editing
    if (!changes.target.trim()) return
    await onSave(id, changes)
    setEditing(null)
  }

  if (entries.length === 0) {
    return <p className="text-sm text-text-muted">ยังไม่มีศัพท์ แปลตอนแรกของเรื่องนี้ ระบบจะจดให้เอง หรือวางรายการด้านบน</p>
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ค้นหาศัพท์..."
          className="min-w-40 flex-1 rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-text placeholder:text-text-muted/70 focus:border-translator focus:outline-none"
        />
        <div className="flex flex-wrap gap-1">
          {STATUS_FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-xs ${
                statusFilter === key ? 'bg-translator text-bg' : 'bg-surface-2 text-text hover:bg-surface-2'
              }`}
            >
              {label} {key === 'all' ? entries.length : (counts[key] ?? 0)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => exportEntries(seriesName, entries)}
          className="cursor-pointer rounded-md border border-border px-2.5 py-1 text-xs text-text hover:bg-surface-2"
        >
          ส่งออกไฟล์
        </button>
      </div>

      <div className="max-h-[28rem] overflow-auto rounded-md border border-border">
        <table className="w-full min-w-[50rem] text-left text-sm">
          <thead className="sticky top-0 bg-surface-2 text-text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">ต้นฉบับ</th>
              <th className="px-3 py-2 font-medium">คำแปล</th>
              <th className="px-3 py-2 font-medium" title="คำที่ไม่อยากให้ AI ใช้แทนคำแปลนี้ คั่นด้วย ,">ห้ามใช้</th>
              <th className="px-3 py-2 font-medium">ประเภท</th>
              <th className="px-3 py-2 font-medium">โน้ต</th>
              <th className="px-3 py-2 font-medium">สถานะ</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {visible.map((entry) => {
              const status = statusOf(entry)
              const isEditing = editing?.id === entry.id
              return (
                <Fragment key={entry.id}>
                <tr className="border-t border-border align-top">
                  <td className="px-3 py-1.5 font-mono text-text">{entry.source}</td>
                  <td className="px-3 py-1.5 text-text">
                    {isEditing ? (
                      <input
                        autoFocus
                        value={editing.target}
                        onChange={(e) => setEditing({ ...editing, target: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                        className={cellInput}
                      />
                    ) : (
                      <>
                        {entry.target}
                        {entry.kind === 'character' && entry.profile && (
                          <span className="block text-xs text-translator">{profileSummary(entry.profile)}</span>
                        )}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-danger">
                    {isEditing ? (
                      <input
                        value={editing.avoid}
                        placeholder="คำ1, คำ2"
                        onChange={(e) => setEditing({ ...editing, avoid: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                        className={cellInput}
                      />
                    ) : (
                      entry.avoid || <span className="text-text-muted/50">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-text-muted">
                    {isEditing ? (
                      <select
                        value={editing.kind}
                        onChange={(e) => setEditing({ ...editing, kind: e.target.value })}
                        className={cellInput}
                      >
                        {KIND_OPTIONS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      (KIND_LABEL[entry.kind] ?? entry.kind)
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-text-muted">
                    {isEditing ? (
                      <input
                        value={editing.note}
                        onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                        className={cellInput}
                      />
                    ) : (
                      entry.note
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${status.className}`}>{status.label}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right text-xs">
                    {isEditing ? (
                      <>
                        <button type="button" onClick={saveEdit} className="cursor-pointer rounded px-2 py-1.5 text-brand hover:bg-surface-2">
                          บันทึก
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditing(null)}
                          className="cursor-pointer rounded px-2 py-1.5 text-text-muted hover:bg-surface-2"
                        >
                          ยกเลิก
                        </button>
                      </>
                    ) : (
                      <>
                        {status.key !== 'mine' && (
                          <button
                            type="button"
                            title="ถูกต้องแล้ว ให้เป็นคำของคุณ ระบบจะไม่แตะอีก"
                            onClick={() => onConfirm(entry)}
                            aria-label={`ยืนยัน ${entry.source}`}
                            className="cursor-pointer rounded px-2 py-1.5 text-brand hover:bg-surface-2"
                          >
                            ✓
                          </button>
                        )}
                        {entry.kind === 'character' && (
                          <button
                            type="button"
                            title="ข้อมูลตัวละคร: เพศ โลก สรรพนาม (AI ใช้ตอนแปล)"
                            onClick={() => setProfileOf(profileOf === entry.id ? null : entry.id)}
                            aria-label={`ข้อมูลตัวละคร ${entry.source}`}
                            className="cursor-pointer rounded px-2 py-1.5 text-translator hover:bg-surface-2"
                          >
                            ตัวละคร
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditing({ id: entry.id, target: entry.target, kind: entry.kind, note: entry.note, avoid: entry.avoid ?? '' })}
                          aria-label={`แก้ ${entry.source}`}
                          className="cursor-pointer rounded px-2 py-1.5 text-translator hover:bg-surface-2"
                        >
                          แก้
                        </button>
                        <button
                          type="button"
                          title="ลบ และไม่ต้องจดคำนี้ให้เรื่องนี้อีก"
                          onClick={() => onDelete(entry)}
                          aria-label={`ลบ ${entry.source}`}
                          className="cursor-pointer rounded px-2 py-1.5 text-danger hover:bg-surface-2"
                        >
                          ลบ
                        </button>
                      </>
                    )}
                  </td>
                </tr>
                {profileOf === entry.id && (
                  <tr className="border-t border-border">
                    <td colSpan={7} className="px-3 py-2">
                      <CharacterProfileForm
                        entry={entry}
                        onCancel={() => setProfileOf(null)}
                        onSave={async (id, changes) => {
                          await onSave(id, changes)
                          setProfileOf(null)
                        }}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {visible.length === 0 && <p className="p-3 text-sm text-text-muted">ไม่พบศัพท์ที่ตรงกับการค้นหา</p>}
      </div>
      <p className="mt-2 text-xs text-text-muted">
        ทดลอง = ระบบจดให้ รอคุณตรวจ (ถูกแล้วกด ✓) · ยืนยันแล้ว = ยืนยันไว้ตั้งแต่ระบบเดิม · ของคุณ = คุณใส่/แก้/กด ✓ เอง ·
        ห้ามใช้ = คำที่ AI ห้ามเขียนแทน (เจอในคำแปลจะเตือน) · ลบแล้วระบบจะไม่จดคำนั้นให้อีก · มือถือเลื่อนตารางไปทางขวาเพื่อดูโน้ตและปุ่ม
      </p>
    </div>
  )
}

export default GlossaryTable
