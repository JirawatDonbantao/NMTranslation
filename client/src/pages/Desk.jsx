// 05 โต๊ะนักแปล (คอม): ซ้าย = รายการตอน · กลาง = ต้นฉบับคู่คำแปลทีละย่อหน้า คลิกแก้ได้ · ขวา = ศัพท์ในตอน + จุดที่ต้องตรวจ + ข้อมูลโมเดล
// จอแคบกว่า 1024px: ซ่อนคอลัมน์ซ้าย/ขวา แสดงป้ายแนะนำให้ใช้คอม หรือแก้รายย่อหน้าในห้องอ่านแทน
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BookOpen, Check, CheckCircle2, Circle, Combine, Flag, Keyboard, Loader2, Monitor, Pencil, RotateCcw, Sparkles, Square, Undo2 } from 'lucide-react'
import { apiRequest, streamRequest } from '../api'
import { refreshQuota } from '../lib/quota'
import { ParagraphBadges, ParagraphEditor } from '../components/ParagraphTools'
import ChapterTitleEditor from '../components/ChapterTitleEditor'
import HighlightedSource from '../components/HighlightedSource'
import SummaryEditor from '../components/SummaryEditor'
import { Button, Notice, Spinner } from '../components/ui'
import { RefineBar, RefineSuggestion } from '../components/RefineTools'
import { useConfirm } from '../lib/useConfirm'
import { mergeQuestion } from '../lib/merge'
import { useElapsed, useTranslateRunner } from '../lib/useTranslateRunner'
import { useRefine } from '../lib/useRefine'
import { useToast } from '../lib/useToast'
import { glossaryStatus, termInSource } from '../glossaryKinds'
import { flagLabel } from '../lib/flags'
import { navigate, readPath } from '../lib/router'

const COLUMN = 'lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto'

function chapterLabel(c) {
  return c.titleTh ?? c.title
}

function ChapterItem({ chapter, active }) {
  const icon = chapter.flagCount ? (
    <Flag size={14} className="text-accent" aria-hidden="true" />
  ) : chapter.status === 'failed' || chapter.error ? (
    <AlertTriangle size={14} className="text-danger" aria-hidden="true" />
  ) : chapter.hasTranslation ? (
    <CheckCircle2 size={14} className="text-brand" aria-hidden="true" />
  ) : (
    <Circle size={14} className="text-text-muted" aria-hidden="true" />
  )
  const manual = chapter.manualCounts
  const note = [
    !chapter.hasTranslation && 'ยังไม่แปล',
    manual && manual.done < manual.total && `แปลเองยังไม่ครบ ${manual.done}/${manual.total}`,
    chapter.hasEdit && (chapter.manual ? 'แปลเอง' : 'แก้แล้ว'),
    chapter.flagCount > 0 && `แจ้ง ${chapter.flagCount}`,
    chapter.error && (chapter.status === 'failed' ? 'แปลไม่สำเร็จ' : 'ย่อหน้าหาย'),
  ].filter(Boolean)
  return (
    <a
      href={`#/s/${chapter.seriesId}/desk?ch=${chapter.id}`}
      aria-current={active ? 'page' : undefined}
      className={`flex items-start gap-2 rounded-md px-2 py-2 text-sm ${active ? 'bg-translator-soft font-medium' : 'hover:bg-surface-2'}`}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate">{chapterLabel(chapter)}</span>
        {note.length > 0 && <span className="block text-xs text-text-muted">{note.join(' · ')}</span>}
      </span>
    </a>
  )
}

