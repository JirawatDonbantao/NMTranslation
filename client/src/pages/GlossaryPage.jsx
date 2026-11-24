// คลังศัพท์ของเรื่อง: กรองซ้าย · รายการกลาง · รายละเอียดขวา (จอแคบ: รายละเอียดเป็นแผ่น)
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Plus, Replace, Search, SearchX, SpellCheck } from 'lucide-react'
import { apiRequest } from '../api'
import AddTerms from '../components/AddTerms'
import Menu from '../components/Menu'
import PageHead from '../components/PageHead'
import ReplaceDialog from '../components/ReplaceDialog'
import SeriesNav from '../components/SeriesNav'
import Sheet from '../components/Sheet'
import TermDetail from '../components/TermDetail'
import TermList from '../components/TermList'
import { Button, EmptyState, LoadError, Notice, Spinner } from '../components/ui'
import { KIND_LABEL, KIND_OPTIONS, glossaryStatus } from '../glossaryKinds'
import { GLOSSARY_PAGE_SIZE, countBy, duplicateTargets, filterEntries } from '../lib/glossaryList'
import { inputClass } from '../lib/styles'
import { useConfirm } from '../lib/useConfirm'
import { useMedia } from '../lib/useMedia'
import { useTermDrafts } from '../lib/useTermDrafts'
import { useToast } from '../lib/useToast'

// จำตัวกรองล่าสุดของแต่ละเรื่อง (ไปอ่านบทแล้วกลับมา อยู่ที่เดิม)
const lastView = new Map()

