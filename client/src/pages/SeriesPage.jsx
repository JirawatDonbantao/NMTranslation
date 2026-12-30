import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Check, Download, Loader2, MessageSquare, PanelsTopLeft, Plus, ShieldAlert, Sparkles, Square, Trash2 } from 'lucide-react'
import { apiRequest, peek } from '../api'
import DownloadSheet from '../components/DownloadSheet'
import { useConfirm } from '../lib/useConfirm'
import QueuePanel from '../components/QueuePanel'
import SeriesForm from '../components/SeriesForm'
import { Button, Cover, CoverWash, LoadError, Notice, Progress, PageSkeleton } from '../components/ui'
import { navigate, readPath } from '../lib/router'
import { timeTH } from '../lib/quota'
import { useQueue } from '../lib/useQueue'
import { useElapsed, useTranslateRunner } from '../lib/useTranslateRunner'
import { attemptText } from '../lib/attempt'
import { shortLabel } from '../lib/chapters'
import ChapterList from '../components/ChapterList'
import TrashPanel from '../components/TrashPanel'
import SeriesNav from '../components/SeriesNav'
import { useToast } from '../lib/useToast'
import { useSeriesDraft } from '../lib/useSeriesDraft'
import { saveCoverChange } from '../lib/cover'
import ModelSelect from '../components/ModelSelect'
import { mergeQuestion } from '../lib/merge'
import FeedbackSheet from '../components/FeedbackSheet'

