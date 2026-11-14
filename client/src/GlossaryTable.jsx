import { useState } from 'react'
import { KIND_LABEL, KIND_OPTIONS } from './glossaryKinds'

const cellInput =
  'w-full rounded border border-neutral-600 bg-[#121218] px-1.5 py-1 text-sm text-neutral-100 focus:border-indigo-400 focus:outline-none'

// สถานะของศัพท์ (ระบบตรวจอัตโนมัติ):
//   ทดลอง = ระบบจดจากการแปล ยังไม่เคยเจอซ้ำ · ยืนยันแล้ว = เจอในตอนอื่นแล้วใช้ตรง · ของคุณ = ผู้ใช้ใส่/แก้/ยืนยันเอง
function statusOf(entry) {
  if (entry.origin === 'manual') return { key: 'mine', label: 'ของคุณ', className: 'bg-emerald-500/20 text-emerald-200' }
  if (entry.status === 'confirmed') return { key: 'confirmed', label: 'ยืนยันแล้ว', className: 'bg-indigo-500/20 text-indigo-200' }
  return { key: 'trial', label: 'ทดลอง', className: 'bg-amber-500/20 text-amber-200' }
}

const STATUS_FILTERS = [
  ['all', 'ทั้งหมด'],
  ['trial', 'ทดลอง'],
  ['confirmed', 'ยืนยันแล้ว'],
  ['mine', 'ของคุณ'],
]

// ส่งออกเป็นไฟล์รูปแบบเดียวกับช่องวาง (นำกลับเข้ามาได้)
function exportEntries(seriesName, entries) {
  const kindLabel = (k) => KIND_LABEL[k] ?? k
  const lines = entries.map((e) => [`${e.source} = ${e.target}`, kindLabel(e.kind), e.note].filter(Boolean).join(' | '))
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
  const [editing, setEditing] = useState(null) // { id, target, kind, note }

  const counts = entries.reduce((acc, e) => ({ ...acc, [statusOf(e).key]: (acc[statusOf(e).key] ?? 0) + 1 }), {})
  const q = query.trim().toLowerCase()
  const visible = entries.filter(
    (e) =>
      (statusFilter === 'all' || statusOf(e).key === statusFilter) &&
      (!q || e.source.toLowerCase().includes(q) || e.target.includes(query.trim()) || e.note.toLowerCase().includes(q))
  )

  const saveEdit = async () => {
    const { id, ...changes } = editing
    if (!changes.target.trim()) return
    await onSave(id, changes)
    setEditing(null)
  }

  if (entries.length === 0) {
    return <p className="text-sm text-neutral-500">ยังไม่มีศัพท์ แปลตอนแรกของเรื่องนี้ ระบบจะจดให้เอง หรือวางรายการด้านบน</p>
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ค้นหาศัพท์..."
          className="min-w-40 flex-1 rounded-md border border-neutral-700 bg-[#121218] px-2 py-1.5 text-sm text-neutral-200 placeholder:text-neutral-500 focus:border-indigo-400 focus:outline-none"
        />
        <div className="flex flex-wrap gap-1">
          {STATUS_FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-xs ${
                statusFilter === key ? 'bg-indigo-500 text-white' : 'bg-neutral-700/60 text-neutral-300 hover:bg-neutral-700'
              }`}
            >
              {label} {key === 'all' ? entries.length : (counts[key] ?? 0)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => exportEntries(seriesName, entries)}
          className="cursor-pointer rounded-md border border-neutral-600 px-2.5 py-1 text-xs text-neutral-300 hover:bg-neutral-700/40"
        >
          ส่งออกไฟล์
        </button>
      </div>

      <div className="max-h-96 overflow-y-auto rounded-md border border-neutral-700">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-[#26262f] text-neutral-400">
            <tr>
              <th className="px-3 py-2 font-medium">ต้นฉบับ</th>
              <th className="px-3 py-2 font-medium">คำแปล</th>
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
                <tr key={entry.id} className="border-t border-neutral-800 align-top">
                  <td className="px-3 py-1.5 font-mono text-neutral-300">{entry.source}</td>
                  <td className="px-3 py-1.5 text-neutral-100">
                    {isEditing ? (
                      <input
                        autoFocus
                        value={editing.target}
                        onChange={(e) => setEditing({ ...editing, target: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                        className={cellInput}
                      />
                    ) : (
                      entry.target
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-neutral-400">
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
                  <td className="px-3 py-1.5 text-neutral-400">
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
                        <button type="button" onClick={saveEdit} className="cursor-pointer text-emerald-300 hover:underline">
                          บันทึก
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditing(null)}
                          className="ml-2 cursor-pointer text-neutral-400 hover:underline"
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
                            className="cursor-pointer text-emerald-300 hover:underline"
                          >
                            ✓
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditing({ id: entry.id, target: entry.target, kind: entry.kind, note: entry.note })}
                          className="ml-2 cursor-pointer text-indigo-300 hover:underline"
                        >
                          แก้
                        </button>
                        <button
                          type="button"
                          title="ลบ และไม่ต้องจดคำนี้ให้เรื่องนี้อีก"
                          onClick={() => onDelete(entry)}
                          className="ml-2 cursor-pointer text-red-300 hover:underline"
                        >
                          ลบ
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {visible.length === 0 && <p className="p-3 text-sm text-neutral-500">ไม่พบศัพท์ที่ตรงกับการค้นหา</p>}
      </div>
      <p className="mt-2 text-xs text-neutral-500">
        ทดลอง = ระบบจดให้ ยังไม่เคยเจอซ้ำ · ยืนยันแล้ว = เจอในตอนอื่นแล้วใช้ตรง (ระบบยืนยันเอง) · ของคุณ = คุณใส่/แก้/กด ✓ เอง ·
        ลบแล้วระบบจะไม่จดคำนั้นให้อีก
      </p>
    </div>
  )
}

export default GlossaryTable
