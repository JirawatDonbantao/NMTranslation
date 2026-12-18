import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Clock, FileText, Link2, Play, Save, Upload, X } from 'lucide-react'
import { ACCEPT, readImportFiles } from '../lib/importFiles'
import { rightsLabel } from '../lib/rights'
import { apiRequest } from '../api'
import PageHead from '../components/PageHead'
import { Button, LoadError, Notice, Spinner } from '../components/ui'
import { CHAPTERS_PER_REQUEST, formatNumber, inputClass, requestsFor } from '../lib/styles'
import { timeTH } from '../lib/quota'
import { useTermDrafts } from '../lib/useTermDrafts'
import { navigate } from '../lib/router'
import { MAX_PASTE, fetchInBatches, parseLinks } from '../lib/linkBatches'

const toItems = (files) => files.map(({ name, text }) => ({ name, text }))

// 08 เพิ่มตอน: ลากวางไฟล์หลายแบบ (lib/importFiles.js) หรือวางข้อความยาว → ระบบแบ่งตอนให้ดูก่อน → บันทึก (แล้วแปลเลย/เก็บไว้ก่อน)
function AddChapters({ seriesId }) {
  const [series, setSeries] = useState(null)
  const [quota, setQuota] = useState(null)
  const drafts = useTermDrafts(seriesId)
  const [kept] = useState(() => drafts.get('chapters')?.form ?? {}) // ใส่ค้างไว้ก่อนไปหน้าอื่น
  const [tab, setTab] = useState(kept.tab ?? 'files')
  const [files, setFiles] = useState(kept.files ?? []) // [{ id, source, name, label, text }]
  const [reading, setReading] = useState(false)
  const [notes, setNotes] = useState(kept.notes ?? []) // [{ file, reason }] อ่านได้แต่ควรดู
  const [problems, setProblems] = useState([]) // [{ file, reason }] ไฟล์ที่อ่านไม่ได้
  const [pasted, setPasted] = useState(kept.pasted ?? '')
  const [preview, setPreview] = useState(null) // [{ title, words, number, duplicate }]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [linkImport, setLinkImport] = useState(false) // เฟส 3.7 C: เปิดด้วย NMT_LINK_IMPORT=1 ที่ server
  const [links, setLinks] = useState(kept.links ?? '')
  const [linkResults, setLinkResults] = useState(null) // [{ url, text } | { url, error }]
  const [linkProgress, setLinkProgress] = useState(null) // { done, total } ระหว่างดึง
  const inputRef = useRef(null)
  const previewRun = useRef(0) // กันคำตอบเก่าที่มาช้าทับรายการไฟล์ล่าสุด

  useEffect(() => {
    apiRequest(`/series/${seriesId}`).then(setSeries).catch((e) => setError(e.message))
    apiRequest('/quota').then(setQuota).catch(() => setQuota(null))
    apiRequest('/features')
      .then((f) => setLinkImport(Boolean(f?.linkImport)))
      .catch(() => setLinkImport(false))
  }, [seriesId])

  // เก็บที่ใส่ค้างไว้ (บันทึกแล้วล้าง)
  const saved = useRef(false)
  const setDraft = drafts.set
  useEffect(() => {
    if (saved.current) return
    const any = Boolean(files.length || pasted.trim() || links.trim())
    setDraft('chapters', any ? { form: { tab, files, notes, pasted, links }, dirty: true } : null)
  }, [tab, files, notes, pasted, links, setDraft])

  // ไม่ส่งลิงก์เป็นชื่อไฟล์ (ไม่งั้นชื่อตอนกลายเป็น URL) · ชื่อตอนมาจากหัวตอนในเนื้อหา
  const fetchedItems = (linkResults ?? []).filter((r) => r.text).map((r) => ({ text: r.text }))
  const items = tab === 'files' ? toItems(files) : tab === 'links' ? fetchedItems : pasted.trim() ? [{ text: pasted }] : []

  const fetchLinks = async () => {
    const { urls, tooMany } = parseLinks(links)
    if (!urls.length) return setError('ใส่ลิงก์อย่างน้อยหนึ่งลิงก์ (บรรทัดละลิงก์)')
    if (tooMany) return setError(`วางได้ครั้งละไม่เกิน ${MAX_PASTE} ลิงก์ (ตอนนี้ ${urls.length})`)
    setBusy(true)
    setError('')
    setPreview(null)
    setLinkProgress({ done: 0, total: urls.length })
    const before = (linkResults ?? []).filter((r) => r.text).length
    const { results, error: failed } = await fetchInBatches(urls, {
      previous: linkResults ?? [],
      fetchBatch: async (list) => {
        const data = await apiRequest(`/series/${seriesId}/links/fetch`, { method: 'POST', body: { urls: list } })
        return Array.isArray(data?.results) ? data.results : []
      },
      onProgress: (done) => setLinkProgress({ done: before + done, total: urls.length }),
    })
    setLinkProgress(null)
    setLinkResults(results)
    setBusy(false)
    if (failed) setError(`${failed} · ดึงได้ ${results.filter((r) => r.text).length}/${urls.length} ลิงก์ กด “ดึงเนื้อหา” อีกครั้งเพื่อดึงที่เหลือ`)
    const ok = results.filter((r) => r.text).map((r) => ({ text: r.text }))
    if (ok.length) runPreview(ok)
  }

  const runPreview = async (list) => {
    const run = ++previewRun.current
    setPreview(null)
    if (!list.length) return setBusy(false)
    setBusy(true)
    setError('')
    try {
      const data = await apiRequest(`/series/${seriesId}/chapters`, { method: 'POST', body: { items: list, dryRun: true, skipSameNumber: true } })
      if (run !== previewRun.current) return
      if (!Array.isArray(data?.chapters)) throw new Error('server ไม่ได้ส่งรายการตอนกลับมา ลองกด “แบ่งตอนอีกครั้ง”')
      setPreview(data.chapters)
    } catch (err) {
      if (run === previewRun.current) setError(err.message || 'แบ่งตอนไม่สำเร็จ')
    } finally {
      if (run === previewRun.current) setBusy(false)
    }
  }

  // วางข้อความแล้วหยุดพิมพ์ 0.7 วิ → แบ่งตอนให้ดูเอง
  const pasteTimer = useRef(null)
  useEffect(() => () => clearTimeout(pasteTimer.current), [])
  const changePasted = (text) => {
    setPasted(text)
    setPreview(null)
    previewRun.current++ // คำตอบของข้อความเก่าใช้ไม่ได้แล้ว
    setBusy(false)
    clearTimeout(pasteTimer.current)
    if (text.trim()) pasteTimer.current = setTimeout(() => runPreview([{ text }]), 700)
  }

  const addFiles = async (fileList) => {
    const picked = Array.from(fileList) // ก๊อปก่อน: input ถูกล้างระหว่างอ่าน
    if (!picked.length || reading) return
    setReading(true)
    setError('')
    setProblems([])
    const read = await readImportFiles(picked)
    setReading(false)
    setProblems(read.problems)
    if (!read.items.length) return
    const replaced = new Set(read.items.map((f) => f.source))
    const sourceOf = (n) => n.file.split(' › ')[0]
    setNotes([...notes.filter((n) => !replaced.has(sourceOf(n))), ...read.notes])
    const next = [...files.filter((f) => !replaced.has(f.source)), ...read.items]
    setFiles(next)
    runPreview(toItems(next))
  }

  const removeFile = (id) => {
    if (reading) return // กำลังอ่านไฟล์ใหม่ รายการจะถูกแทนด้วยชุดก่อนลบ
    const next = files.filter((f) => f.id !== id)
    setFiles(next)
    setNotes(notes.filter((n) => next.some((f) => f.source === n.file.split(' › ')[0])))
    runPreview(toItems(next))
  }

  const save = async (translateNow) => {
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/series/${seriesId}/chapters`, { method: 'POST', body: { items, skipSameNumber: true } })
      saved.current = true
      drafts.set('chapters', null)
      navigate(`/s/${seriesId}${translateNow ? '?translate=1' : ''}`, { replace: true })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  // กลับมาพร้อมของค้าง → แบ่งตอนให้ดูเลย
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current) return
    resumed.current = true
    const list = kept.tab === 'paste' ? (kept.pasted?.trim() ? [{ text: kept.pasted }] : []) : kept.tab === 'files' ? toItems(kept.files ?? []) : []
    if (list.length) runPreview(list)
  })

  if (!series) return error ? <LoadError message={error} /> : <Spinner />

  const fresh = preview?.filter((c) => !c.duplicate) ?? []
  const duplicates = (preview?.length ?? 0) - fresh.length
  const thai = fresh.filter((c) => c.thai).length
  const requests = requestsFor(fresh.length)
  const left = quota ? quota.remainingQuality - requests : null

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHead series={series} title="เพิ่มตอน" />

      <div role="tablist" className="flex gap-1 rounded-lg bg-surface-2 p-1">
        {[
          ['files', 'ไฟล์'],
          ['paste', 'วางข้อความ'],
          ...(linkImport ? [['links', 'ลิงก์']] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => {
              clearTimeout(pasteTimer.current)
              setTab(key)
              setPreview(null)
              // กลับมาแท็บที่ใส่ไว้แล้ว → แสดงผลแบ่งตอนของแท็บนั้น
              if (key === 'files') runPreview(toItems(files))
              else if (key === 'links') runPreview(fetchedItems)
              else runPreview(pasted.trim() ? [{ text: pasted }] : [])
            }}
            className={`min-h-11 flex-1 cursor-pointer rounded-md text-sm ${tab === key ? 'bg-surface font-medium border border-control' : 'text-text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'files' ? (
        <div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              addFiles(e.dataTransfer.files)
            }}
            className={`flex w-full cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center ${dragging ? 'border-translator bg-translator-soft' : 'border-control bg-surface hover:bg-surface-2'}`}
          >
            <Upload size={28} strokeWidth={1.75} className="text-translator" aria-hidden="true" />
            <span className="font-medium">ลากไฟล์มาวาง หรือกดเพื่อเลือก</span>
            <span className="text-sm text-text-muted">Word (.docx) PDF EPUB ZIP HTML ODT และ .txt เลือกได้หลายไฟล์</span>
            <span className="text-sm text-text-muted">ไฟล์ที่มีเลขตอนในชื่อจะเรียงให้อัตโนมัติ</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          {reading && <Spinner text="กำลังอ่านไฟล์..." />}
          {problems.length > 0 && (
            <div className="mt-3">
              <Notice type="error" onClose={() => setProblems([])}>
                <p className="font-medium">อ่านไม่ได้ {problems.length} ไฟล์</p>
                <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-sm">
                  {problems.map((x, i) => (
                    <li key={i} className="break-words">
                      {x.file}: {x.reason}
                    </li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}
          {notes.length > 0 && (
            <div className="mt-3">
              <Notice type="warn">
                <p className="font-medium">อ่านได้ แต่ควรตรวจก่อนบันทึก</p>
                <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                  {notes.map((x, i) => (
                    <li key={i} className="break-words">
                      {x.file}: {x.reason}
                    </li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}
          {files.length > 1 && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 text-text-muted">{formatNumber(files.length)} รายการ เอาหน้าที่ไม่ใช่ตอนออกได้</span>
              <Button
                variant="ghost"
                disabled={reading}
                onClick={() => {
                  setFiles([])
                  setNotes([])
                  runPreview([])
                }}
              >
                เอาออกทั้งหมด
              </Button>
            </div>
          )}
          {files.length > 0 && (
            <ul className={`space-y-1 text-sm ${files.length > 1 ? 'max-h-72 overflow-y-auto' : 'mt-3'}`}>
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-2 rounded-md bg-surface-2 px-2">
                  <FileText size={16} className="text-text-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{f.label}</span>
                  <button
                    type="button"
                    aria-label={`เอา ${f.label} ออก`}
                    disabled={reading}
                    onClick={() => removeFile(f.id)}
                    className="inline-flex size-11 cursor-pointer items-center justify-center text-text-muted hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : tab === 'links' ? (
        <div className="space-y-2">
          {series?.rights && series.rights !== 'private' ? (
            <Notice type="error">
              ดึงจากลิงก์ได้เฉพาะเรื่องที่ตั้งสิทธิ์เป็น “ส่วนตัว (อ่านเอง)” · เรื่องนี้ตั้งเป็น “{rightsLabel(series.rights)}” ให้ใช้ไฟล์หรือวางข้อความแทน
            </Notice>
          ) : (
            <>
              <textarea
                className={`${inputClass} h-40 text-sm`}
                value={links}
                onChange={(e) => {
                  setLinks(e.target.value)
                  setLinkResults(null)
                  setPreview(null)
                }}
                placeholder={'วางลิงก์ตอน บรรทัดละลิงก์ (ไม่เกิน 40)\nhttps://…/chapters/11/\nhttps://…/chapters/12/'}
              />
              <p className="text-sm text-text-muted">
                ใช้กับเรื่องที่แปลไว้อ่านเองเท่านั้น · ระบบดึงทีละลิงก์ เว้นช่วง 1 วินาที (40 ลิงก์ราว 1 นาที มีตัวนับ) · เว็บที่กันบอทดึงไม่ได้ ให้เปิดหน้าเว็บแล้วก๊อปมาวางแทน
              </p>
              <Button icon={Link2} onClick={fetchLinks} disabled={!links.trim() || busy}>
                ดึงเนื้อหา
              </Button>
              {linkProgress && (
                <p role="status" className="text-sm">
                  กำลังดึง {linkProgress.done}/{linkProgress.total} ลิงก์…
                </p>
              )}
              {linkResults && (
                <ul className="space-y-1 text-sm">
                  {linkResults.map((r) => (
                    <li key={r.url} className={`flex items-start gap-2 rounded-md px-2 py-1 ${r.text ? 'bg-surface-2' : 'bg-danger-soft'}`}>
                      {r.text ? (
                        <Check size={16} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 break-all">
                        {r.url}
                        {r.error && <span className="block break-normal">{r.error}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <textarea
            className={`${inputClass} h-64 text-sm`}
            value={pasted}
            onChange={(e) => changePasted(e.target.value)}
            placeholder={'วางต้นฉบับภาษาอังกฤษ (วางหลายตอนต่อกันได้)\n\nChapter 1: ...\n...\n\nChapter 2: ...'}
          />
          <p className="text-sm text-text-muted">
            วางหลายตอนต่อกันได้ ระบบแบ่งให้ตามหัว “Chapter 1”, “บท 2” · ก๊อปทั้งหน้าเว็บ (Ctrl+A) มาวางได้ ระบบตัดเมนูและลิงก์ออก ดูผลก่อนบันทึกด้านล่าง
          </p>
        </div>
      )}

      {busy && !preview && !linkProgress && <Spinner text="กำลังแบ่งตอน..." />}
      {error && <Notice type="error">{error}</Notice>}
      {items.length > 0 && !preview && !busy && error && (
        <Button onClick={() => runPreview(items)}>แบ่งตอนอีกครั้ง</Button>
      )}

      {preview && (
        <section className="space-y-3">
          <h2 className="font-semibold">
            ได้ {fresh.length} ตอนใหม่{duplicates > 0 && <span className="font-normal text-text-muted"> · ซ้ำของเดิม {duplicates} ตอน (ข้าม)</span>}
          </h2>
          <ol className="max-h-[28rem] divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface">
            {preview.map((c, i) => (
              <li key={i} className={`flex items-center gap-3 px-3 py-2 ${c.duplicate ? 'text-text-muted' : ''}`}>
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                {c.duplicate ? (
                  <span className="inline-flex items-center gap-1 text-sm">
                    <AlertTriangle size={14} aria-hidden="true" /> {c.sameNumber ? 'มีบทนี้แล้ว ข้าม' : c.inTrash ? 'อยู่ในถังขยะ กู้คืนที่หน้าเรื่อง' : 'มีแล้ว ข้าม'}
                  </span>
                ) : (
                  <span className="text-sm text-text-muted tabular-nums">{formatNumber(c.words)} คำ</span>
                )}
              </li>
            ))}
          </ol>

          {thai > 0 && (
            <Notice type="warn">
              <p className="font-medium">{thai} ตอนเป็นภาษาไทย</p>
              <p>เว็บนี้แปลอังกฤษเป็นไทย ถ้ากดแปลจะเสียโควตา เก็บไว้ก่อนได้ แต่ยังไม่มีโหมดสำหรับต้นฉบับไทย</p>
            </Notice>
          )}

          {fresh.length > 0 && thai < fresh.length && (
            <div className="flex items-start gap-2 rounded-lg border border-accent/60 bg-accent-soft p-3 text-sm">
              <Clock size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p>
                แปลทั้งหมดใช้ประมาณ <b>{requests} คำขอ</b>
                {quota && (
                  <>
                    {' '}
                    · โควตาวันนี้เหลือ {quota.remainingQuality}/{quota.limitQuality}
                    {left >= 0 ? ` → จะเหลือ ${left}` : ` → ไม่พอ วันนี้แปลได้ราว ${Math.max(0, quota.remainingQuality) * CHAPTERS_PER_REQUEST} ตอน ที่เหลือคิวจะแปลต่อเองหลัง ${timeTH(quota.resetAt)} น.`}
                  </>
                )}
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="translator" size="lg" icon={Play} disabled={!fresh.length || thai > 0 || busy} onClick={() => save(true)}>
              บันทึกแล้วแปลเลย
            </Button>
            <Button size="lg" icon={Save} disabled={!fresh.length || busy} onClick={() => save(false)}>
              เก็บไว้ก่อน
            </Button>
          </div>
          <p className="text-sm text-text-muted">
            แปลเลย = เข้าคิวแปลทันที โควตาหมดระหว่างทางคิวจะแปลต่อเองเมื่อโควตากลับมา · เก็บไว้ก่อน = ยังไม่แปล กดแปลหรือเข้าคิวทีหลังได้ในหน้าเรื่อง
          </p>
        </section>
      )}
    </div>
  )
}

export default AddChapters
