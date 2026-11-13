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

const PASTE_EXAMPLE = [
  'Nightmare Spell = มนต์ฝันร้าย',
  'Aspect = แอสเปกต์',
  'Sunny = ซันนี่ | ตัวละคร | ผู้ชาย พูดสุภาพกับผู้ใหญ่',
].join('\n')

// แผง Glossary แบ่งเป็นขั้น: ① เลือก/สร้างเรื่อง ② วางศัพท์ ③ ดูรายการ  (ตั้งค่าเรื่องซ่อนไว้ด้านล่าง)
// seriesList = เรื่องทั้งหมด, series = เรื่องที่เลือก (หรือ null)
// onChanged = ให้ App โหลดรายชื่อเรื่องใหม่, onSelectSeries = เปลี่ยนเรื่องที่เลือก (ใช้ร่วมกับเมนูด้านบน)
function GlossaryPanel({ seriesList, series, onChanged, onSelectSeries }) {
  const [entries, setEntries] = useState([])
  const [creating, setCreating] = useState(false)
  const [newSeriesName, setNewSeriesName] = useState('')
  const [styleNote, setStyleNote] = useState(series?.styleNote ?? '')
  const [form, setForm] = useState(EMPTY_FORM)
  const [pasteText, setPasteText] = useState('')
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
    await onChanged()
  }

  const handleCreateSeries = async (e) => {
    e.preventDefault()
    const name = newSeriesName.trim()
    // มีเรื่องชื่อนี้อยู่แล้ว (ไม่สนตัวพิมพ์) → เลือกเรื่องนั้นแทนการขึ้น error
    const existing = seriesList.find((s) => s.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      onSelectSeries(existing.id)
      setNewSeriesName('')
      setCreating(false)
      showOk(`มีเรื่อง "${existing.name}" อยู่แล้ว เลือกให้แล้ว`)
      return
    }
    try {
      const created = await apiRequest('/series', { method: 'POST', body: { name } })
      setNewSeriesName('')
      setCreating(false)
      await onChanged()
      onSelectSeries(created.id)
      showOk(`สร้างเรื่อง "${created.name}" แล้ว ต่อไปวางศัพท์ในช่องด้านล่าง`)
    } catch (error) {
      showError(error)
    }
  }

  const handlePaste = async () => {
    try {
      const result = await apiRequest(`/series/${seriesId}/glossary/import`, {
        method: 'POST',
        body: { text: pasteText },
      })
      setPasteText('')
      await reloadEntries()
      showOk(`บันทึกศัพท์ ${result.imported} คำแล้ว (คำที่มีอยู่แล้วถูกแทนที่ด้วยคำแปลใหม่)`)
    } catch (error) {
      const lines = error.details?.map((d) => `บรรทัด ${d.line}: ${d.message}`).join(', ')
      setStatus({ type: 'error', text: lines ? `ยังไม่ได้บันทึก — ${lines}` : error.message })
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

  const stepTitle = (number, text) => (
    <h3 className="mb-2 text-sm font-semibold text-neutral-200">
      <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500/30 text-xs text-indigo-200">
        {number}
      </span>
      {text}
    </h3>
  )

  return (
    <section className="mb-6 rounded-lg border border-neutral-700 bg-[#1e1e26] p-4">
      <h2 className="font-semibold text-indigo-300">Glossary — ศัพท์ประจำเรื่อง</h2>
      <p className="mb-4 text-sm text-neutral-400">
        จดชื่อตัวละครและศัพท์ที่ต้องแปลเหมือนเดิมทุกตอน เวลาแปลเรื่องนี้ ระบบจะสั่งให้ Gemini ใช้คำของคุณเสมอ
      </p>

      {status.text && (
        <p
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            status.type === 'error' ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {status.text}
        </p>
      )}

      {/* ① เลือก/สร้างเรื่อง */}
      <div className="mb-5">
        {stepTitle(1, 'เลือกเรื่อง')}
        {!creating ? (
          <div className="flex flex-wrap items-center gap-2">
            {seriesList.length > 0 && (
              <select
                value={seriesId ?? ''}
                onChange={(e) => onSelectSeries(e.target.value ? Number(e.target.value) : null)}
                className={`${inputClass} min-w-48`}
              >
                <option value="">— เลือกเรื่อง —</option>
                {seriesList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.entryCount} คำ)
                  </option>
                ))}
              </select>
            )}
            <button type="button" onClick={() => setCreating(true)} className={ghostButtonClass}>
              + เรื่องใหม่
            </button>
          </div>
        ) : (
          <form onSubmit={handleCreateSeries} className="flex flex-wrap gap-2">
            <input
              autoFocus
              value={newSeriesName}
              onChange={(e) => setNewSeriesName(e.target.value)}
              placeholder="ชื่อเรื่อง เช่น Shadow Slave"
              className={`${inputClass} min-w-56 flex-1`}
            />
            <button type="submit" disabled={!newSeriesName.trim()} className={buttonClass}>
              สร้าง
            </button>
            <button type="button" onClick={() => setCreating(false)} className={ghostButtonClass}>
              ยกเลิก
            </button>
          </form>
        )}
      </div>

      {series && (
        <>
          {/* ② วางศัพท์ */}
          <div className="mb-5">
            {stepTitle(2, `ใส่ศัพท์ของ "${series.name}"`)}
            <p className="mb-2 text-xs text-neutral-400">
              วางได้ทีละหลายคำ บรรทัดละคำ แบบนี้ <span className="font-mono text-neutral-300">คำต้นฉบับ = คำแปล</span>{' '}
              (ถ้าเป็นชื่อคน ต่อท้ายด้วย <span className="font-mono text-neutral-300">| ตัวละคร | โน้ต</span> ได้)
            </p>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={PASTE_EXAMPLE}
              className={`${inputClass} h-28 w-full font-mono`}
            />
            <button type="button" onClick={handlePaste} disabled={!pasteText.trim()} className={`${buttonClass} mt-2`}>
              บันทึกศัพท์
            </button>

            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-neutral-400">หรือเพิ่มทีละคำด้วยฟอร์ม</summary>
              <form onSubmit={handleAddEntry} className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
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
                  เพิ่ม
                </button>
              </form>
            </details>
          </div>

          {/* ③ รายการศัพท์ */}
          <div className="mb-5">
            {stepTitle(3, `ศัพท์ทั้งหมด ${entries.length} คำ`)}
            {entries.length === 0 ? (
              <p className="text-sm text-neutral-500">ยังไม่มีศัพท์ วางรายการในขั้นที่ 2 แล้วกด "บันทึกศัพท์"</p>
            ) : (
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
                        <td className="px-3 py-1.5 text-neutral-400">
                          {KIND_LABEL[entry.kind] ?? entry.kind}
                          {entry.origin === 'auto' && (
                            <span
                              title="ระบบจดให้จากการแปล ถ้าแก้คำนี้ จะกลายเป็นคำที่คุณกำหนดเอง"
                              className="ml-1 rounded bg-indigo-500/20 px-1 text-xs text-indigo-200"
                            >
                              อัตโนมัติ
                            </span>
                          )}
                        </td>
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
          </div>

          {/* ตั้งค่าเรื่อง (ไม่ได้ใช้บ่อย ซ่อนไว้) */}
          <details>
            <summary className="cursor-pointer text-sm text-neutral-400">ตั้งค่าเรื่องนี้ (โน้ตสไตล์ / ลบเรื่อง)</summary>
            <div className="mt-2">
              <label className="mb-1 block text-xs text-neutral-400">
                โน้ตสไตล์: บอก Gemini ว่าเรื่องนี้เล่าแบบไหน (ไม่ใส่ก็ได้)
              </label>
              <textarea
                value={styleNote}
                onChange={(e) => setStyleNote(e.target.value)}
                placeholder="เช่น ผู้เล่าบุคคลที่สาม น้ำเสียงประชดประชัน พระเอกพูดกวนๆ กับเพื่อน"
                className={`${inputClass} h-16 w-full`}
              />
              <div className="mt-2 flex flex-wrap gap-2">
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
          </details>
        </>
      )}
    </section>
  )
}

export default GlossaryPanel
