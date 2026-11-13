import { useEffect, useState } from 'react'
import { apiRequest } from './api'

const KIND_OPTIONS = [
  ['term', 'ศัพท์'],
  ['character', 'ตัวละคร'],
  ['place', 'สถานที่'],
  ['skill', 'ทักษะ'],
  ['item', 'ไอเทม'],
  ['other', 'อื่นๆ'],
]
const KIND_LABEL = Object.fromEntries(KIND_OPTIONS)

const inputClass =
  'rounded-md border border-neutral-700 bg-[#121218] px-2 py-1.5 text-sm text-neutral-200 placeholder:text-neutral-500 focus:border-indigo-400 focus:outline-none'
const buttonClass =
  'cursor-pointer rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40'
const ghostButtonClass =
  'cursor-pointer rounded-md border border-neutral-600 px-3 py-1.5 text-sm text-neutral-300 hover:bg-neutral-700/40'

const EMPTY_FORM = { source: '', target: '', kind: 'term', note: '' }

// แผงจัดการ Glossary: สร้างเรื่อง, โน้ตสไตล์, เพิ่ม/ลบศัพท์, วางทีละหลายบรรทัด
// series = เรื่องที่เลือกอยู่ (หรือ null), onChanged = ให้ App โหลดรายชื่อเรื่องใหม่
function GlossaryPanel({ series, onChanged, onSelectSeries }) {
  const [entries, setEntries] = useState([])
  const [newSeriesName, setNewSeriesName] = useState('')
  const [styleNote, setStyleNote] = useState(series?.styleNote ?? '')
  const [form, setForm] = useState(EMPTY_FORM)
  const [importText, setImportText] = useState('')
  const [status, setStatus] = useState({ type: '', text: '' })

  const seriesId = series?.id ?? null
  const showError = (error) => setStatus({ type: 'error', text: error.message })
  const showOk = (text) => setStatus({ type: 'ok', text })

  // เปลี่ยนเรื่องที่เลือก → โหลดศัพท์ของเรื่องนั้นใหม่
  useEffect(() => {
    if (seriesId === null) return
    let cancelled = false
    apiRequest(`/series/${seriesId}/glossary`)
      .then((data) => {
        if (!cancelled) setEntries(data)
      })
      .catch((error) => {
        if (!cancelled) setStatus({ type: 'error', text: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [seriesId])

  // เปลี่ยนเรื่อง → ใส่โน้ตสไตล์ของเรื่องนั้นในช่องกรอก
  // ทำระหว่าง render ตามที่ React แนะนำ (https://react.dev/learn/you-might-not-need-an-effect) แทน useEffect
  const [styleForSeriesId, setStyleForSeriesId] = useState(seriesId)
  if (styleForSeriesId !== seriesId) {
    setStyleForSeriesId(seriesId)
    setStyleNote(series?.styleNote ?? '')
  }

  const reloadEntries = async () => {
    setEntries(await apiRequest(`/series/${seriesId}/glossary`))
    onChanged()
  }

  const handleCreateSeries = async (e) => {
    e.preventDefault()
    try {
      const created = await apiRequest('/series', { method: 'POST', body: { name: newSeriesName } })
      setNewSeriesName('')
      await onChanged()
      onSelectSeries(created.id)
      showOk(`สร้างเรื่อง "${created.name}" แล้ว`)
    } catch (error) {
      showError(error)
    }
  }

  const handleSaveStyle = async () => {
    try {
      await apiRequest(`/series/${seriesId}`, { method: 'PUT', body: { styleNote } })
      await onChanged()
      showOk('บันทึกโน้ตสไตล์แล้ว')
    } catch (error) {
      showError(error)
    }
  }

  const handleDeleteSeries = async () => {
    if (!window.confirm(`ลบเรื่อง "${series.name}" และศัพท์ทั้งหมด ${entries.length} คำ? ย้อนกลับไม่ได้`)) return
    try {
      await apiRequest(`/series/${seriesId}`, { method: 'DELETE' })
      onSelectSeries(null)
      await onChanged()
      showOk('ลบเรื่องแล้ว')
    } catch (error) {
      showError(error)
    }
  }

  const handleAddEntry = async (e) => {
    e.preventDefault()
    try {
      await apiRequest(`/series/${seriesId}/glossary`, { method: 'POST', body: form })
      setForm(EMPTY_FORM)
      await reloadEntries()
      showOk(`บันทึก "${form.source}" แล้ว`)
    } catch (error) {
      showError(error)
    }
  }

  const handleDeleteEntry = async (entry) => {
    try {
      await apiRequest(`/glossary/${entry.id}`, { method: 'DELETE' })
      await reloadEntries()
    } catch (error) {
      showError(error)
    }
  }

  const handleImport = async () => {
    try {
      const result = await apiRequest(`/series/${seriesId}/glossary/import`, {
        method: 'POST',
        body: { text: importText },
      })
      setImportText('')
      await reloadEntries()
      showOk(`นำเข้า ${result.imported} คำแล้ว (คำที่มีอยู่แล้วถูกแทนที่)`)
    } catch (error) {
      const lines = error.details?.map((d) => `บรรทัด ${d.line}: ${d.message}`).join(', ')
      setStatus({ type: 'error', text: lines ? `${error.message} — ${lines}` : error.message })
    }
  }

  return (
    <section className="mb-6 rounded-lg border border-neutral-700 bg-[#1e1e26] p-4">
      <h2 className="mb-3 font-semibold text-indigo-300">Glossary (ศัพท์ประจำเรื่อง)</h2>

      {status.text && (
        <p className={`mb-3 text-sm ${status.type === 'error' ? 'text-red-400' : 'text-emerald-400'}`}>{status.text}</p>
      )}

      <form onSubmit={handleCreateSeries} className="mb-4 flex flex-wrap gap-2">
        <input
          value={newSeriesName}
          onChange={(e) => setNewSeriesName(e.target.value)}
          placeholder="ชื่อเรื่องใหม่ เช่น Shadow Slave"
          className={`${inputClass} min-w-56 flex-1`}
        />
        <button type="submit" disabled={!newSeriesName.trim()} className={buttonClass}>
          สร้างเรื่อง
        </button>
      </form>

      {!series && <p className="text-sm text-neutral-400">เลือกเรื่องจากเมนูด้านบน หรือสร้างเรื่องใหม่ เพื่อจัดการศัพท์</p>}

      {series && (
        <>
          <div className="mb-4">
            <label className="mb-1 block text-sm text-neutral-400">
              โน้ตสไตล์ประจำเรื่อง (ส่งให้ Gemini ทุกครั้งที่แปลเรื่องนี้)
            </label>
            <textarea
              value={styleNote}
              onChange={(e) => setStyleNote(e.target.value)}
              placeholder="เช่น ผู้เล่าบุคคลที่สาม น้ำเสียงประชดประชัน พระเอกพูดกวนๆ กับเพื่อน"
              className={`${inputClass} h-16 w-full`}
            />
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={handleSaveStyle} className={ghostButtonClass}>
                บันทึกโน้ต
              </button>
              <button
                type="button"
                onClick={handleDeleteSeries}
                className="cursor-pointer rounded-md border border-red-500/50 px-3 py-1.5 text-sm text-red-300 hover:bg-red-500/10"
              >
                ลบเรื่องนี้
              </button>
            </div>
          </div>

          <form onSubmit={handleAddEntry} className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              value={form.source}
              onChange={(e) => setForm({ ...form, source: e.target.value })}
              placeholder="คำต้นฉบับ เช่น Aspect"
              className={inputClass}
            />
            <input
              value={form.target}
              onChange={(e) => setForm({ ...form, target: e.target.value })}
              placeholder="คำแปล เช่น แอสเปกต์"
              className={inputClass}
            />
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
              className={inputClass}
            >
              {KIND_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder="โน้ต (ถ้ามี) เช่น ผู้ชาย พูดสุภาพกับผู้ใหญ่ ใช้ ผม/ครับ"
              className={`${inputClass} sm:col-span-2`}
            />
            <button type="submit" disabled={!form.source.trim() || !form.target.trim()} className={buttonClass}>
              เพิ่มศัพท์
            </button>
          </form>

          <details className="mb-4">
            <summary className="cursor-pointer text-sm text-neutral-300">วางทีละหลายบรรทัด</summary>
            <p className="mt-2 text-xs text-neutral-500">
              บรรทัดละคำ: <span className="font-mono">คำต้นฉบับ = คำแปล | ประเภท | โน้ต</span> (ประเภทกับโน้ตไม่ใส่ก็ได้,
              บรรทัดที่ขึ้นต้นด้วย # ถูกข้าม, คำที่มีอยู่แล้วจะถูกแทนที่)
            </p>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Nightmare Spell = มนต์ฝันร้าย\nSunny = ซันนี่ | ตัวละคร | ผู้ชาย พูดสุภาพกับผู้ใหญ่'}
              className={`${inputClass} mt-2 h-32 w-full font-mono`}
            />
            <button type="button" onClick={handleImport} disabled={!importText.trim()} className={`${buttonClass} mt-2`}>
              นำเข้า
            </button>
          </details>

          <p className="mb-2 text-sm text-neutral-400">ศัพท์ทั้งหมด {entries.length} คำ</p>
          {entries.length > 0 && (
            <div className="max-h-80 overflow-y-auto rounded-md border border-neutral-700">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-[#26262f] text-neutral-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">ต้นฉบับ</th>
                    <th className="px-3 py-2 font-medium">คำแปล</th>
                    <th className="px-3 py-2 font-medium">ประเภท</th>
                    <th className="px-3 py-2 font-medium">โน้ต</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id} className="border-t border-neutral-800">
                      <td className="px-3 py-1.5 font-mono text-neutral-300">{entry.source}</td>
                      <td className="px-3 py-1.5 text-neutral-100">{entry.target}</td>
                      <td className="px-3 py-1.5 text-neutral-400">{KIND_LABEL[entry.kind] ?? entry.kind}</td>
                      <td className="px-3 py-1.5 text-neutral-400">{entry.note}</td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(entry)}
                          className="cursor-pointer text-xs text-red-300 hover:underline"
                        >
                          ลบ
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default GlossaryPanel
