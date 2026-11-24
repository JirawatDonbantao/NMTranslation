import { useConfirm } from './lib/useConfirm'
import { useEffect, useState } from 'react'
import { apiRequest } from './api'
import GlossaryTable from './GlossaryTable'
import ReplaceDialog from './components/ReplaceDialog'
import { Spinner } from './components/ui'
import { KIND_OPTIONS } from './glossaryKinds'

const inputClass =
  'min-h-11 rounded-md border border-control bg-bg px-3 py-1.5 text-sm text-text placeholder:text-text-muted focus:border-translator'
const buttonClass =
  'min-h-11 cursor-pointer rounded-md bg-translator px-4 py-1.5 text-sm font-medium text-bg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40'
const ghostButtonClass =
  'min-h-11 cursor-pointer rounded-md border border-control px-4 py-1.5 text-sm text-text hover:bg-surface-2'

const EMPTY_FORM = { source: '', target: '', kind: 'term', note: '', avoid: '' }

const PASTE_EXAMPLE = [
  'Nightmare Spell = มนต์ฝันร้าย',
  'Aspect = แอสเปกต์',
  'Sunny = ซันนี่ | ตัวละคร | ผู้ชาย พูดสุภาพกับผู้ใหญ่',
].join('\n')

// แผง Glossary แบ่งเป็นขั้น: ① เลือก/สร้างเรื่อง ② วางศัพท์ ③ ดูรายการ  (ตั้งค่าเรื่องซ่อนไว้ด้านล่าง)
// seriesList = เรื่องทั้งหมด, series = เรื่องที่เลือก (หรือ null)
// onChanged = ให้ App โหลดรายชื่อเรื่องใหม่, onSelectSeries = เปลี่ยนเรื่องที่เลือก (ใช้ร่วมกับเมนูด้านบน)
// page = อยู่ในหน้าคลังศัพท์ของเรื่อง (ไม่ต้องเลือกเรื่อง · ตั้งค่า/ลบเรื่องอยู่แท็บตั้งค่าเรื่อง)
function GlossaryPanel({ seriesList, series, onChanged, onSelectSeries, page = false, initialStatus, initialQuery }) {
  const [entries, setEntries] = useState([])
  const [loadedFor, setLoadedFor] = useState(null) // เรื่องที่โหลดศัพท์เสร็จแล้ว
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
        if (cancelled) return
        setEntries(data)
        setLoadedFor(seriesId)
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
    const ok = await confirm({
      title: `ลบศัพท์ “${entry.source}” → “${entry.target}”?`,
      lines: [
        'ระบบจะไม่จดคำนี้ให้เรื่องนี้อีก และไม่บังคับใช้คำแปลนี้ในตอนที่แปลหลังจากนี้',
        'คำแปลในตอนที่แปลไปแล้วไม่เปลี่ยน',
        entry.profile?.aliases?.length ? `ชื่อที่ผูกไว้ (${entry.profile.aliases.map((a) => a.name).join(', ')}) จะแยกเป็นคนละคน` : null,
        entry.profile ? 'โน้ตและข้อมูลตัวละครของคำนี้หายถาวร' : entry.note || entry.avoid ? 'โน้ต/คำห้ามใช้ของคำนี้หายถาวร' : null,
        'กู้คืนไม่ได้ แต่เพิ่มคำนี้เองใหม่ได้ · ไม่ใช้คำขอ',
      ],
      confirmLabel: 'ลบศัพท์นี้',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/glossary/${entry.id}`, { method: 'DELETE' })
      await reloadEntries()
      showOk(`ลบ "${entry.source}" แล้ว ระบบจะไม่จดคำนี้ให้เรื่องนี้อีก (ถ้าใส่เองภายหลังได้ตามปกติ)`)
    } catch (error) {
      showError(error)
    }
  }

  // แก้คำในตาราง หรือกด ✓ (changes = {}) → กลายเป็นคำของผู้ใช้ ระบบไม่แตะอีก
  // ถ้าเปลี่ยนคำแปล และคำเดิมมีอยู่ในตอนที่แปลไปแล้ว → เปิดกล่องถามว่าจะแทนที่ทุกตอนไหม
  const handleSaveEntry = async (id, changes) => {
    const before = entries.find((e) => e.id === id)
    try {
      await apiRequest(`/glossary/${id}`, { method: 'PUT', body: changes })
      await reloadEntries()
      const to = changes.target?.trim()
      if (before && to && before.target !== to) await previewReplace(before.target, to)
    } catch (error) {
      showError(error)
    }
  }

  const [replacePreview, setReplacePreview] = useState(null)
  const [replaceForm, setReplaceForm] = useState({ from: '', to: '' })
  const [replacing, setReplacing] = useState(false)

  // นับก่อน (dryRun) · ไม่เจอเลย = ไม่ต้องถาม
  const previewReplace = async (from, to, { tellIfNone = false } = {}) => {
    const result = await apiRequest(`/series/${seriesId}/replace`, { method: 'POST', body: { from, to, dryRun: true } })
    if (result.total > 0 || Object.values(result.extras ?? {}).some(Boolean)) setReplacePreview(result)
    else if (tellIfNone) showOk(`ไม่พบ “${from}” ในตอนที่แปลแล้ว`)
  }

  const applyReplace = async () => {
    setReplacing(true)
    try {
      const { from, to } = replacePreview
      const result = await apiRequest(`/series/${seriesId}/replace`, { method: 'POST', body: { from, to } })
      setReplacePreview(null)
      showOk(`แทนที่ “${from}” → “${to}” แล้ว ${result.total} จุดใน ${result.chapters.length} ตอน · สรุป/โน้ต/ชื่อตอน/ตัวละคร ${Object.values(result.extras ?? {}).reduce((n, c) => n + c, 0)} จุด`)
      setEntries(await apiRequest(`/series/${seriesId}/glossary`)) // โน้ต/ข้อมูลตัวละครเปลี่ยนตาม
    } catch (error) {
      showError(error)
    } finally {
      setReplacing(false)
    }
  }

  const handleSaveStyle = async () => {
    try {
      await apiRequest(`/series/${seriesId}`, { method: 'PUT', body: { styleNote } })
      await onChanged()
      showOk('บันทึกสไตล์การเขียนแล้ว')
    } catch (error) {
      showError(error)
    }
  }

  const [dialog, confirm] = useConfirm()
  const handleDeleteSeries = async () => {
    const ok = await confirm({
      title: `ลบเรื่อง “${series.name}” ทั้งเรื่อง?`,
      lines: [`ทุกตอน คำแปล และศัพท์ ${entries.length} คำ หายถาวร`, 'กู้คืนไม่ได้', 'ไม่ใช้คำขอ'],
      confirmLabel: 'ลบทั้งเรื่อง',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/series/${seriesId}`, { method: 'DELETE' })
      onSelectSeries(null)
      await onChanged()
      showOk('ลบเรื่องแล้ว')
    } catch (error) {
      showError(error)
    }
  }

  return (
    <section className={page ? '' : 'mb-6 rounded-lg border border-border bg-surface p-4'}>
      {dialog}
      {!page && <h2 className="font-semibold text-translator">คลังศัพท์ประจำเรื่อง</h2>}
      <p className="mb-4 text-sm text-text-muted">
        จดชื่อตัวละครและศัพท์ที่ต้องแปลเหมือนเดิมทุกตอน เวลาแปลเรื่องนี้ ระบบจะสั่งให้ Gemini ใช้คำของคุณเสมอ
      </p>

      {status.text && (
        <p
          role={status.type === 'error' ? 'alert' : 'status'}
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            status.type === 'error' ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand'
          }`}
        >
          {status.text}
        </p>
      )}

      {/* เลือก/สร้างเรื่อง (หน้าแปลด่วน) */}
      {!page && <div className="mb-5">
        <h3 className="mb-2 text-sm font-semibold">เลือกเรื่อง</h3>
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
      </div>}

      {series && (
        <>
          {/* วางศัพท์ */}
          <details className="mb-4 rounded-md border border-border">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 font-medium">+ เพิ่มศัพท์</summary>
            <div className="p-3 pt-0">
            <p className="mb-2 text-xs text-text-muted">
              วางได้ทีละหลายคำ บรรทัดละคำ แบบนี้ <span className="font-mono text-text">คำต้นฉบับ = คำแปล</span>{' '}
              (ถ้าเป็นชื่อคน ต่อท้ายด้วย <span className="font-mono text-text">| ตัวละคร | โน้ต</span> ได้ · คำที่ไม่อยากให้ AI ใช้ ต่อท้ายด้วย{' '}
              <span className="font-mono text-text">| ห้ามใช้: คำ1, คำ2</span>)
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
              <summary className="min-h-11 cursor-pointer py-2 text-xs text-text-muted">หรือเพิ่มทีละคำด้วยฟอร์ม</summary>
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
                <input
                  value={form.avoid}
                  onChange={(e) => setForm({ ...form, avoid: e.target.value })}
                  placeholder="ห้ามใช้ (ถ้ามี) เช่น คาราวาน, กองคาราวาน"
                  className={`${inputClass} sm:col-span-2`}
                />
                <button type="submit" disabled={!form.source.trim() || !form.target.trim()} className={buttonClass}>
                  เพิ่ม
                </button>
              </form>
            </details>
            </div>
          </details>

          {/* รายการศัพท์ */}
          <div className="mb-5">
            {loadedFor !== seriesId ? (status.type === 'error' ? null : <Spinner text="กำลังโหลดศัพท์..." />) : <GlossaryTable
              seriesName={series.name}
              entries={entries}
              onSave={handleSaveEntry}
              onConfirm={(entry) => handleSaveEntry(entry.id, {})}
              onDelete={handleDeleteEntry}
              initialStatus={initialStatus}
              initialQuery={initialQuery}
            />}
          </div>

          {/* ค้น-แทนที่เองในทุกตอน (เช่น แก้สรรพนามหรือคำที่ไม่ได้อยู่ในตาราง) */}
          <details className="mb-4">
            <summary className="min-h-11 cursor-pointer py-2 text-sm text-text-muted">ค้น-แทนที่คำในทุกตอนที่แปลแล้ว</summary>
            <form
              className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
              onSubmit={async (e) => {
                e.preventDefault()
                try {
                  await previewReplace(replaceForm.from.trim(), replaceForm.to.trim(), { tellIfNone: true })
                } catch (error) {
                  showError(error)
                }
              }}
            >
              <input
                value={replaceForm.from}
                onChange={(e) => setReplaceForm({ ...replaceForm, from: e.target.value })}
                placeholder="คำเดิม"
                aria-label="คำเดิม"
                className={inputClass}
              />
              <input
                value={replaceForm.to}
                onChange={(e) => setReplaceForm({ ...replaceForm, to: e.target.value })}
                placeholder="คำใหม่"
                aria-label="คำใหม่"
                className={inputClass}
              />
              <button
                type="submit"
                disabled={!replaceForm.from.trim() || !replaceForm.to.trim()}
                className={buttonClass}
              >
                ดูก่อนว่าเจอกี่จุด
              </button>
            </form>
          </details>

          {replacePreview && (
            <ReplaceDialog
              preview={replacePreview}
              busy={replacing}
              onApply={applyReplace}
              onClose={() => setReplacePreview(null)}
            />
          )}

          {/* ตั้งค่าเรื่อง (ไม่ได้ใช้บ่อย ซ่อนไว้) */}
          {!page && <details>
            <summary className="min-h-11 cursor-pointer py-2 text-sm text-text-muted">ตั้งค่าเรื่องนี้ (สไตล์การเขียน / ลบเรื่อง)</summary>
            <div className="mt-2">
              <label className="mb-1 block text-xs text-text-muted">
                สไตล์การเขียน: การบรรยาย บรรยากาศ จังหวะประโยค ระดับภาษา (ไม่ใส่ก็ได้)
              </label>
              <textarea
                value={styleNote}
                onChange={(e) => setStyleNote(e.target.value)}
                placeholder="เช่น เล่าบุคคลที่สาม ประชดแห้งๆ · บรรยากาศมืดหม่น · ฉากต่อสู้ประโยคสั้น"
                className={`${inputClass} h-16 w-full`}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={handleSaveStyle} className={ghostButtonClass}>
                  บันทึก
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSeries}
                  className="cursor-pointer rounded-md border border-danger/40 px-3 py-1.5 text-sm text-danger hover:bg-danger-soft"
                >
                  ลบเรื่องนี้
                </button>
              </div>
            </div>
          </details>}
        </>
      )}
    </section>
  )
}

export default GlossaryPanel
