import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookA,
  BookOpen,
  Check,
  Download,
  Flag,
  Loader2,
  PanelsTopLeft,
  Keyboard,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react'
import { API_BASE, apiRequest } from '../api'
import { useConfirm } from '../lib/useConfirm'
import QueuePanel from '../components/QueuePanel'
import SeriesForm from '../components/SeriesForm'
import { Button, ChapterStatus, Cover, IconButton, Notice, Spinner } from '../components/ui'
import { navigate, readPath } from '../lib/router'
import { timeTH } from '../lib/quota'
import { useQueue } from '../lib/useQueue'
import { useElapsed, useTranslateRunner } from '../lib/useTranslateRunner'
import { attemptText } from '../lib/attempt'
import { hasNumber, shortLabel } from '../lib/chapters'
import ChapterTitleEditor from '../components/ChapterTitleEditor'
import { saveCoverChange } from '../lib/cover'
import ModelSelect from '../components/ModelSelect'
import { mergeQuestion } from '../lib/merge'

// 02 หน้าเรื่อง: นักอ่าน = ปุ่มอ่านต่อ + ตอนที่พร้อมอ่าน · นักแปล = ทุกตอน + สั่งแปล + จัดการเรื่อง
function SeriesPage({ seriesId, mode, route }) {
  const [series, setSeries] = useState(null)
  const [chapters, setChapters] = useState(null)
  const [editingId, setEditingId] = useState(null) // ตอนที่กำลังแก้ชื่อ
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // ฟอร์มแก้เรื่อง หรือ null
  const [synopsisOpen, setSynopsisOpen] = useState(false)
  // โมเดลสำหรับการแปลทีละตอนจากหน้านี้ ('' = ตามที่ตั้งไว้ในเรื่อง) · เฟส 3 ก้อน D
  const [modelChoice, setModelChoice] = useState('')
  const translator = mode === 'translator'

  const load = useCallback(
    () =>
      Promise.all([apiRequest(`/series/${seriesId}`), apiRequest(`/series/${seriesId}/chapters`)]).then(
        ([s, list]) => {
          setSeries(s)
          setChapters(list)
        },
        (err) => setError(err.message)
      ),
    [seriesId]
  )

  useEffect(() => {
    let cancelled = false
    Promise.all([apiRequest(`/series/${seriesId}`), apiRequest(`/series/${seriesId}/chapters`)]).then(
      ([s, list]) => {
        if (cancelled) return
        setSeries(s)
        setChapters(list)
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId])

  const runner = useTranslateRunner({
    onChapterDone: ({ chapter }) =>
      chapter && setChapters((list) => list?.map((c) => (c.id === chapter.id ? { ...c, ...chapter } : c))),
    onFinished: load,
  })
  const elapsed = useElapsed(runner.running?.startedAt)
  const queue = useQueue(seriesId, { onProgress: load })
  const [dismissedRun, setDismissedRun] = useState('')
  const [dialog, confirm] = useConfirm()

  const pending = (chapters ?? []).filter((c) => !c.hasTranslation && !['translating', 'queued'].includes(c.status))

  // แปลหลายตอนผ่านคิวบน server (ปิดหน้าได้ · โควตาหมดก็รอแล้วทำต่อเอง) · ask = ถามยืนยันพร้อมบอกจำนวนคำขอ
  const startQueue = async (ids, { ask = true } = {}) => {
    if (!ids.length) return
    if (ask) {
      let quotaLine = ''
      try {
        const quota = await apiRequest('/quota')
        quotaLine = ` (วันนี้เหลือ ${quota.remainingQuality} คำขอ รีเซ็ต ${timeTH(quota.resetAt)} น.)`
      } catch {
        // ถามโควตาไม่ได้ก็ยังให้เริ่มได้
      }
      let requests = ids.length
      try {
        requests = (await apiRequest(`/series/${seriesId}/queue/estimate`, { method: 'POST', body: { chapterIds: ids } })).requests
      } catch {
        // ประมาณไม่ได้ → บอกแบบมากสุด (ตอนละ 1 คำขอ)
      }
      const ok = await confirm({
        title: `แปล ${ids.length} ตอนผ่านคิว?`,
        lines: [
          `ใช้ประมาณ ${requests} คำขอ${quotaLine} เพราะส่งรวดละ ${queue.status?.batchSize ?? 3} ตอนในคำขอเดียว · ถ้าถูกบล็อกหรือสลับโมเดลอาจใช้มากกว่านี้`,
          'ปิดหน้านี้ได้ ระบบแปลต่อเองบน server ตามลำดับตอน',
          'ถ้าโควตาหมด คิวจะรอแล้วแปลต่อเองหลังรีเซ็ต',
          'ยกเลิกคิวทีหลังได้ ตอนที่แปลเสร็จแล้วไม่หาย',
        ],
        confirmLabel: `เข้าคิว ${ids.length} ตอน`,
        cancelLabel: 'ยังไม่แปล',
      })
      if (!ok) return
    }
    setDismissedRun('')
    await queue.start(ids)
    load()
  }

  const cancelQueue = async () => {
    const ok = await confirm({
      title: 'ยกเลิกคิวแปล?',
      lines: [
        'ตอนที่แปลเสร็จแล้วยังอยู่ครบ',
        'ตอนที่ยังไม่ได้แปลกลับเป็น “ยังไม่แปล” (เข้าคิวใหม่ได้)',
        'คำขอที่กำลังส่งอยู่อาจถูกนับโควตาไปแล้ว',
      ],
      confirmLabel: 'ยกเลิกคิว',
      cancelLabel: 'ให้แปลต่อ',
    })
    if (!ok) return
    await queue.cancel()
    load()
  }

  // มาจากหน้าเพิ่มตอนแบบ "บันทึกแล้วแปลเลย" → เริ่มแปลทันทีครั้งเดียว
  const autoStarted = useRef(false)
  const autoTranslate = route.query.get('translate') === '1'
  useEffect(() => {
    if (!autoTranslate || !chapters || autoStarted.current || !translator) return
    autoStarted.current = true
    navigate(`/s/${seriesId}`, { replace: true })
    startQueue(pending.map((c) => c.id), { ask: false })
  }, [autoTranslate, chapters, translator, seriesId, pending]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !series) return <Notice type="error">{error}</Notice>
  if (!series || !chapters) return <Spinner />

  const ready = chapters.filter((c) => c.hasTranslation)
  const visible = translator ? chapters : ready
  const resume =
    (series.lastRead && ready.find((c) => c.id === series.lastRead.chapterId)) ||
    ready.find((c) => !c.readAt) ||
    ready[0]

  const model = modelChoice || undefined
  // เฟส 3.8 B: แปลเอง (ไม่ใช้ AI · 0 คำขอ) → ไปโต๊ะนักแปลที่ตอนนี้
  const startManual = async (chapter) => {
    try {
      await apiRequest(`/chapters/${chapter.id}/manual`, { method: 'POST' })
      navigate(`/s/${seriesId}/desk?ch=${chapter.id}`)
    } catch (err) {
      setError(err.message)
    }
  }
  const translateOne = async (chapter) => {
    // เฟส 3.9 A: ตอนที่แปลเองอยู่ → รวมกัน (ที่พิมพ์เองเก็บไว้ ที่เหลือใช้ของ AI)
    if (chapter.manual) {
      if (!(await confirm(mergeQuestion(chapter)))) return
      return runner.run([chapter.id], chapter.partialCount ? { resume: true, model } : { force: true, model })
    }
    // มีคำแปลค้าง (เฟส 3 ก้อน C) → แปลต่อจากตรงนั้น ไม่เริ่มใหม่
    if (!chapter.hasTranslation && chapter.partialCount) return runner.run([chapter.id], { resume: true, model })
    if (chapter.hasTranslation) {
      const ok = await confirm({
        title: `แปล “${chapter.titleTh ?? chapter.title}” ใหม่?`,
        lines: [
          'ใช้ประมาณ 1 คำขอ (บทยาวหรือถูกบล็อกอาจมากกว่านี้)',
          'คำแปลเดิมของ AI ถูกแทน กู้คืนไม่ได้',
          chapter.merged
            ? 'ย่อหน้าที่คุณพิมพ์หรือแก้เองยังอยู่ ที่เหลือใช้ฉบับ AI ใหม่'
            : chapter.hasEdit && 'ฉบับที่คุณแก้ไว้ยังแสดงอยู่ (อยากเห็นฉบับ AI ใหม่ กด “ทิ้งที่แก้ทั้งตอน” ในโต๊ะนักแปล)',
        ],
        confirmLabel: 'แปลใหม่',
        cancelLabel: 'ใช้คำแปลเดิม',
      })
      if (!ok) return
    }
    runner.run([chapter.id], { force: chapter.hasTranslation, model })
  }

  // ข้ามย่อหน้าที่ติดบล็อก (เก็บต้นฉบับไว้ + แจ้งเตือนในตอน) แล้วแปลส่วนที่เหลือ
  const skipAndResume = async (chapter) => {
    const ok = await confirm({
      title: 'ข้ามย่อหน้าที่ Gemini ไม่ยอมแปล?',
      lines: [
        'ย่อหน้านั้นเป็นภาษาอังกฤษไว้ก่อน มีป้ายเตือนในตอน และแก้เป็นไทยเองได้',
        'ระบบแปลย่อหน้าที่เหลือต่อ ใช้ประมาณ 1 คำขอ',
      ],
      confirmLabel: 'ข้ามแล้วแปลต่อ',
    })
    if (!ok) return
    runner.run([chapter.id], { resume: true, skip: true, model })
  }

  // ทิ้งคำแปลค้าง แล้วแปลใหม่ทั้งตอน
  const restartChapter = async (chapter) => {
    const ok = await confirm({
      title: 'เริ่มแปลใหม่ทั้งตอน?',
      lines: [`คำแปลค้าง ${chapter.partialCount} ย่อหน้าหายถาวร กู้คืนไม่ได้`, 'ใช้ประมาณ 1 คำขอ'],
      confirmLabel: 'ทิ้งแล้วแปลใหม่',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/chapters/${chapter.id}/partial`, { method: 'DELETE' })
      runner.run([chapter.id], { force: true, model })
    } catch (err) {
      setError(err.message)
    }
  }

  const deleteChapter = async (chapter) => {
    const ok = await confirm({
      title: `ลบ “${chapter.titleTh ?? chapter.title}”?`,
      lines: ['ต้นฉบับ คำแปล และจุดที่แก้ของตอนนี้หายถาวร', 'กู้คืนไม่ได้ ต้องเพิ่มตอนใหม่', 'ไม่ใช้คำขอ'],
      confirmLabel: 'ลบตอนนี้',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/chapters/${chapter.id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const saveSeries = async () => {
    try {
      const updated = await apiRequest(`/series/${seriesId}`, {
        method: 'PUT',
        body: {
          name: editing.name.trim(),
          genres: editing.genres,
          styleNote: editing.styleNote,
          synopsis: editing.synopsis,
          modelPref: editing.modelPref ?? '',
          rights: editing.rights ?? 'private',
        },
      })
      const withCover = await saveCoverChange(seriesId, editing.cover)
      setSeries((s) => ({ ...s, ...updated, ...withCover }))
      setEditing(null)
    } catch (err) {
      setError(err.message)
    }
  }

  // โน้ตสไตล์ที่ระบบเสนอ (เฟส 3): ใช้ = ตั้งเป็นโน้ตสไตล์ของเรื่อง · ทิ้ง = ไม่ขอใหม่
  const answerStyleSuggestion = async (accept) => {
    try {
      const updated = await apiRequest(`/series/${seriesId}/style-suggestion${accept ? '/accept' : ''}`, {
        method: accept ? 'POST' : 'DELETE',
      })
      setSeries((s) => ({ ...s, ...updated }))
    } catch (err) {
      setError(err.message)
    }
  }

  const deleteSeries = async () => {
    const ok = await confirm({
      title: `ลบเรื่อง “${series.name}” ทั้งเรื่อง?`,
      lines: [`ตอน ${chapters.length} ตอน คำแปล และศัพท์ ${series.entryCount} คำ หายถาวร`, 'กู้คืนไม่ได้', 'ไม่ใช้คำขอ'],
      confirmLabel: 'ลบทั้งเรื่อง',
      cancelLabel: 'เก็บไว้',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/series/${seriesId}`, { method: 'DELETE' })
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.message)
    }
  }

  const running = runner.running
  const runningChapter = running && chapters.find((c) => c.id === running.chapterId)

  return (
    <div className="space-y-5">
      {dialog}
      <a href="#/" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> ห้องสมุด
      </a>

      {editing ? (
        <section className="space-y-4 rounded-xl border border-translator/40 bg-surface p-4">
          <h1 className="text-lg font-semibold">แก้ข้อมูลเรื่อง</h1>
          <SeriesForm value={editing} onChange={setEditing} series={series} />
          <p className="text-sm text-text-muted">เปลี่ยนแนวเรื่อง/สไตล์การเขียน มีผลกับตอนที่แปลหลังจากนี้</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="translator" onClick={saveSeries} disabled={!editing.name.trim()}>
              บันทึก
            </Button>
            <Button onClick={() => setEditing(null)}>ยกเลิก</Button>
            <Button variant="danger" icon={Trash2} className="ml-auto" onClick={deleteSeries}>
              ลบเรื่องนี้
            </Button>
          </div>
        </section>
      ) : (
        <section className="flex gap-4">
          <Cover series={series} className="w-20 text-2xl sm:w-28" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <h1 className="min-w-0 flex-1 text-xl font-semibold break-words sm:text-2xl">{series.name}</h1>
              {translator && (
                <IconButton
                  label="แก้ข้อมูลเรื่อง"
                  icon={Pencil}
                  onClick={() =>
                    setEditing({
                      name: series.name,
                      genres: series.genres,
                      styleNote: series.styleNote ?? '',
                      synopsis: series.synopsis ?? '',
                      modelPref: series.modelPref ?? '',
                      rights: series.rights ?? 'private',
                    })
                  }
                />
              )}
            </div>
            {series.genres.length > 0 && <p className="text-sm text-text-muted">{series.genres.join(' · ')}</p>}
            <p className="mt-1 text-sm text-text-muted">
              {translator ? `แปลแล้ว ${ready.length}/${chapters.length} ตอน · ศัพท์ ${series.entryCount} คำ` : `${ready.length} ตอน`}
            </p>
          </div>
        </section>
      )}

      {!editing && series.synopsis && (
        <section aria-label="เรื่องย่อ">
          <p className={`text-[0.95rem] leading-relaxed whitespace-pre-line text-text ${synopsisOpen ? '' : 'line-clamp-3'}`}>{series.synopsis}</p>
          {(series.synopsis.length > 160 || series.synopsis.split(/\n/).length > 3) && (
            <button
              type="button"
              onClick={() => setSynopsisOpen((v) => !v)}
              className="mt-1 min-h-11 sm:min-h-9 cursor-pointer text-sm text-text-muted underline hover:text-text"
            >
              {synopsisOpen ? 'ย่อลง' : 'แสดงเพิ่มเติม'}
            </button>
          )}
        </section>
      )}

      {resume && (
        <Button variant="brand" size="lg" icon={BookOpen} className="w-full sm:w-auto" onClick={() => navigate(readPath(resume))}>
          <span className="truncate">
            {series.lastRead?.chapterId === resume.id ? 'อ่านต่อ' : 'เริ่มอ่าน'}: {resume.titleTh ?? resume.title}
          </span>
        </Button>
      )}

      {translator && !editing && series.styleSuggestion && (
        <section aria-label="สไตล์การเขียนที่ระบบเสนอ" className="space-y-2 rounded-xl border border-info/30 bg-info-soft p-4 text-sm">
          <h2 className="flex items-center gap-1 font-semibold">
            <Sparkles size={16} aria-hidden="true" /> ระบบเสนอสไตล์การเขียนให้เรื่องนี้
          </h2>
          <p className="text-text-muted">
            AI ดูจากตอนแรกที่แปลว่าเรื่องนี้บรรยายแบบไหน บรรยากาศเป็นอย่างไร ถ้ากด “ใช้” จะส่งให้ AI ทุกครั้งที่แปลตอนถัดไป (แก้ทีหลังได้ที่ปุ่มแก้ข้อมูลเรื่อง)
          </p>
          <p className="whitespace-pre-line rounded-md bg-surface p-3 text-text">{series.styleSuggestion}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="translator" icon={Check} onClick={() => answerStyleSuggestion(true)}>
              ใช้สไตล์นี้
            </Button>
            <Button size="sm" onClick={() => answerStyleSuggestion(false)}>
              ทิ้ง
            </Button>
          </div>
        </section>
      )}

      {translator && (
        <section aria-label="ขั้นตอนนักแปล" className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="translate-model" className="text-text-muted">
              แปลทีละตอนด้วย
            </label>
            <ModelSelect
              id="translate-model"
              className="w-auto max-w-full py-1 text-sm"
              value={modelChoice}
              onChange={setModelChoice}
              firstLabel={`ตามที่ตั้งไว้ในเรื่อง (${series.modelPref ? 'เลือกไว้ตัวเดียว' : 'อัตโนมัติ'})`}
              withAuto
            />
          </div>
          <ol className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <li className="rounded-md bg-surface-2 p-2">
              <span className="font-medium">1. เพิ่มตอน</span> · มี {chapters.length} ตอน
            </li>
            <li className="rounded-md bg-surface-2 p-2">
              <span className="font-medium">2. สั่งแปล AI</span> · รอแปล {pending.length} ตอน
            </li>
            <li className="rounded-md bg-surface-2 p-2">
              <span className="font-medium">3. ตรวจคำแปล & ศัพท์</span> · รอตรวจ {series.trialCount} คำ
              {series.flagCount > 0 && ` · นักอ่านแจ้ง ${series.flagCount} จุด`}
            </li>
          </ol>
          <div className="flex flex-wrap gap-2">
            {ready.length > 0 && (
              <Button variant="translator" icon={PanelsTopLeft} onClick={() => navigate(`/s/${seriesId}/desk`)}>
                โต๊ะนักแปล
              </Button>
            )}
            <Button icon={Plus} onClick={() => navigate(`/s/${seriesId}/add`)}>
              เพิ่มตอน
            </Button>
            <Button
              variant={ready.length > 0 ? 'outline' : 'translator'}
              icon={Play}
              disabled={!pending.length || Boolean(running) || queue.active}
              onClick={() => startQueue(pending.map((c) => c.id))}
            >
              แปลที่เหลือทั้งหมด{' '}
              {pending.length > 0 && `(${pending.length} ตอน · ~${queue.status?.estimate.untranslatedRequests ?? pending.length} คำขอ)`}
            </Button>
            <Button icon={BookA} onClick={() => navigate(`/s/${seriesId}/glossary`)}>
              ศัพท์ (Glossary)
            </Button>
            {ready.length > 0 && (
              <span className="inline-flex items-center gap-1 text-sm">
                <Download size={16} className="text-text-muted" aria-hidden="true" />
                ส่งออกรวมเล่ม {ready.length} ตอน:
                <a className="rounded px-1 text-translator underline" href={`${API_BASE}/series/${seriesId}/export?format=txt`} download>
                  .txt
                </a>
                <a className="rounded px-1 text-translator underline" href={`${API_BASE}/series/${seriesId}/export?format=md`} download>
                  .md
                </a>
              </span>
            )}
          </div>
        </section>
      )}

      {running && (
        <div
          role="status"
          className="sticky top-16 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm"
        >
          <Loader2 size={18} className="animate-spin text-info" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            กำลังแปล {shortLabel(runningChapter)}
            {running.ids.length > 1 && ` (${running.index + 1}/${running.ids.length})`}
            {running.part && ` · บทยาว ส่วนที่ ${running.part.index}/${running.part.total}`} · {elapsed} วิ ·{' '}
            {running.chars.toLocaleString('th-TH')} ตัวอักษร
            {running.attempt && <span className="block text-xs">{attemptText(running.attempt)}</span>}
            {running.resume && (
              <span className="block text-xs">
                ถูกบล็อกที่ย่อหน้า {running.resume.count + 1}/{running.resume.total} → เก็บที่แปลแล้วไว้ และแปลต่ออัตโนมัติ
              </span>
            )}
            <span className="block text-xs text-text-muted">
              ปิดหรือออกจากหน้านี้ = หยุดแปล · อยากปิดหน้าได้ ใช้ “แปลที่เหลือทั้งหมด” (แปลต่อบน server)
            </span>
          </span>
          <Button size="sm" icon={Square} onClick={runner.stop}>
            หยุด
          </Button>
        </div>
      )}

      {queue.status && translator && JSON.stringify(queue.status.run) !== dismissedRun && (
        <QueuePanel
          status={queue.status}
          chapters={chapters}
          onCancel={cancelQueue}
          onDismiss={() => setDismissedRun(JSON.stringify(queue.status.run))}
        />
      )}
      {queue.error && (
        <Notice type="error" onClose={() => queue.setError('')}>
          {queue.error}
        </Notice>
      )}
      {runner.error && (
        <Notice type="error" onClose={runner.clearError}>
          <span className="block">{runner.error}</span>
          <FailureActions
            failure={runner.failure}
            chapter={chapters.find((c) => c.id === runner.failure?.chapterId)}
            busy={Boolean(running)}
            onResume={(c) => runner.run([c.id], { resume: true, model })}
            onSkip={skipAndResume}
            onAuto={(c, options) => runner.run([c.id], { ...options, model: 'auto' })}
          />
        </Notice>
      )}
      {error && (
        <Notice type="error" onClose={() => setError('')}>
          {error}
        </Notice>
      )}

      <section>
        <h2 className="mb-2 font-semibold">ตอนทั้งหมด</h2>
        {visible.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-text-muted">
            {translator ? 'ยังไม่มีตอน กด “เพิ่มตอน” เพื่อเริ่ม' : 'ยังไม่มีตอนที่แปลพร้อมอ่าน'}
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {visible.map((chapter) => {
              const isRunning = running?.chapterId === chapter.id
              const shown = isRunning ? { ...chapter, status: 'translating' } : chapter
              // โหมดนักแปล: ตอนที่แก้แล้วย่อมแปลแล้ว → แสดงแค่ป้าย "แก้แล้ว" ไม่ซ้อน "แปลแล้ว"
              const showStatus = !(translator && chapter.hasEdit && shown.status === 'done' && !chapter.error)
              if (editingId === chapter.id) {
                return (
                  <li key={chapter.id} className="p-2">
                    <ChapterTitleEditor
                      chapter={chapter}
                      onCancel={() => setEditingId(null)}
                      onSaved={(saved) => {
                        setChapters((list) => list.map((c) => (c.id === saved.id ? { ...c, ...saved } : c)))
                        setEditingId(null)
                      }}
                    />
                  </li>
                )
              }
              return (
                <li key={chapter.id} className="flex items-center gap-2 px-3 py-1">
                  <a
                    href={chapter.hasTranslation ? `#${readPath(chapter)}` : undefined}
                    aria-disabled={!chapter.hasTranslation}
                    className={`flex min-h-12 min-w-0 flex-1 items-center gap-3 ${chapter.hasTranslation ? 'hover:text-brand' : 'cursor-default'}`}
                  >
                    {/* เลขบทจริง (ตอนนำไม่มีเลข) แทนลำดับแถว */}
                    <span className="w-8 shrink-0 text-right text-sm text-text-muted tabular-nums">
                      {hasNumber(chapter) ? chapter.number : ''}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 sm:line-clamp-1">{chapter.titleTh ?? chapter.title}</span>
                      {translator && chapter.titleTh && (
                        <span className="block truncate text-xs text-text-muted">{chapter.title}</span>
                      )}
                      {showStatus && (
                        <span className="block sm:hidden">
                          <ChapterStatus chapter={shown} mode={mode} />
                        </span>
                      )}
                      {translator && chapter.error && ['failed', 'done'].includes(chapter.status) && (
                        <span className="block truncate text-xs text-danger">{chapter.error}</span>
                      )}
                      {translator && !chapter.hasTranslation && chapter.partialCount > 0 && !isRunning && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          <Button
                            size="sm"
                            variant="translator"
                            disabled={Boolean(running)}
                            onClick={() => runner.run([chapter.id], { resume: true, model })}
                          >
                            แปลต่อ
                          </Button>
                          <Button size="sm" disabled={Boolean(running)} onClick={() => skipAndResume(chapter)}>
                            ข้ามย่อหน้าที่ติดแล้วแปลต่อ
                          </Button>
                          <Button size="sm" variant="ghost" disabled={Boolean(running)} onClick={() => restartChapter(chapter)}>
                            เริ่มใหม่ทั้งตอน
                          </Button>
                        </span>
                      )}
                      {translator && (chapter.hasEdit || chapter.flagCount > 0) && (
                        <span className="mt-0.5 flex flex-wrap gap-1 text-xs">
                          {chapter.hasEdit && (
                            <span className="rounded-full bg-translator-soft px-2 text-translator">{chapter.manual ? 'แปลเอง' : 'แก้แล้ว'}</span>
                          )}
                          {chapter.flagCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2">
                              <Flag size={11} aria-hidden="true" /> นักอ่านแจ้ง {chapter.flagCount}
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                    {showStatus && (
                      <span className="hidden sm:inline">
                        <ChapterStatus chapter={shown} mode={mode} />
                      </span>
                    )}
                  </a>
                  {translator && (
                    <div className="flex shrink-0">
                      <IconButton
                        label={`แก้ชื่อ ${chapter.titleTh ?? chapter.title}`}
                        icon={Pencil}
                        className="text-text-muted"
                        onClick={() => setEditingId(chapter.id)}
                      />
                      {!chapter.hasTranslation && !chapter.hasEdit && (
                        <IconButton
                          label={`แปลเอง (ไม่ใช้ AI) ${chapter.title}`}
                          icon={Keyboard}
                          disabled={isRunning || ['queued', 'translating'].includes(chapter.status)}
                          className="text-text-muted disabled:opacity-30"
                          onClick={() => startManual(chapter)}
                        />
                      )}
                      {/* ตอนที่แปลเองอยู่: กลับไปแปลต่อ/แก้ที่โต๊ะนักแปล */}
                      {chapter.manual && chapter.hasEdit && (
                        <IconButton
                          label={`แปลเองต่อ ${chapter.title}`}
                          icon={Keyboard}
                          className={chapter.manualCounts && chapter.manualCounts.done < chapter.manualCounts.total ? 'text-translator' : 'text-text-muted'}
                          onClick={() => navigate(`/s/${seriesId}/desk?ch=${chapter.id}`)}
                        />
                      )}
                      <IconButton
                        label={chapter.manual ? `แปลที่เหลือด้วย AI ${chapter.title}` : chapter.hasTranslation ? `แปลใหม่ ${chapter.title}` : `แปล ${chapter.title}`}
                        icon={chapter.hasTranslation && !chapter.manual ? RotateCcw : Sparkles}
                        disabled={Boolean(running) || ['queued', 'translating'].includes(chapter.status)}
                        className="disabled:opacity-30"
                        onClick={() => translateOne(chapter)}
                      />
                      <IconButton
                        label={`ลบ ${chapter.title}`}
                        icon={Trash2}
                        disabled={isRunning || chapter.status === 'translating'}
                        className="text-text-muted disabled:opacity-30"
                        onClick={() => deleteChapter(chapter)}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

// ปุ่มทางไปต่อใต้ข้อความ error: มีคำแปลค้าง → แปลต่อ/ข้ามย่อหน้าที่ติด · โมเดลที่เลือกใช้ไม่ได้ → ใช้อัตโนมัติครั้งนี้
function FailureActions({ failure, chapter, busy, onResume, onSkip, onAuto }) {
  if (!failure || !chapter) return null
  const hasPartial = Boolean(failure.partial) && !chapter.hasTranslation
  if (!hasPartial && !failure.modelUnavailable) return null
  return (
    <span className="mt-2 flex flex-wrap gap-2">
      {hasPartial && (
        <>
          <Button size="sm" variant="translator" disabled={busy} onClick={() => onResume(chapter)}>
            แปลต่อ ({failure.partial.count}/{failure.partial.total} ย่อหน้าแล้ว)
          </Button>
          <Button size="sm" disabled={busy} onClick={() => onSkip(chapter)}>
            ข้ามย่อหน้าที่ติดแล้วแปลต่อ
          </Button>
        </>
      )}
      {failure.modelUnavailable && (
        <Button size="sm" variant="translator" disabled={busy} onClick={() => onAuto(chapter, failure.options)}>
          ใช้อัตโนมัติครั้งนี้
        </Button>
      )}
    </span>
  )
}

export default SeriesPage