function Desk({ seriesId, route }) {
  const [series, setSeries] = useState(null)
  const [chapters, setChapters] = useState(null)
  const [entries, setEntries] = useState([])
  const [chapter, setChapter] = useState(null)
  const [editingTitle, setEditingTitle] = useState(false) // เปิดฟอร์มแก้ชื่อตอนอยู่ไหม
  const [editing, setEditing] = useState(null) // เลขย่อหน้าที่กำลังแก้
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, showToast] = useToast()
  // ย้อนการบันทึก: [{ index, before }] ของตอนที่เปิดอยู่ (ล่าสุดอยู่ท้าย) · เปลี่ยนตอน = ล้าง
  const [undoStack, setUndoStack] = useState([])
  const [dialog, confirm] = useConfirm()
  const requested = Number(route.query.get('ch')) || null

  useEffect(() => {
    let cancelled = false
    Promise.all([
      apiRequest(`/series/${seriesId}`),
      apiRequest(`/series/${seriesId}/chapters`),
      apiRequest(`/series/${seriesId}/glossary`),
    ]).then(
      ([s, list, glossary]) => {
        if (cancelled) return
        setSeries(s)
        setChapters(list)
        setEntries(glossary)
        // ไม่ได้ระบุตอน → เลือกให้ครั้งเดียวแล้วล็อกไว้ใน URL (ไม่งั้นพอปิดเรื่องที่แจ้งครบ ตอนที่เปิดจะกระโดดไปตอนอื่น)
        const current = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('ch')
        const first = list.find((c) => c.flagCount > 0) ?? list.find((c) => c.hasTranslation) ?? list[0]
        if (!current && first) navigate(`/s/${seriesId}/desk?ch=${first.id}`, { replace: true })
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId])

  // ตอนที่เปิด = ?ch= (ตอนเริ่มต้นถูกใส่ลง URL ตอนโหลดรายการแล้ว)
  const chapterId = chapters && requested && chapters.some((c) => c.id === requested) ? requested : null

  useEffect(() => {
    if (!chapterId) return
    let cancelled = false
    apiRequest(`/chapters/${chapterId}`).then(
      (data) => {
        if (cancelled) return
        setEditing(null)
        setUndoStack([])
        setChapter(data)
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [chapterId])

  const terms = useMemo(() => {
    if (!chapter) return []
    const translation = chapter.text ?? ''
    return entries
      .filter((e) => termInSource(e, chapter.sourceText))
      .map((e) => ({ ...e, used: translation.includes(e.target) }))
      .sort((a, b) => Number(a.used) - Number(b.used) || a.source.localeCompare(b.source))
  }, [chapter, entries])

  // หลังแก้: อัปเดตตอนนี้ + ตัวนับในรายการตอนซ้ายมือ
  const applyChapter = (data) => {
    setChapter(data)
    setChapters((list) =>
      list.map((c) =>
        c.id === data.id
          ? {
              ...c,
              hasEdit: data.hasEdit,
              hasTranslation: data.hasTranslation,
              manual: data.manual,
              merged: data.merged,
              manualCounts: data.manualProgress ? { done: data.manualProgress.done, total: data.manualProgress.total } : undefined,
              flagCount: data.flags.length,
              error: data.error,
              titleTh: data.titleTh,
            }
          : c
      )
    )
  }

  // เกลาบท (เฟส 3 ก้อน B)
  const refine = useRefine(chapter?.id ?? null, applyChapter, showToast)

  // เฟส 3.9 A: แปลที่เหลือด้วย AI แล้วรวม (พิมพ์ต่อระหว่างรอได้ ระบบรวมจากที่บันทึกล่าสุด)
  const reloadChapter = async (id) => {
    const data = await apiRequest(`/chapters/${id}`)
    setUndoStack([]) // ข้อความก่อนรวมใช้ย้อนทีละย่อหน้าไม่ได้แล้ว (มี “ย้อนการรวม” แทน)
    setChapter((c) => (c?.id === id ? data : c))
    setChapters((list) => list.map((c) => (c.id === id ? { ...c, hasTranslation: data.hasTranslation, hasEdit: data.hasEdit, manual: data.manual, merged: data.merged, manualCounts: data.manualProgress ? { done: data.manualProgress.done, total: data.manualProgress.total } : undefined, error: data.error, status: data.status, titleTh: data.titleTh } : c)))
    showToast(data.merged ? 'รวมกับ AI แล้ว · กด “ย้อนการรวม” ได้' : data.error || 'แปลเสร็จแล้ว')
  }
  const runner = useTranslateRunner({ onChapterDone: ({ chapter: done }) => done && reloadChapter(done.id) })
  const elapsed = useElapsed(runner.running?.startedAt)
  const translateRest = async () => {
    if (!(await confirm(mergeQuestion(chapter)))) return
    runner.run([chapter.id], chapter.partialCount ? { resume: true } : { force: true })
  }
  const mergeAction = (action, message) =>
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/${action}`, { method: 'POST' }))
      setEditing(null)
      setUndoStack([])
    }, message)

  const run = async (task, message) => {
    setBusy(true)
    try {
      await task()
      if (message) showToast(message)
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  const saveParagraph = (i, body) =>
    run(async () => {
      const before = chapter.paragraphs?.pairs?.[i]?.translation
      const saved = await apiRequest(`/chapters/${chapter.id}/paragraphs/${i}`, { method: 'PUT', body })
      applyChapter(saved)
      // จำข้อความก่อนบันทึกไว้ให้ย้อนได้ (สูงสุด 30 ครั้ง)
      if (before !== undefined) setUndoStack((stack) => [...stack.slice(-29), { index: i, before }])
      // เฟส 3.8 B แปลเอง: บันทึกแล้วไปย่อหน้าที่ยังไม่แปลถัดไปเลย (พิมพ์ต่อเนื่องได้)
      const next = saved.manualProgress?.untranslated?.find((n) => n > i)
      setEditing(saved.manual && !body.revert && next !== undefined ? next : null)
    }, body.revert ? 'ย้อนเป็นฉบับ AI แล้ว' : 'บันทึกแล้ว')

  // เฟส 3.8 C: ขอ AI ช่วยย่อหน้านี้ (+1 คำขอ) → คืนข้อความให้กล่องแก้ ไม่บันทึกเอง
  const suggestParagraph = async (i) => {
    const result = await streamRequest(`/chapters/${chapter.id}/paragraphs/${i}/suggest`, {}, null)
    refreshQuota()
    return result.text
  }

  // เฟส 3.8 B: เริ่มแปลเองจากโต๊ะนักแปลได้เลย (ไม่ต้องกลับไปหน้าเรื่อง)
  const startManual = () =>
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/manual`, { method: 'POST' }))
      setEditing(0)
    }, 'เริ่มแปลเองแล้ว')

  const jumpTo = (i) => document.getElementById(`desk-p-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })

  // ย้อนการบันทึกล่าสุด: ส่งข้อความก่อนหน้าของย่อหน้านั้นกลับไป (ย่อหน้าที่ยังไม่แปล = ข้อความต้นฉบับ → กลับเป็นยังไม่แปล)
  const undo = () => {
    const last = undoStack.at(-1)
    if (!last || busy) return
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/paragraphs/${last.index}`, { method: 'PUT', body: { text: last.before } }))
      setUndoStack((stack) => stack.slice(0, -1))
      setEditing(null)
      jumpTo(last.index)
    }, `ย้อนย่อหน้า ${last.index} แล้ว`)
  }

  // Ctrl+Z (ตอนไม่ได้พิมพ์อยู่ในกล่อง) = ย้อนการบันทึกล่าสุด
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return
      if (['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName)) return
      e.preventDefault()
      undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const resolveFlag = (flag) =>
    run(async () => {
      await apiRequest(`/flags/${flag.id}/resolve`, { method: 'POST' })
      applyChapter({ ...chapter, flags: chapter.flags.filter((f) => f.id !== flag.id) })
    }, 'ปิดเรื่องที่แจ้งแล้ว')

  const revertChapter = async () => {
    const toAi = Boolean(chapter.aiTranslation)
    const ok = await confirm({
      title: chapter.manual ? 'ทิ้งคำแปลที่พิมพ์เองทั้งตอน?' : 'ทิ้งทุกจุดที่แก้ในตอนนี้?',
      lines: [
        toAi ? 'ตอนนี้กลับไปใช้ฉบับ AI ที่เก็บไว้' : 'ตอนนี้กลับเป็น “ยังไม่แปล”',
        'ข้อความที่พิมพ์หรือแก้เองหายถาวร กู้คืนไม่ได้',
        'ไม่ใช้คำขอ',
      ],
      confirmLabel: 'ทิ้งที่แก้ทั้งตอน',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (!ok) return
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/translation`, { method: 'DELETE' }))
      setUndoStack([])
      setEditing(null)
    }, toAi ? 'กลับไปใช้ฉบับ AI แล้ว' : 'กลับเป็นยังไม่แปลแล้ว')
  }

  if (error && !series) return <div className="p-4"><Notice type="error">{error}</Notice></div>
  if (!series || !chapters) return <div className="p-4"><Spinner /></div>

  const pairs = chapter?.paragraphs?.pairs ?? []
  const aligned = chapter?.paragraphs?.aligned
  const edited = new Set(chapter?.editedParagraphs ?? [])
  const flagsAt = (i) => (chapter?.flags ?? []).filter((f) => f.paragraphIndex === i)
  const refineAt = new Map((chapter?.refine?.items ?? []).map((item) => [item.index, item]))
  const untranslated = new Set(chapter?.manualProgress?.untranslated ?? []) // เฟส 3.8 B: ย่อหน้าที่ยังไม่ได้แปลเอง
  const progress = chapter?.manualProgress

  return (
    <div className="lg:grid lg:grid-cols-[260px_minmax(0,1fr)_320px]">
      {/* ซ้าย: รายการตอน */}
      <nav aria-label="ตอนทั้งหมด" className={`hidden border-r border-border p-2 lg:block ${COLUMN}`}>
        <a href={`#/s/${series.id}`} className="mb-2 block truncate px-2 py-1 text-sm font-semibold hover:underline">
          {series.name}
        </a>
        {chapters.map((c) => (
          <ChapterItem key={c.id} chapter={c} active={c.id === chapter?.id} />
        ))}
      </nav>

      {/* กลาง: ต้นฉบับ ↔ คำแปล */}
      <section aria-label="ต้นฉบับคู่คำแปล" className={`min-w-0 px-4 pb-16 ${COLUMN}`}>
        <div className="mb-3 flex items-start gap-2 rounded-md border border-border bg-surface-2 p-3 text-sm lg:hidden">
          <Monitor size={18} className="mt-0.5 shrink-0 text-translator" aria-hidden="true" />
          <p>
            โต๊ะนักแปลออกแบบไว้สำหรับจอคอม (กว้าง 1024px ขึ้นไป) · บนมือถือแตะย่อหน้าในห้องอ่านแล้วกด “แก้คำแปล” ได้เหมือนกัน
          </p>
        </div>
        <label className="mb-3 block lg:hidden">
          <span className="sr-only">เลือกตอน</span>
          <select
            value={chapter?.id ?? ''}
            onChange={(e) => navigate(`/s/${series.id}/desk?ch=${e.target.value}`)}
            className="min-h-11 w-full rounded-md border border-control bg-surface px-3"
          >
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {chapterLabel(c)}
              </option>
            ))}
          </select>
        </label>

        {requested && !chapterId ? (
          <p className="py-10 text-center text-text-muted">ไม่พบตอนนี้ในเรื่อง (อาจถูกลบไปแล้ว) · เลือกตอนจากรายการ</p>
        ) : !chapter ? (
          <Spinner />
        ) : (
          <>
            <header className="sticky top-0 z-10 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-b border-border bg-bg/95 px-4 py-3 backdrop-blur">
              <h1 className="mr-auto min-w-0 truncate text-lg font-semibold">{chapterLabel(chapter)}</h1>
              <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditingTitle(!editingTitle)} aria-expanded={editingTitle}>
                แก้ชื่อ
              </Button>
              {chapter.hasTranslation && (
                <Button size="sm" icon={BookOpen} onClick={() => navigate(readPath(chapter))}>
                  ห้องอ่าน
                </Button>
              )}
              {undoStack.length > 0 && (
                <Button
                  size="sm"
                  variant="translator"
                  icon={Undo2}
                  disabled={busy}
                  onClick={undo}
                  title={`ย้อนการบันทึกล่าสุด (ย่อหน้า ${undoStack.at(-1).index}) · Ctrl+Z`}
                >
                  ย้อนการบันทึก ({undoStack.length})
                </Button>
              )}
              {chapter.hasEdit && (
                <Button size="sm" variant="ghost" icon={RotateCcw} disabled={busy} onClick={revertChapter}>
                  ทิ้งที่แก้ทั้งตอน
                </Button>
              )}
            </header>
            {editingTitle && (
              <div className="mb-3">
                <ChapterTitleEditor
                  key={chapter.id}
                  chapter={chapter}
                  onCancel={() => setEditingTitle(false)}
                  onSaved={(saved) => {
                    setChapter((c) => ({ ...c, ...saved }))
                    setChapters((list) => list.map((c) => (c.id === saved.id ? { ...c, ...saved } : c)))
                    setEditingTitle(false)
                  }}
                />
              </div>
            )}

            {!chapter.hasTranslation ? (
              <div className="space-y-3 py-10 text-center text-text-muted">
                <p>
                  ตอนนี้ยังไม่ได้แปล · ให้ AI แปลได้ที่{' '}
                  <a className="text-brand underline" href={`#/s/${series.id}`}>
                    หน้าเรื่อง
                  </a>
                </p>
                {!chapter.hasEdit && (
                  <Button variant="translator" icon={Keyboard} disabled={busy} onClick={startManual}>
                    แปลเอง (ไม่ใช้ AI)
                  </Button>
                )}
              </div>
            ) : (
              <>
                {!aligned && (
                  <Notice type="warn">
                    ย่อหน้าไม่ตรงกับต้นฉบับ ({chapter.paragraphs.sourceCount} → {chapter.paragraphs.translationCount}) จึงวางคู่กันไม่ได้
                    · แก้ทีละย่อหน้าได้ แต่ควรกดแปลใหม่ที่หน้าเรื่อง
                  </Notice>
                )}
                {progress && (
                  <div className="mt-2 rounded-md border border-translator/40 bg-translator-soft p-3 text-sm">
                    <p className="mb-1 font-medium">
                      แปลเอง (ไม่ใช้ AI): แปลแล้ว {progress.done}/{progress.total} ย่อหน้า
                      {progress.untranslated.length > 0 && (
                        <button
                          type="button"
                          className="ml-2 cursor-pointer text-translator underline"
                          onClick={() => {
                            setEditing(progress.untranslated[0])
                            jumpTo(progress.untranslated[0])
                          }}
                        >
                          ไปย่อหน้าที่ยังไม่แปล
                        </button>
                      )}
                    </p>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-surface"
                      role="progressbar"
                      aria-valuenow={progress.done}
                      aria-valuemax={progress.total}
                    >
                      <div className="h-full bg-translator" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-text-muted">คลิกย่อหน้าเพื่อพิมพ์ · Enter = บันทึกแล้วไปย่อหน้าถัดไป · คลิกที่อื่น = บันทึกให้เอง</p>
                  </div>
                )}
                {chapter.manual && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    {chapter.aiTranslation ? (
                      <Button size="sm" icon={Combine} disabled={busy} onClick={() => mergeAction('merge', 'รวมกับฉบับ AI แล้ว')}>
                        รวมกับฉบับ AI ที่มีอยู่ (0 คำขอ)
                      </Button>
                    ) : (
                      <Button size="sm" icon={Sparkles} disabled={busy || Boolean(runner.running)} onClick={translateRest}>
                        แปลที่เหลือด้วย AI
                      </Button>
                    )}
                  </div>
                )}
                {chapter.merged && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-translator/40 p-2 text-sm">
                    <span className="min-w-0 flex-1">รวมที่แปลเองกับฉบับ AI แล้ว · ย่อหน้าที่พิมพ์เองติดป้าย “แก้แล้ว”</span>
                    <Button size="sm" icon={Undo2} disabled={busy} onClick={() => mergeAction('unmerge', 'ย้อนการรวมแล้ว กลับเป็นแปลเอง')}>
                      ย้อนการรวม
                    </Button>
                  </div>
                )}
                {runner.running && (
                  <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-info/30 bg-info-soft p-2 text-sm">
                    <Loader2 size={18} className="animate-spin text-info" aria-hidden="true" />
                    <span className="min-w-0 flex-1">AI กำลังแปลที่เหลือ · {elapsed} วิ · พิมพ์ต่อได้ ระบบรวมจากที่บันทึกล่าสุด · ออกจากหน้านี้ = หยุดแปล</span>
                    <Button size="sm" icon={Square} onClick={runner.stop}>
                      หยุด
                    </Button>
                  </div>
                )}
                {runner.error && (
                  <div className="mt-2">
                    <Notice type="error" onClose={runner.clearError}>
                      {runner.error} · ที่คุณพิมพ์ไว้ยังอยู่ครบ
                    </Notice>
                  </div>
                )}
                <RefineBar refine={chapter.refine} r={refine} className="mt-2" />
                <ol className="mt-2 space-y-1">
                  {pairs.map((pair, i) => {
                    const flags = flagsAt(i)
                    const isEditing = editing === i
                    return (
                      <li
                        key={i}
                        id={`desk-p-${i}`}
                        className={`grid gap-x-4 gap-y-1 rounded-md p-2 md:grid-cols-2 ${flags.length ? 'bg-accent-soft/60' : isEditing ? 'bg-translator-soft' : 'hover:bg-surface-2'}`}
                      >
                        <p lang="en" className="text-sm text-text-muted" style={{ lineHeight: 1.6 }}>
                          <span className="mr-1 font-mono text-xs opacity-60">{i}</span>
                          {pair.source ? <HighlightedSource text={pair.source} terms={terms} /> : '—'}
                        </p>
                        <div lang="th" className="min-w-0">
                          {isEditing ? (
                            <ParagraphEditor
                              initial={untranslated.has(i) ? '' : pair.translation}
                              autosave={Boolean(chapter.manual || chapter.merged)}
                              suggest={() => suggestParagraph(i)}
                              placeholder={untranslated.has(i) ? 'พิมพ์คำแปลย่อหน้านี้' : undefined}
                              busy={busy}
                              onSave={(text) => saveParagraph(i, { text })}
                              onRevert={
                                chapter.manual
                                  ? untranslated.has(i)
                                    ? null
                                    : () => saveParagraph(i, { revert: true })
                                  : edited.has(i)
                                    ? () => saveParagraph(i, { revert: true })
                                    : null
                              }
                              revertLabel={chapter.manual ? 'ล้างย่อหน้านี้ (กลับเป็นยังไม่แปล)' : undefined}
                              onCancel={() => setEditing(null)}
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEditing(i)}
                              title="คลิกเพื่อแก้"
                              className="w-full cursor-text rounded text-left font-reading"
                              style={{ lineHeight: 1.7 }}
                            >
                              {untranslated.has(i) ? <span className="italic text-text-muted">— ยังไม่แปล คลิกเพื่อพิมพ์ —</span> : pair.translation}
                            </button>
                          )}
                          <ParagraphBadges edited={edited.has(i)} flags={flags} />
                          {refineAt.has(i) && <RefineSuggestion item={refineAt.get(i)} current={pair.translation} r={refine} />}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </>
            )}
          </>
        )}
      </section>

      {/* ขวา: ศัพท์ · จุดที่ต้องตรวจ · โมเดล */}
      <aside aria-label="ข้อมูลประกอบ" className={`border-t border-border p-4 text-sm lg:border-t-0 lg:border-l ${COLUMN}`}>
        {chapter && (
          <div className="space-y-5">
            <section>
              <h2 className="mb-2 font-semibold">จุดที่ต้องตรวจ</h2>
              {chapter.flags?.length || chapter.leftovers?.length || chapter.avoidHits?.length || chapter.styleHits?.length || chapter.error ? (
                <ul className="space-y-2">
                  {chapter.error && (
                    <li className="flex gap-1 text-danger">
                      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {chapter.error}
                    </li>
                  )}
                  {chapter.flags.map((f) => (
                    <li key={f.id} className="rounded-md border border-accent/60 bg-accent-soft p-2">
                      <button type="button" onClick={() => jumpTo(f.paragraphIndex)} className="block w-full cursor-pointer text-left">
                        <span className="font-medium">
                          ย่อหน้า {f.paragraphIndex}: {flagLabel(f.reason)}
                        </span>
                        {f.note && <span className="block">“{f.note}”</span>}
                        <span className="mt-1 line-clamp-2 block text-xs text-text-muted">{f.excerpt}</span>
                      </button>
                      <Button size="sm" variant="ghost" icon={Check} className="mt-1" disabled={busy} onClick={() => resolveFlag(f)}>
                        ดูแล้ว ไม่ต้องแก้
                      </Button>
                    </li>
                  ))}
                  {chapter.avoidHits?.map((h) => (
                    <li key={`avoid:${h.word}`} className="flex gap-1">
                      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
                      <span>
                        ใช้คำต้องห้าม “{h.word}”{h.count > 1 ? ` ×${h.count}` : ''} · Glossary ให้ใช้ “{h.target}” ({h.source})
                      </span>
                    </li>
                  ))}
                  {chapter.styleHits?.map((h) => (
                    <li key={`style:${h.word}`} className="flex gap-1 text-text-muted">
                      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                      <span>
                        สำนวนแปล “{h.word}” ×{h.count} · {h.hint}
                      </span>
                    </li>
                  ))}
                  {chapter.leftovers?.map((l) => (
                    <li key={`${l.type}:${l.text}`} className="flex gap-1">
                      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
                      คำหลุด ({l.type}) “{l.text}” บรรทัด {l.line}
                      {l.count > 1 ? ` ×${l.count}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-text-muted">ไม่มีจุดค้าง</p>
              )}
            </section>

            <section>
              <h2 className="mb-1 font-semibold">ศัพท์ในตอนนี้ ({terms.length})</h2>
              <p className="mb-2 text-xs text-text-muted">ที่มี ⚠ = ไม่เจอคำแปลนี้ในตอน (อาจแปลไม่ตรง Glossary)</p>
              <ul className="space-y-1">
                {terms.map((t) => {
                  const status = glossaryStatus(t)
                  return (
                    <li key={t.id} className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="text-text-muted">{t.source}</span> → {t.target}
                        {!t.used && (
                          <span className="ml-1 text-danger" title="ไม่เจอคำแปลนี้ในตอน">
                            ⚠
                          </span>
                        )}
                      </span>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${status.className}`}>{status.label}</span>
                    </li>
                  )
                })}
              </ul>
              <a href={`#/s/${series.id}/glossary`} className="mt-2 inline-block text-translator underline">
                เปิดตาราง Glossary
              </a>
            </section>

            <SummaryEditor
              key={chapter.id}
              chapter={chapter}
              onSaved={(summary) => setChapter((c) => ({ ...c, summary }))}
              onError={setError}
            />

            {chapter.model && (
              <section className="text-text-muted">
                <h2 className="mb-1 font-semibold text-text">โมเดล</h2>
                <p>{chapter.model}</p>
                {chapter.translatedAt && <p>แปลเมื่อ {new Date(chapter.translatedAt).toLocaleString('th-TH')}</p>}
                {chapter.hasEdit && <p>มีฉบับแก้ (ฉบับ AI ยังเก็บไว้)</p>}
              </section>
            )}
          </div>
        )}
      </aside>
      {dialog}
      {toast}
    </div>
  )
}

export default Desk
