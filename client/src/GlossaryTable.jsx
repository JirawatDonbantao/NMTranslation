import { Fragment, useState } from 'react'
import { KIND_LABEL, KIND_OPTIONS, glossaryStatus } from './glossaryKinds'
import CharacterProfileForm from './components/CharacterProfileForm'
import { profileSummary } from './lib/characterProfile'
import { countBy, filterEntries, paginate } from './lib/glossaryList'
import { inputClass } from './lib/styles'
import { Button, Chip } from './components/ui'

const cellInput =
  'min-h-11 w-full rounded border border-control bg-bg px-2 py-1 text-sm text-text focus:border-translator sm:min-h-9'
const rowButton = 'min-h-11 cursor-pointer rounded px-3 hover:bg-surface-2 sm:min-h-9 sm:px-2'

const statusOf = glossaryStatus

const STATUS_FILTERS = [
  ['all', 'ทั้งหมด'],
  ['trial', 'รอตรวจ'],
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
// initialStatus = ตัวกรองสถานะตอนเปิด (เช่นมาจากป้าย “รอตรวจ”)
function GlossaryTable({ seriesName, entries, onSave, onConfirm, onDelete, initialStatus = 'all', initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery)
  const [statusFilter, setStatusFilter] = useState(initialStatus)
  const [kind, setKind] = useState('all')
  const [pageNo, setPageNo] = useState(1)
  const [editing, setEditing] = useState(null) // { id, target, kind, note, avoid }
  const [profileOf, setProfileOf] = useState(null) // id ของตัวละครที่เปิดฟอร์มข้อมูลตัวละคร (เฟส 3.8 A)

  const counts = countBy(entries, (e) => statusOf(e).key)
  const kindCounts = countBy(entries, (e) => e.kind)
  const found = filterEntries(entries, { status: statusFilter, kind, query })
  const { page, pages, from, to, items: visible } = paginate(found, pageNo)
  // เปลี่ยนตัวกรอง = กลับหน้าแรก
  const change = (fn) => {
    setPageNo(1)
    fn()
  }
  const clear = () =>
    change(() => {
      setQuery('')
      setStatusFilter('all')
      setKind('all')
    })

  const saveEdit = async () => {
    const { id, ...changes } = editing
    if (!changes.target.trim()) return
    await onSave(id, changes)
    setEditing(null)
  }

  if (entries.length === 0) {
    return <p className="text-sm text-text-muted">ยังไม่มีศัพท์ แปลตอนแรกของเรื่องนี้ ระบบจะจดให้เอง หรือกด “เพิ่มศัพท์”</p>
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => change(() => setQuery(e.target.value))}
          placeholder="ค้นหาคำต้นฉบับ คำแปล โน้ต"
          aria-label="ค้นหาศัพท์"
          className={`${inputClass} min-h-11 max-w-full min-w-48 flex-1`}
        />
        <select aria-label="กรองตามประเภท" value={kind} onChange={(e) => change(() => setKind(e.target.value))} className={`${inputClass} min-h-11 max-w-48`}>
          <option value="all">ทุกประเภท ({entries.length})</option>
          {KIND_OPTIONS.filter(([value]) => kindCounts[value] || kind === value).map(([value, label]) => (
            <option key={value} value={value}>
              {label} ({kindCounts[value] ?? 0})
            </option>
          ))}
        </select>
        <Button onClick={() => exportEntries(seriesName, entries)}>ส่งออกไฟล์</Button>
        <div role="group" aria-label="กรองตามสถานะ" className="flex w-full flex-wrap gap-2">
          {STATUS_FILTERS.map(([key, label]) => (
            <Chip key={key} tone="translator" selected={statusFilter === key} onClick={() => change(() => setStatusFilter(key))}>
              {label} {key === 'all' ? entries.length : (counts[key] ?? 0)}
            </Chip>
          ))}
        </div>
      </div>

      {/* มือถือ: แต่ละคำเป็นบล็อกเรียงลง (ไม่ต้องเลื่อนตารางไปทางขวา) */}
      <div className="rounded-md border border-border sm:overflow-x-auto">
        <table className="block w-full text-left text-sm sm:table sm:min-w-[46rem]">
          <thead className="hidden bg-surface-2 text-text-muted sm:table-header-group">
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
          <tbody className="block sm:table-row-group">
            {visible.map((entry) => {
              const status = statusOf(entry)
              const isEditing = editing?.id === entry.id
              return (
                <Fragment key={entry.id}>
                <tr className="block border-t border-border py-2 align-top first:border-t-0 sm:table-row sm:py-0">
                  <td className="block px-3 py-0.5 font-mono text-text sm:table-cell sm:py-2">{entry.source}</td>
                  <td className="block px-3 py-0.5 text-base text-text sm:table-cell sm:py-2 sm:text-sm">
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
                  <td className={`px-3 py-0.5 text-danger sm:table-cell sm:py-2 ${isEditing || entry.avoid ? 'block' : 'hidden'}`}>
                    <span className="text-xs text-text-muted sm:hidden">ห้ามใช้ </span>
                    {isEditing ? (
                      <input
                        value={editing.avoid}
                        placeholder="คำ1, คำ2"
                        onChange={(e) => setEditing({ ...editing, avoid: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                        className={cellInput}
                      />
                    ) : (
                      entry.avoid || <span className="text-text-muted">—</span>
                    )}
                  </td>
                  <td className="inline-block px-3 py-0.5 whitespace-nowrap text-text-muted sm:table-cell sm:py-2">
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
                  <td className={`px-3 py-0.5 text-text-muted sm:table-cell sm:py-2 ${isEditing || entry.note ? 'block' : 'hidden'}`}>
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
                  <td className="inline-block px-3 py-0.5 sm:table-cell sm:py-2">
                    <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${status.className}`}>{status.label}</span>
                  </td>
                  <td className="block px-1 text-sm whitespace-nowrap sm:table-cell sm:px-3 sm:text-right sm:text-xs">
                    {isEditing ? (
                      <>
                        <button type="button" onClick={saveEdit} className={`${rowButton} text-brand`}>
                          บันทึก
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditing(null)}
                          className={`${rowButton} text-text-muted`}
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
                            className={`${rowButton} text-brand`}
                          >
                            ✓ ถูกแล้ว
                          </button>
                        )}
                        {entry.kind === 'character' && (
                          <button
                            type="button"
                            title="ข้อมูลตัวละคร: เพศ โลก สรรพนาม (AI ใช้ตอนแปล)"
                            onClick={() => setProfileOf(profileOf === entry.id ? null : entry.id)}
                            aria-label={`ข้อมูลตัวละคร ${entry.source}`}
                            className={`${rowButton} text-translator`}
                          >
                            ตัวละคร
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditing({ id: entry.id, target: entry.target, kind: entry.kind, note: entry.note, avoid: entry.avoid ?? '' })}
                          aria-label={`แก้ ${entry.source}`}
                          className={`${rowButton} text-translator`}
                        >
                          แก้
                        </button>
                        <button
                          type="button"
                          title="ลบ และไม่ต้องจดคำนี้ให้เรื่องนี้อีก"
                          onClick={() => onDelete(entry)}
                          aria-label={`ลบ ${entry.source}`}
                          className={`${rowButton} text-danger`}
                        >
                          ลบ
                        </button>
                      </>
                    )}
                  </td>
                </tr>
                {profileOf === entry.id && (
                  <tr className="block border-t border-border sm:table-row">
                    <td colSpan={7} className="block px-3 py-2 sm:table-cell">
                      <CharacterProfileForm
                        entry={entry}
                        entries={entries}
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
        {found.length === 0 && (
          <div className="p-6 text-center text-text-muted">
            <p className="mb-3">{statusFilter === 'trial' && !query && kind === 'all' ? 'ไม่มีคำรอตรวจแล้ว' : 'ไม่พบศัพท์ที่ตรงกับที่ค้นหาหรือกรองไว้'}</p>
            <Button onClick={clear}>ดูศัพท์ทั้งหมด</Button>
          </div>
        )}
      </div>
      {found.length > 0 && (
        <nav aria-label="หน้าของคลังศัพท์" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 text-text-muted" aria-live="polite">
            คำที่ {from}–{to} จาก {found.length}
          </span>
          {pages > 1 && (
            <>
              <Button disabled={page <= 1} onClick={() => setPageNo(page - 1)}>
                ก่อนหน้า
              </Button>
              <span>
                หน้า {page}/{pages}
              </span>
              <Button disabled={page >= pages} onClick={() => setPageNo(page + 1)}>
                ถัดไป
              </Button>
            </>
          )}
        </nav>
      )}
      <p className="mt-2 text-xs text-text-muted">
        รอตรวจ = ระบบจดให้ รอคุณดู (ถูกแล้วกด ✓) · ยืนยันแล้ว = ยืนยันไว้ตั้งแต่ระบบเดิม · ของคุณ = คุณใส่/แก้/กด ✓ เอง ·
        ห้ามใช้ = คำที่ AI ห้ามเขียนแทน (เจอในคำแปลจะเตือน) · ลบแล้วระบบจะไม่จดคำนั้นให้อีก
      </p>
    </div>
  )
}

export default GlossaryTable