// ส่งออกเป็นไฟล์รูปแบบเดียวกับช่องวาง (นำกลับเข้ามาได้)
function exportEntries(seriesName, entries) {
  const lines = entries.map((e) =>
    [`${e.source} = ${e.target}`, KIND_LABEL[e.kind] ?? e.kind, e.note, e.avoid ? `ห้ามใช้: ${e.avoid}` : ''].filter(Boolean).join(' | ')
  )
  const text = [`# Glossary: ${seriesName} (${entries.length} คำ)`, ...lines].join('\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `glossary-${seriesName}.txt`
  link.click()
  URL.revokeObjectURL(url)
}

function GlossaryPage({ seriesId, route }) {
  const q = route.query.get('q')
  const wantTrial = route.query.get('status') === 'trial'
  const saved = q !== null || wantTrial ? null : lastView.get(seriesId)
  const [series, setSeries] = useState(null)
  const [entries, setEntries] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState(q ?? saved?.query ?? '')
  const [filter, setFilter] = useState(wantTrial ? 'trial' : (saved?.filter ?? 'all'))
  const [sort, setSort] = useState(saved?.sort ?? 'az')
  const [limit, setLimit] = useState(GLOSSARY_PAGE_SIZE)
  const [panel, setPanel] = useState(saved?.panel ?? null) // { type: 'term', id } | { type: 'add', source } | { type: 'replace' } | null
  const [error, setError] = useState('') // ข้อผิดพลาดของงานในแผง
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(null) // ผลนับก่อนค้น-แทนที่ทุกตอน
  const [replaceForm, setReplaceForm] = useState({ from: '', to: '' })
  const drafts = useTermDrafts(seriesId)
  const wide = useMedia('(min-width: 1024px)')
  const [toast, showToast] = useToast()
  const [dialog, confirm] = useConfirm()

  useEffect(() => {
    let cancelled = false
    Promise.all([apiRequest(`/series/${seriesId}`), apiRequest(`/series/${seriesId}/glossary`)]).then(
      ([s, list]) => {
        if (cancelled) return
        setSeries(s)
        setEntries(list)
        // มาจากลิงก์ของคำหนึ่ง → เปิดคำนั้นเลย
        const exact = q && (list.find((e) => e.source === q) ?? list.find((e) => e.source.toLowerCase() === q.toLowerCase()))
        if (exact) setPanel({ type: 'term', id: exact.id })
      },
      (err) => !cancelled && setLoadError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId, q])

  useEffect(() => {
    lastView.set(seriesId, { query, filter, sort, panel: wide && panel?.type === 'term' ? panel : null })
  }, [seriesId, query, filter, sort, panel, wide])

  const reload = useCallback(async () => {
    const [s, list] = await Promise.all([apiRequest(`/series/${seriesId}`), apiRequest(`/series/${seriesId}/glossary`)])
    setSeries(s)
    setEntries(list)
  }, [seriesId])

  const dups = useMemo(() => duplicateTargets(entries ?? []), [entries])
  const found = useMemo(() => {
    const base = filterEntries(entries ?? [], {
      query,
      status: filter === 'trial' ? 'trial' : 'all',
      kind: filter.startsWith('kind:') ? filter.slice(5) : 'all',
    })
    const list = filter === 'dup' ? base.filter((e) => dups.has(e.id)) : base
    if (sort === 'new') return [...list].sort((a, b) => b.id - a.id)
    if (sort === 'th' || filter === 'dup') return [...list].sort((a, b) => a.target.localeCompare(b.target, 'th'))
    return list
  }, [entries, query, filter, sort, dups])

  if (loadError) return <LoadError message={loadError} />
  if (!series || !entries) return <Spinner text="กำลังโหลดศัพท์..." />

  const kinds = countBy(entries, (e) => e.kind)
  const trials = entries.filter((e) => glossaryStatus(e).key === 'trial').length
  const change = (fn) => {
    setLimit(GLOSSARY_PAGE_SIZE)
    fn()
  }
  const selected = panel?.type === 'term' ? entries.find((e) => e.id === panel.id) : null

  // ออกจากคำที่เปิดฟอร์มไว้แต่ยังไม่ได้แก้อะไร = ปิดฟอร์มให้เลย
  const open = (next) => {
    if (panel?.type === 'term') {
      const draft = drafts.get(panel.id)
      if (draft && !draft.dirty) drafts.set(panel.id, null)
    }
    setError('')
    setPanel(next)
  }
  const openTerm = (id) => open({ type: 'term', id })

  const run = async (task) => {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (err) {
      const lines = err.details?.map?.((d) => `บรรทัด ${d.line}: ${d.message}`).join(', ')
      setError(lines ? `ยังไม่ได้บันทึก ${lines}` : err.message)
    } finally {
      setBusy(false)
    }
  }

  // ตรวจ/ลบคำในรายการรอตรวจ → ไปคำถัดไปให้เลย
  const advanceFrom = (entry) => {
    if (filter !== 'trial') return
    const at = found.findIndex((e) => e.id === entry.id)
    const next = found[at + 1] ?? found[at - 1]
    if (next) return openTerm(next.id)
    open(null)
    if (trials <= 1) {
      setFilter('all')
      showToast('ตรวจศัพท์ครบแล้ว')
    }
  }

  // นับก่อนว่าคำเดิมอยู่ในตอนที่แปลแล้วกี่จุด · ไม่เจอเลย = ไม่ต้องถาม
  const previewReplace = async (from, to, tellIfNone) => {
    const result = await apiRequest(`/series/${seriesId}/replace`, { method: 'POST', body: { from, to, dryRun: true } })
    if (result.total > 0 || Object.values(result.extras ?? {}).some(Boolean)) setPreview(result)
    else if (tellIfNone) showToast(`ไม่พบ “${from}” ในตอนที่แปลแล้ว`)
  }

  const save = (entry, form) =>
    run(async () => {
      await apiRequest(`/glossary/${entry.id}`, { method: 'PUT', body: form })
      drafts.set(entry.id, null)
      showToast('บันทึกแล้ว')
      advanceFrom(entry)
      await reload()
      const to = form.target.trim()
      if (to !== entry.target) await previewReplace(entry.target, to)
    })
  const confirmTerm = (entry) =>
    run(async () => {
      await apiRequest(`/glossary/${entry.id}`, { method: 'PUT', body: {} })
      showToast(`ใช้ “${entry.target}” แล้ว`)
      advanceFrom(entry)
      await reload()
    })
  const confirmAll = async () => {
    const list = found.slice(0, limit)
    const ok = await confirm({
      title: `ใช้คำแปลทั้ง ${list.length} คำ?`,
      lines: [list.slice(0, 8).map((e) => `${e.source} = ${e.target}`).join(', ') + (list.length > 8 ? ' …' : ''), 'แก้ทีหลังได้ทีละคำ · ไม่ใช้คำขอ'],
      confirmLabel: `ใช้ทั้ง ${list.length} คำ`,
    })
    if (!ok) return
    let done = 0
    setBusy(true)
    try {
      for (const e of list) {
        await apiRequest(`/glossary/${e.id}`, { method: 'PUT', body: {} })
        done += 1
      }
      if (done === trials) setFilter('all')
      open(null)
      showToast(`ใช้ศัพท์ ${done} คำแล้ว`)
    } catch (err) {
      showToast(`ยืนยันได้ ${done} จาก ${list.length} คำ: ${err.message}`)
    } finally {
      setBusy(false)
      reload().catch((err) => showToast(err.message))
    }
  }

  const remove = async (entry) => {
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
    await run(async () => {
      await apiRequest(`/glossary/${entry.id}`, { method: 'DELETE' })
      drafts.set(entry.id, null)
      showToast(`ลบ “${entry.source}” แล้ว`)
      if (filter === 'trial') advanceFrom(entry)
      else open(null)
      await reload()
    })
  }

  const add = (form) =>
    run(async () => {
      const created = await apiRequest(`/series/${seriesId}/glossary`, { method: 'POST', body: { ...form, source: form.source.trim(), target: form.target.trim() } })
      drafts.set('new', null)
      showToast(`เพิ่ม “${created.target}” แล้ว`)
      await reload()
      change(() => {
        setQuery('')
        setFilter('all')
      })
      if (wide) openTerm(created.id)
      else open(null)
    })
  const importText = (text) =>
    run(async () => {
      const result = await apiRequest(`/series/${seriesId}/glossary/import`, { method: 'POST', body: { text } })
      drafts.set('paste', null)
      showToast(`บันทึกศัพท์ ${result.imported} คำแล้ว`)
      open(null)
      await reload()
    })

  const applyReplace = async () => {
    setBusy(true)
    try {
      const { from, to } = preview
      const result = await apiRequest(`/series/${seriesId}/replace`, { method: 'POST', body: { from, to } })
      setPreview(null)
      const others = Object.values(result.extras ?? {}).reduce((n, c) => n + c, 0)
      showToast(`แทนที่แล้ว ${result.total} จุดใน ${result.chapters.length} ตอน${others ? ` และที่อื่นอีก ${others} จุด` : ''}`)
      await reload() // โน้ต/ข้อมูลตัวละครเปลี่ยนตาม
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  const filters = [
    ['all', 'ทั้งหมด', entries.length],
    (trials > 0 || filter === 'trial') && ['trial', 'รอตรวจ', trials],
    (dups.size > 0 || filter === 'dup') && ['dup', 'คำแปลซ้ำ', dups.size],
    ...KIND_OPTIONS.filter(([k]) => kinds[k] || filter === `kind:${k}`).map(([k, label]) => [`kind:${k}`, label, kinds[k] ?? 0]),
  ].filter(Boolean)

  const panelTitle = { add: 'เพิ่มศัพท์', replace: 'ค้นแล้วแทนที่ทุกตอน' }[panel?.type] ?? 'รายละเอียดคำ'
  const closeError = () => setError('')
  let body = null
  if (panel?.type === 'add') {
    body = (
      <AddTerms
        key={panel.source ?? ''}
        entries={entries}
        drafts={drafts}
        initialSource={panel.source}
        busy={busy}
        error={error}
        onCloseError={closeError}
        onAdd={add}
        onImport={importText}
        onOpen={openTerm}
      />
    )
  } else if (panel?.type === 'replace') {
    body = (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          run(() => previewReplace(replaceForm.from.trim(), replaceForm.to.trim(), true))
        }}
      >
        <p className="text-sm text-text-muted">เปลี่ยนคำในคำแปลทุกตอนพร้อมกัน ดูก่อนได้ว่าเจอกี่จุด</p>
        <label className="block">
          <span className="mb-1 block text-sm text-text-muted">คำเดิม</span>
          <input autoFocus className={inputClass} value={replaceForm.from} onChange={(e) => setReplaceForm({ ...replaceForm, from: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm text-text-muted">คำใหม่</span>
          <input className={inputClass} value={replaceForm.to} onChange={(e) => setReplaceForm({ ...replaceForm, to: e.target.value })} />
        </label>
        {error && (
          <Notice type="error" onClose={closeError}>
            {error}
          </Notice>
        )}
        <Button type="submit" variant="translator" className="w-full" disabled={busy || !replaceForm.from.trim() || !replaceForm.to.trim()}>
          ดูก่อนว่าเจอกี่จุด
        </Button>
      </form>
    )
  } else if (selected) {
    body = (
      <TermDetail
        key={selected.id}
        entry={selected}
        entries={entries}
        duplicates={dups.get(selected.id)}
        draft={drafts.get(selected.id)}
        onDraft={(value) => {
          setError('')
          drafts.set(selected.id, value)
        }}
        onSave={save}
        onConfirm={confirmTerm}
        onDelete={remove}
        onSelect={openTerm}
        busy={busy}
        error={error}
        onCloseError={closeError}
      />
    )
  }
  const showAside = wide && entries.length > 0

  return (
    <div className="space-y-4">
      <PageHead series={series} title="คลังศัพท์">
        <Button variant="translator" icon={Plus} onClick={() => open({ type: 'add' })}>
          เพิ่มศัพท์
        </Button>
        <Menu
          label="คำสั่งของคลังศัพท์"
          items={[
            { label: 'ค้นแล้วแทนที่ทุกตอน', icon: Replace, onSelect: () => open({ type: 'replace' }) },
            { label: 'ส่งออกเป็นไฟล์', icon: Download, disabled: !entries.length, onSelect: () => exportEntries(series.name, entries) },
          ]}
        />
      </PageHead>
      <SeriesNav seriesId={seriesId} active="glossary" chapterCount={series.chapterCount} trialCount={series.trialCount} />

      {entries.length === 0 ? (
        <EmptyState
          icon={SpellCheck}
          title="ยังไม่มีศัพท์"
          action={
            <Button variant="translator" icon={Plus} onClick={() => open({ type: 'add' })}>
              เพิ่มศัพท์
            </Button>
          }
        >
          แปลตอนแรกแล้วระบบจะจดชื่อและศัพท์ให้เอง หรือใส่คำที่อยากให้แปลเหมือนกันทุกตอนไว้ก่อน
        </EmptyState>
      ) : (
        <div className="items-start gap-5 lg:grid lg:grid-cols-[11rem_minmax(0,1fr)_20rem] xl:grid-cols-[12rem_minmax(0,1fr)_23rem]">
          <div
            role="group"
            aria-label="กรองศัพท์"
            className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] lg:sticky lg:top-20 lg:mx-0 lg:mb-0 lg:block lg:space-y-0.5 lg:p-0"
          >
            {filters.map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => change(() => setFilter(key))}
                className={`flex min-h-11 shrink-0 cursor-pointer items-center justify-between gap-2 rounded-full border px-3 text-sm whitespace-nowrap lg:w-full lg:rounded-md lg:border-transparent ${filter === key ? 'border-translator bg-translator-soft font-medium text-translator' : 'border-control text-text hover:bg-surface-2'}`}
              >
                {label} <span className={`font-normal ${filter === key ? '' : 'text-text-muted'}`}>{count}</span>
              </button>
            ))}
          </div>

          <div className="min-w-0 space-y-3">
            <div className="flex gap-2">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">ค้นหาศัพท์</span>
                <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => change(() => setQuery(e.target.value))}
                  placeholder="ค้นหาไทย อังกฤษ โน้ต"
                  className={`${inputClass} pl-9`}
                />
              </label>
              <div className="w-28 shrink-0">
                <select aria-label="เรียงลำดับ" value={sort} onChange={(e) => setSort(e.target.value)} className={inputClass}>
                  <option value="az">A–Z</option>
                  <option value="th">ก–ฮ</option>
                  <option value="new">ใหม่ก่อน</option>
                </select>
              </div>
            </div>
            {filter === 'trial' && found.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft py-1.5 pr-1.5 pl-3 text-sm">
                <span className="min-w-0 flex-1">AI จดไว้ {found.length} คำ กดทีละคำเพื่อตรวจ</span>
                <Button disabled={busy} onClick={confirmAll}>
                  ใช้ทั้ง {Math.min(found.length, limit)} คำ
                </Button>
              </div>
            )}
            <p className="sr-only" role="status">
              พบ {found.length} คำ
            </p>
            {found.length === 0 ? (
              <EmptyState
                icon={SearchX}
                title={query.trim() ? `ไม่พบ “${query.trim()}”` : filter === 'trial' ? 'ไม่มีคำรอตรวจแล้ว' : 'ไม่มีคำในกลุ่มนี้'}
                action={
                  <>
                    <Button
                      onClick={() =>
                        change(() => {
                          setQuery('')
                          setFilter('all')
                        })
                      }
                    >
                      ดูศัพท์ทั้งหมด
                    </Button>
                    {query.trim() && (
                      <Button variant="translator" icon={Plus} onClick={() => open({ type: 'add', source: /[A-Za-z]/.test(query) ? query.trim() : '' })}>
                        เพิ่มคำนี้
                      </Button>
                    )}
                  </>
                }
              />
            ) : (
              <TermList items={found.slice(0, limit)} letters={sort === 'az' && filter !== 'dup'} selectedId={selected?.id} dups={dups} drafts={drafts} onSelect={openTerm} />
            )}
            {found.length > limit && (
              <Button className="w-full" onClick={() => setLimit(limit + GLOSSARY_PAGE_SIZE)}>
                แสดงอีก {Math.min(GLOSSARY_PAGE_SIZE, found.length - limit)} คำ
              </Button>
            )}
          </div>

          {showAside && (
            <aside aria-label={panelTitle} className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg border border-border bg-surface p-5">
              {body ? (
                <>
                  {panel.type !== 'term' && (
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <h2 className="text-lg font-semibold">{panelTitle}</h2>
                      <Button size="sm" variant="ghost" onClick={() => open(null)}>
                        ปิด
                      </Button>
                    </div>
                  )}
                  {body}
                </>
              ) : (
                <div className="space-y-2 text-sm text-text-muted">
                  <p className="text-base text-text">กดคำเพื่อดูรายละเอียด</p>
                  <p>คำในนี้ AI จะแปลเหมือนกันทุกตอน</p>
                  <p>แก้คำแปลแล้ว ระบบจะถามว่าให้เปลี่ยนในตอนที่แปลไปแล้วด้วยไหม</p>
                </div>
              )}
            </aside>
          )}
        </div>
      )}
      {!showAside && body && (
        <Sheet title={panelTitle} onClose={() => open(null)}>
          {body}
        </Sheet>
      )}
      {preview && <ReplaceDialog preview={preview} busy={busy} onApply={applyReplace} onClose={() => setPreview(null)} />}
      {dialog}
      {toast}
    </div>
  )
}

export default GlossaryPage