// 02 หน้าเรื่อง: นักอ่าน = ปุ่มอ่านต่อ + ตอนที่พร้อมอ่าน · นักแปล = ทุกตอน + สั่งแปล + จัดการเรื่อง
function SeriesPage({ seriesId, mode, route }) {
  // เคยเปิดแล้ว = โชว์ของเดิมทันที แล้วโหลดใหม่เบื้องหลัง (4.9)
  const [series, setSeries] = useState(() => peek(`/series/${seriesId}`) ?? null)
  const [chapters, setChapters] = useState(() => peek(`/series/${seriesId}/chapters`) ?? null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [editing, setEditing] = useSeriesDraft(seriesId) // ฟอร์มแก้เรื่องที่ยังไม่บันทึก หรือ null (ออกไปหน้าอื่นแล้วกลับมายังอยู่)
  const [downloading, setDownloading] = useState(false)
  const [synopsisOpen, setSynopsisOpen] = useState(false)
  const [appealing, setAppealing] = useState(false)
  // โมเดลสำหรับการแปลทีละตอนจากหน้านี้ ('' = ตามที่ตั้งไว้ในเรื่อง) · เฟส 3 ก้อน D
  const [modelChoice, setModelChoice] = useState('')
  const translator = mode === 'translator'
  const inSettings = translator && route.query.get('tab') === 'settings'
  const [toast, showToast] = useToast()
  const [trashKey, setTrashKey] = useState(0) // เปลี่ยน = ถังขยะโหลดใหม่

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
  // ตอนที่กำลังแปลแต่ไม่ได้สั่งจากหน้านี้ (รีเฟรชกลางทาง/อีกเครื่องสั่ง) → ถามสถานะจนจบ ไม่ค้าง “กำลังแปล”
  const elsewhere = !runner.running && !queue.active && Boolean(chapters?.some((c) => c.status === 'translating'))
  useEffect(() => {
    if (!elsewhere) return
    const timer = setInterval(() => document.hidden || load(), 10_000) // โหลดทั้งรายการตอน จึงไม่ถามถี่
    return () => clearInterval(timer)
  }, [elsewhere, load])
  const [dismissedRun, setDismissedRun] = useState('')
  const [dialog, confirm] = useConfirm()

  const pending = (chapters ?? []).filter((c) => !c.hasTranslation && !['translating', 'queued'].includes(c.status))

  // แปลหลายตอนผ่านคิวบน server (ปิดหน้าได้ · โควตาหมดก็รอแล้วทำต่อเอง) · ask = ถามยืนยันพร้อมบอกจำนวนคำขอ
  const startQueue = async (ids, { ask = true } = {}) => {
    if (!ids.length) return false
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
      if (!ok) return false
    }
    setDismissedRun('')
    const started = await queue.start(ids)
    load()
    return started // เข้าคิวไม่สำเร็จ = หน้าเว็บเก็บตอนที่เลือกไว้ให้ลองใหม่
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

  if (error && !series) return <LoadError message={error} />
  if (!series || !chapters) return <PageSkeleton />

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
      title: `ย้าย “${chapter.titleTh ?? chapter.title}” ไปถังขยะ?`,
      lines: ['ย้ายไปถังขยะ กู้คืนได้ภายใน 30 วัน แล้วระบบจะลบจริง', 'ไม่ใช้คำขอ'],
      confirmLabel: 'ย้ายไปถังขยะ',
      cancelLabel: 'เก็บไว้',
    })
    if (!ok) return
    try {
      await apiRequest(`/chapters/${chapter.id}`, { method: 'DELETE' })
      setTrashKey((k) => k + 1)
      showToast('ย้ายไปถังขยะแล้ว กู้คืนได้ท้ายรายการตอน')
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  // บันทึกตั้งค่า: error แสดงในแถบบันทึกด้านล่าง (แถบลอยอยู่ล่างจอ ข้อความบนสุดของหน้ามองไม่เห็น · ตรวจก่อน 4.8) · กดซ้ำระหว่างบันทึกไม่ได้
  const saveSeries = async () => {
    if (saving) return
    setSaving(true)
    setSaveError('')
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
          pronounRule: editing.pronounRule,
        },
      })
      const withCover = await saveCoverChange(seriesId, editing.cover)
      setSeries((s) => ({ ...s, ...updated, ...withCover }))
      setEditing(null)
      showToast('บันทึกแล้ว')
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  // โน้ตสไตล์ที่ระบบเสนอ (เฟส 3): ใช้ = ตั้งเป็นโน้ตสไตล์ของเรื่อง · ทิ้ง = ไม่ขอใหม่
  const answerStyleSuggestion = async (accept) => {
    try {
      const updated = await apiRequest(`/series/${seriesId}/style-suggestion${accept ? '/accept' : ''}`, {
        method: accept ? 'POST' : 'DELETE',
      })
      setSeries((s) => ({ ...s, ...updated }))
      // ฟอร์มที่แก้ค้างอยู่ต้องรู้จักสไตล์ใหม่ ไม่งั้นกดบันทึกแล้วทับกลับเป็นของเก่า
      if (accept && editing) setEditing({ ...editing, styleNote: updated.styleNote ?? '' })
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
      setEditing(null)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.message)
    }
  }

  const running = runner.running
  const runningChapter = running && chapters.find((c) => c.id === running.chapterId)
  const form = editing ?? {
    name: series.name,
    genres: series.genres,
    styleNote: series.styleNote ?? '',
    synopsis: series.synopsis ?? '',
    modelPref: series.modelPref ?? '',
    rights: series.rights ?? 'private',
    pronounRule: series.pronounRule,
  }
  const percent = chapters.length ? Math.round((ready.length / chapters.length) * 100) : 0

  const heroActions = (
    <>
      {resume && (
        <Button variant="brand" size="lg" icon={BookOpen} className="w-full min-w-0 sm:w-auto sm:max-w-md" onClick={() => navigate(readPath(resume))}>
          <span className="truncate">
            {series.lastRead?.chapterId === resume.id ? 'อ่านต่อ' : 'เริ่มอ่าน'} {resume.titleTh ?? resume.title}
          </span>
        </Button>
      )}
      {translator && chapters.length > 0 && (
        <Button size="lg" icon={PanelsTopLeft} className="flex-1 sm:flex-none" onClick={() => navigate(`/s/${seriesId}/desk`)}>
          โต๊ะนักแปล
        </Button>
      )}
      {translator && (
        <Button size="lg" variant={chapters.length ? 'outline' : 'translator'} icon={Plus} className="flex-1 sm:flex-none" onClick={() => navigate(`/s/${seriesId}/add`)}>
          เพิ่มตอน
        </Button>
      )}
      {ready.length > 0 && (
        <Button size="lg" icon={Download} className="flex-1 sm:flex-none" onClick={() => setDownloading(true)}>
          ดาวน์โหลด
        </Button>
      )}
    </>
  )

  return (
    <div className="space-y-4">
      {dialog}
      {downloading && <DownloadSheet seriesId={seriesId} onClose={() => setDownloading(false)} />}
      <a href="#/" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> ห้องสมุด
      </a>

      <title>{`${series.name} · NMT`}</title>
      <section className="nmt-hero rounded-xl border border-border bg-surface p-4 sm:p-6">
        <CoverWash series={series} />
        <div className="flex items-start gap-4 sm:gap-7">
          <Cover series={series} className={`w-20 text-2xl shadow-lg ${inSettings ? '' : 'sm:w-36 sm:text-4xl'}`} />
          <div className="min-w-0 flex-1">
            <h1 className="font-reading text-2xl leading-tight font-semibold break-words sm:text-3xl">{series.name}</h1>
            {series.genres.length > 0 && <p className="mt-1 line-clamp-2 text-sm text-text-muted">{series.genres.join(', ')}</p>}
            <div className="mt-3 max-w-sm">
              {translator && chapters.length > 0 && <Progress value={percent} label="แปลแล้ว" className="mb-1" />}
              <p className="text-sm text-text-muted">{translator ? (chapters.length ? `แปลแล้ว ${ready.length} จาก ${chapters.length} ตอน` : 'ยังไม่มีตอน') : `อ่านได้ ${ready.length} ตอน`}</p>
            </div>
            {!inSettings && <div className="mt-4 hidden flex-wrap gap-2 sm:flex">{heroActions}</div>}
          </div>
        </div>
        {!inSettings && <div className="mt-4 flex flex-wrap gap-2 empty:hidden sm:hidden">{heroActions}</div>}
      </section>

      {!inSettings && series.synopsis && (
        <section aria-label="เรื่องย่อ" className="max-w-3xl">
          <p className={`leading-relaxed whitespace-pre-line ${synopsisOpen ? '' : 'line-clamp-2'}`}>{series.synopsis}</p>
          {(series.synopsis.length > 160 || series.synopsis.split(/\n/).length > 2) && (
            <button type="button" aria-expanded={synopsisOpen} onClick={() => setSynopsisOpen((v) => !v)} className="min-h-11 cursor-pointer text-sm text-text-muted underline hover:text-text sm:min-h-9">
              {synopsisOpen ? 'ย่อเรื่องย่อ' : 'อ่านเรื่องย่อต่อ'}
            </button>
          )}
        </section>
      )}

      {series.suspendedAt && (
        <section role="alert" className="space-y-2 rounded-xl border border-danger/40 bg-danger-soft p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldAlert size={18} className="text-danger" aria-hidden="true" /> เรื่องนี้ถูกผู้ดูแลระงับ
          </h2>
          {series.suspendReason && <p>เหตุผล: {series.suspendReason}</p>}
          <p className="text-sm text-text-muted">
            ยังอ่าน ดาวน์โหลด และลบเรื่องได้ตามปกติ แต่แปล แก้ และเพิ่มตอนไม่ได้จนกว่าผู้ดูแลจะปลด · ถ้าคิดว่าผิดพลาด ส่งข้อความขอทบทวนได้
          </p>
          <Button size="sm" icon={MessageSquare} onClick={() => setAppealing(true)}>
            ขอทบทวน
          </Button>
        </section>
      )}
      {appealing && (
        <FeedbackSheet initialKind="appeal" seriesId={series.id} seriesName={series.name} onClose={() => setAppealing(false)} />
      )}

      {translator && <SeriesNav seriesId={seriesId} active={inSettings ? 'settings' : 'chapters'} chapterCount={chapters.length} trialCount={series.trialCount} />}

      {inSettings && series.styleSuggestion && (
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


      {translator && !inSettings && editing && (
        <Notice type="warn">
          ตั้งค่าเรื่องมีการแก้ที่ยังไม่บันทึก ·{' '}
          <a className="underline" href={`#/s/${seriesId}?tab=settings`}>
            กลับไปบันทึก
          </a>
        </Notice>
      )}
      {translator && !inSettings && series.styleSuggestion && (
        <Notice type="info">
          ระบบเสนอสไตล์การเขียนให้เรื่องนี้ ·{' '}
          <a className="underline" href={`#/s/${seriesId}?tab=settings`}>
            ดูและเลือกใช้ในตั้งค่าเรื่อง
          </a>
        </Notice>
      )}

      {running && (
        <div
          role="status"
          className="sticky top-16 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm"
        >
          <Loader2 size={18} className="animate-spin text-info" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {running.stopping ? 'กำลังหยุด เก็บส่วนที่แปลแล้ว' : 'กำลังแปล'} {shortLabel(runningChapter)}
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
          <Button size="sm" icon={Square} disabled={running.stopping} onClick={runner.stop}>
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


      {inSettings ? (
        <>
          <section aria-label="ตั้งค่าเรื่อง" className="space-y-4 rounded-lg border border-border bg-surface p-4">
            <SeriesForm value={form} onChange={setEditing} series={series} />
            <p className="text-sm text-text-muted">เปลี่ยนแนวเรื่อง/สไตล์การเขียน มีผลกับตอนที่แปลหลังจากนี้</p>
            <div className={`flex flex-wrap items-center gap-2 ${editing ? 'sticky bottom-[calc(var(--nmt-nav-h)+0.75rem)] z-10 rounded-lg border border-control bg-surface p-3 shadow-lg' : ''}`}>
              <Button variant="translator" onClick={saveSeries} disabled={!editing || !form.name.trim() || saving}>
                {saving ? 'กำลังบันทึก…' : 'บันทึก'}
              </Button>
              {editing && (
                <Button
                  onClick={() => {
                    setEditing(null)
                    setSaveError('')
                  }}
                >
                  ยกเลิกที่แก้
                </Button>
              )}
              {editing && !saveError && <span className="text-sm text-text-muted">มีการแก้ที่ยังไม่บันทึก</span>}
              {saveError && (
                <p role="alert" className="basis-full text-sm text-danger">
                  ยังไม่ได้บันทึก: {saveError}
                </p>
              )}
            </div>
          </section>
          <section className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 p-4">
            <p className="min-w-0 flex-1 text-sm">ลบเรื่องนี้ ตอน คำแปล และศัพท์ทั้งหมดหายถาวร</p>
            <Button variant="danger" icon={Trash2} onClick={deleteSeries}>
              ลบเรื่องนี้
            </Button>
          </section>
        </>
      ) : (
        <>
          <ChapterList
            chapters={visible}
            mode={mode}
            initialFilter={route.query.get('show') ?? 'all'}
            currentId={series.lastRead?.chapterId ?? null}
            runningId={running?.chapterId ?? null}
            busy={Boolean(running)}
            queueBusy={queue.active}
            pending={pending}
            onQueue={startQueue}
            onRenamed={(saved) => setChapters((list) => list.map((c) => (c.id === saved.id ? { ...c, ...saved } : c)))}
            actions={{
              resume: (c) => runner.run([c.id], { resume: true, model }),
              skip: skipAndResume,
              restart: restartChapter,
              translate: translateOne,
              manual: startManual,
              remove: deleteChapter,
            }}
          />
          {translator && <TrashPanel seriesId={seriesId} refreshKey={trashKey} onRestored={load} confirm={confirm} showToast={showToast} />}
          {translator && chapters.length > 0 && (
            <details className="text-sm">
              <summary className="min-h-11 cursor-pointer py-2 text-text-muted">โมเดลสำหรับแปลทีละตอน</summary>
              <label htmlFor="translate-model" className="sr-only">
                แปลทีละตอนด้วย
              </label>
              <ModelSelect
                id="translate-model"
                className="min-h-11 w-auto max-w-full py-1"
                value={modelChoice}
                onChange={setModelChoice}
                firstLabel={`ตามที่ตั้งไว้ในเรื่อง (${series.modelPref ? 'เลือกไว้ตัวเดียว' : 'อัตโนมัติ'})`}
                withAuto
              />
            </details>
          )}
        </>
      )}
      {toast}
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
