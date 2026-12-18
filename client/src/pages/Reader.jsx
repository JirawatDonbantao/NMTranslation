import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Flag, Languages, List, Pencil, PanelsTopLeft } from 'lucide-react'
import { API_BASE, apiRequest, peek, prefetch } from '../api'
import { currentToken } from '../lib/auth'
import DownloadSheet from '../components/DownloadSheet'
import { IssueBadges, IssueList, MarkedText } from '../components/Issues'
import ReaderChapters from '../components/ReaderChapters'
import TermPicker from '../components/TermPicker'
import ReaderSettings from '../components/ReaderSettings'
import { FlagForm, ParagraphBadges, ParagraphEditor } from '../components/ParagraphTools'
import { Notice, Spinner, PageSkeleton } from '../components/ui'
import { RefineBar, RefineSuggestion } from '../components/RefineTools'
import { useRefine } from '../lib/useRefine'
import { issuesAt, marksFor } from '../lib/issues'
import { useStyleIssue } from '../lib/useStyleIssue'
import { useToast } from '../lib/useToast'
import { navigate, readPath } from '../lib/router'
import { familyOf, fontOf, loadFont, sizeOf, WEIGHTS } from '../lib/readingFonts'
import { useReaderSettings } from '../lib/prefs'

const WIDTH = { narrow: 'md:max-w-[580px]', medium: 'md:max-w-[680px]', wide: 'md:max-w-[780px]' }
const SYSTEM_LINE = /^\s*[[【].*[\]】]\s*$/

// บันทึกตำแหน่งที่อ่านขึ้น server (อ่านต่อข้ามเครื่องได้) · keepalive = ส่งได้แม้กำลังปิดหน้า
function saveProgress(seriesId, chapterId, percent) {
  fetch(`${API_BASE}/series/${seriesId}/progress`, {
    method: 'PUT',
    // keepalive รอ async ไม่ได้ → ใช้บัตรผ่านล่าสุดที่จำไว้
    headers: { 'Content-Type': 'application/json', ...(currentToken() ? { Authorization: `Bearer ${currentToken()}` } : {}) },
    body: JSON.stringify({ chapterId, percent }),
    keepalive: true,
  }).catch(() => {})
}

const scrollPercent = () => {
  const max = document.documentElement.scrollHeight - window.innerHeight
  return max > 0 ? Math.min(1, window.scrollY / max) : 1
}

// ก่อน/ถัดไป = ตอนที่แปลแล้วเท่านั้น
function placeIn(list, chapter) {
  const ready = list.filter((c) => c.hasTranslation)
  const index = ready.findIndex((c) => c.id === chapter.id)
  return { ready, neighbours: { prev: ready[index - 1] ?? null, next: ready[index + 1] ?? null } }
}

// เคยโหลดตอน + เรื่อง + รายการตอนไว้แล้ว (เช่น กดบทถัดไปที่โหลดล่วงหน้า) → ขึ้นจอทันที (4.9)
function cachedView(chapterId) {
  const chapter = peek(`/chapters/${chapterId}`)
  const series = chapter && peek(`/series/${chapter.seriesId}`)
  const list = chapter && peek(`/series/${chapter.seriesId}/chapters`)
  return series && list ? { chapter, series, ...placeIn(list, chapter) } : null
}

// 03 ห้องอ่าน · seriesId (ถ้ารู้) = โหลดตอนกับเรื่องพร้อมกัน ไม่ต้องรอกันเป็นทอด
function Reader({ chapterId, seriesId, mode }) {
  const [cached] = useState(() => cachedView(chapterId))
  const [chapter, setChapter] = useState(cached?.chapter ?? null)
  const [series, setSeries] = useState(cached?.series ?? null)
  const [neighbours, setNeighbours] = useState(cached?.neighbours ?? { prev: null, next: null })
  const [error, setError] = useState('')
  const [settings, setSettings] = useReaderSettings()
  const [downloading, setDownloading] = useState(false)
  const [spot, setSpot] = useState(null) // จุดที่ต้องตรวจที่กดมา { key, at }
  const [showSettings, setShowSettings] = useState(false)
  const [readyChapters, setReadyChapters] = useState(cached?.ready ?? []) // ตอนที่อ่านได้ (รายการตอน)
  const [showChapters, setShowChapters] = useState(false)
  const [barHidden, setBarHidden] = useState(false) // แถบบนซ่อนเพราะเลื่อนลง
  const [selected, setSelected] = useState(null) // ย่อหน้าที่แตะ
  const [openSource, setOpenSource] = useState(new Set()) // ย่อหน้าที่เปิดดูต้นฉบับ
  const [progress, setProgress] = useState(0)
  const [tool, setTool] = useState(null) // ย่อหน้าที่เลือกกำลังเปิด: null | 'flag' | 'edit'
  const [busy, setBusy] = useState(false)
  const [toast, showToast] = useToast()
  const refreshChapter = () => apiRequest(`/chapters/${chapter.id}`).then(setChapter)
  const [styleNode, styleActions] = useStyleIssue(chapter?.seriesId, { showToast, onChanged: refreshChapter })
  const translator = mode === 'translator'
  // เกลาบท (เฟส 3 ก้อน B) เฉพาะโหมดนักแปล
  const refine = useRefine(translator ? chapter?.id : null, setChapter, showToast, {
    label: chapter?.number != null ? `บทที่ ${chapter.number}` : '',
    href: chapter ? `#${readPath(chapter)}` : '',
  })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const parts = (id) => Promise.all([apiRequest(`/series/${id}`), apiRequest(`/series/${id}/chapters`)])
        const both = seriesId ? parts(seriesId) : null
        both?.catch(() => {}) // พลาดก่อนตอนโหลดเสร็จ = ไปจับที่ await ด้านล่าง
        const data = await apiRequest(`/chapters/${chapterId}`)
        const [s, list] = await (both ?? parts(data.seriesId))
        if (cancelled) return
        const place = placeIn(list, data)
        setReadyChapters(place.ready)
        setNeighbours(place.neighbours)
        setSeries(s)
        setChapter(data)
        // บทถัดไปโหลดเก็บไว้ก่อน (คำขออ่านอย่างเดียว ไม่ใช้ AI) → กดถัดไปแล้วขึ้นทันที
        if (place.neighbours.next) prefetch(`/chapters/${place.neighbours.next.id}`)
      } catch (err) {
        if (!cancelled) setError(err.message)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [chapterId, seriesId])

  // กลับมาตอนเดิม → เลื่อนไปตำแหน่งที่อ่านค้าง (ครั้งเดียว หลังเนื้อหาขึ้นจอ)
  const restored = useRef(false)
  const restoredPercent = useRef(0)
  useEffect(() => {
    if (!chapter || !series || restored.current) return
    restored.current = true
    const last = series.lastRead
    if (last?.chapterId === chapter.id && last.percent > 0.02 && last.percent < 0.98) {
      restoredPercent.current = last.percent
      requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight
        window.scrollTo(0, max * last.percent)
      })
    } else window.scrollTo(0, 0)
  }, [chapter, series])

  // ติดตามการเลื่อน → แถบความคืบหน้า + บันทึกตำแหน่ง (หน่วง 1.5 วิ และตอนออกจากหน้า)
  // current = ตำแหน่งล่าสุดที่วัดตอนเลื่อน (ตอนออกจากหน้า วัดใหม่ไม่ได้ เพราะจอเป็นหน้าถัดไปแล้ว)
  const lastSaved = useRef(-1)
  const current = useRef(0)
  const flush = useCallback(() => {
    if (!chapter?.hasTranslation) return
    const percent = Math.round(current.current * 1000) / 1000
    if (Math.abs(percent - lastSaved.current) < 0.005) return
    lastSaved.current = percent
    saveProgress(chapter.seriesId, chapter.id, percent)
  }, [chapter])

  useEffect(() => {
    if (!chapter?.hasTranslation) return
    let timer = null
    const onScroll = () => {
      current.current = scrollPercent()
      setProgress(current.current)
      clearTimeout(timer)
      timer = setTimeout(flush, 1500)
    }
    const onHide = () => document.visibilityState === 'hidden' && flush()
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onHide)
    return () => {
      clearTimeout(timer)
      flush()
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [chapter, flush])

  // เปลี่ยนฟอนต์/ขนาด/ระยะ → ความยาวหน้าเปลี่ยน ให้ยังอยู่ตรงที่อ่านเดิม · ฟอนต์โหลดเสร็จทีหลังก็จัดให้อีกครั้ง (ถ้ายังไม่ได้เลื่อนเอง)
  const { font, size, lineHeight, width, showSource, paragraph, weight } = settings
  const firstLayout = useRef(true)
  useLayoutEffect(() => {
    const goTo = (percent) => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * percent)
    const percent = current.current
    if (firstLayout.current) firstLayout.current = false
    else if (percent > 0) goTo(percent)
    let cancelled = false
    let moved = false
    const onMove = () => {
      moved = true
    }
    const events = ['wheel', 'touchmove', 'keydown', 'pointerdown']
    events.forEach((name) => window.addEventListener(name, onMove, { passive: true, once: true }))
    const height = document.documentElement.scrollHeight
    loadFont(fontOf(font), WEIGHTS[weight]).then(() =>
      requestAnimationFrame(() => {
        if (cancelled || moved || document.documentElement.scrollHeight === height) return
        const keep = percent || restoredPercent.current
        if (keep > 0) goTo(keep)
      })
    )
    return () => {
      cancelled = true
      events.forEach((name) => window.removeEventListener(name, onMove))
    }
  }, [font, size, lineHeight, width, showSource, paragraph, weight])

  // แถบบน: เลื่อนลง = ซ่อน · เลื่อนขึ้น = กลับมา (ไม่ใช้การแตะ จึงไม่ชนกับการแตะย่อหน้าดูต้นฉบับ)
  const { autoHide } = settings
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      const moved = y - last
      if (Math.abs(moved) < 8) return
      last = y
      // กระโดดไกล (เลื่อนไปจุดที่อ่านค้างเอง) ไม่นับเป็นการเลื่อนของผู้ใช้
      setBarHidden(autoHide && moved > 0 && moved < 600 && y > 80)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [autoHide])

  const closeSettings = useCallback(() => setShowSettings(false), [])

  if (error) {
    return (
      <div className="mx-auto max-w-xl p-4">
        <Notice type="error">{error}</Notice>
        <a href="#/" className="mt-4 inline-flex min-h-11 items-center text-brand underline">
          กลับห้องสมุด
        </a>
      </div>
    )
  }
  if (!chapter || !series) return <PageSkeleton variant="reading" />

  const pairs = chapter.paragraphs?.pairs ?? []
  const aligned = chapter.paragraphs?.aligned
  // ต้นฉบับที่ AI น่าจะตกหล่น (ไม่มีคำแปลคู่) → แสดงต้นฉบับไว้ตรงที่หาย ผู้อ่านจะได้ไม่ข้ามเนื้อเรื่อง (2 ธ.ค. 2026)
  const gaps = chapter.paragraphs?.gaps ?? []
  const gapsBefore = (i) => gaps.filter((g) => g.before === i)
  const gapNote = (gap) => (
    <div key={`gap-${gap.sourceIndexes[0]}`} className="mb-[0.9em] rounded-md border border-dashed border-accent bg-accent-soft/50 px-3 py-2 font-ui font-normal" style={{ fontSize: '0.85em', lineHeight: 1.6 }}>
      <p className="text-text-muted">
        {gap.unsure ? 'ยังไม่มีคำแปลแถวนี้ (AI ตกหล่น 1 ย่อหน้า ไม่แน่ใจว่าย่อหน้าไหน) · ต้นฉบับที่เป็นไปได้:' : 'ยังไม่มีคำแปลตรงนี้ (AI น่าจะตกหล่น) · ต้นฉบับ:'}
        {translator && (
          <a className="ml-2 text-translator underline" href={`#/s/${chapter.seriesId}/desk?ch=${chapter.id}`}>
            เติมในโต๊ะนักแปล
          </a>
        )}
      </p>
      {gap.unsure ? (
        gap.candidates.map((c) => (
          <p key={c.sourceIndex} lang="en">
            · {c.source}
          </p>
        ))
      ) : (
        <p lang="en">{gap.source}</p>
      )}
    </div>
  )
  const editedSet = new Set(chapter.editedParagraphs ?? [])
  const flagsAt = (i) => (chapter.flags ?? []).filter((f) => f.paragraphIndex === i)
  const refineAt = new Map(translator ? ((refine.live ?? chapter.refine)?.items ?? []).map((item) => [item.index, item]) : [])

  // แก้ย่อหน้า (นักแปล) → server คืนตอนทั้งตอนกลับมา (ย่อหน้าใหม่ + ป้าย + เรื่องที่แจ้งไว้ที่ปิดแล้ว)
  const saveParagraph = async (i, body) => {
    setBusy(true)
    try {
      setChapter(await apiRequest(`/chapters/${chapter.id}/paragraphs/${i}`, { method: 'PUT', body }))
      setTool(null)
      showToast(body.revert ? 'ย้อนเป็นฉบับ AI แล้ว' : 'บันทึกแล้ว')
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  const sendFlag = async (i, reason, note) => {
    setBusy(true)
    try {
      const flag = await apiRequest(`/chapters/${chapter.id}/flags`, { method: 'POST', body: { paragraphIndex: i, reason, note } })
      setChapter((c) => ({ ...c, flags: [...(c.flags ?? []), flag] }))
      setTool(null)
      setSelected(null)
      showToast('ส่งแจ้งแล้ว ขอบคุณที่ช่วยดูนะ')
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }
  const refineActive = Boolean(refine.running || refine.failure || chapter.refine)
  const readingFont = fontOf(settings.font)
  const fontFamily = familyOf(readingFont)
  const fontWeight = WEIGHTS[settings.weight] ?? 400
  const book = settings.paragraph === 'book'
  const issues = translator ? (chapter.issues ?? []) : [] // นักอ่านไม่เห็น
  const goToIssue = (issue, at) => {
    setSpot({ key: issue.key, at })
    document.getElementById(`read-p-${issue.places[at].index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const toggleSource = (i) =>
    setOpenSource((set) => {
      const next = new Set(set)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })

  return (
    <div className="min-h-dvh bg-bg text-text">
      <title>{`${chapter.titleTh ?? chapter.title} · ${series.name}`}</title>
      <header
        className={`sticky top-0 z-20 border-b border-border bg-bg transition-transform duration-200 has-[:focus-visible]:translate-y-0 ${barHidden && autoHide && !showSettings && !showChapters ? '-translate-y-full' : ''}`}
      >
        <div className="relative mx-auto flex h-14 max-w-5xl items-center gap-1 px-2">
          <a
            href={`#/s/${series.id}`}
            aria-label={`กลับหน้าเรื่อง ${series.name}`}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-surface-2"
          >
            <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
          </a>
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-xs text-text-muted">{series.name}</p>
            <p className="truncate text-sm font-medium">
              {chapter.titleTh ?? chapter.title}
            </p>
          </div>
          {translator && (
            <a
              href={`#/s/${series.id}/desk?ch=${chapter.id}`}
              aria-label="เปิดตอนนี้ในโต๊ะนักแปล"
              title="เปิดในโต๊ะนักแปล"
              className="hidden size-11 shrink-0 items-center justify-center rounded-md text-translator hover:bg-surface-2 lg:inline-flex"
            >
              <PanelsTopLeft size={20} strokeWidth={1.75} aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            aria-label="รายการตอน"
            title="รายการตอน"
            aria-haspopup="dialog"
            onClick={() => setShowChapters(true)}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-surface-2"
          >
            <List size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {chapter.hasTranslation && (
            <button
              type="button"
              aria-label="ดาวน์โหลดงานแปล"
              title="ดาวน์โหลด"
              aria-haspopup="dialog"
              onClick={() => setDownloading(true)}
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-surface-2"
            >
              <Download size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            aria-label="ตั้งค่าการอ่าน"
            aria-expanded={showSettings}
            onClick={() => setShowSettings(!showSettings)}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-surface-2"
          >
            <span aria-hidden="true" className="text-lg font-medium">Aa</span>
          </button>
        </div>
        <div className="h-[3px] bg-transparent" aria-hidden="true">
          <div className="h-full bg-brand transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      </header>
      {/* อยู่นอก header: transform ของ header ทำให้ fixed ข้างในถูกขังอยู่ในแถบ */}
      {downloading && <DownloadSheet seriesId={series.id} chapterId={chapter.id} onClose={() => setDownloading(false)} />}
      {showChapters && <ReaderChapters chapters={readyChapters} currentId={chapter.id} onClose={() => setShowChapters(false)} />}
      {showSettings && <ReaderSettings settings={settings} onChange={setSettings} onClose={closeSettings} />}

      {!chapter.hasTranslation ? (
        <div className="mx-auto max-w-xl p-6 text-center text-text-muted">
          <p>ตอนนี้ยังไม่ได้แปล</p>
          <a href={`#/s/${series.id}`} className="mt-3 inline-block text-brand underline">
            กลับหน้าเรื่อง
          </a>
        </div>
      ) : (
        <article
          className={`mx-auto max-w-full px-5 pt-6 pb-10 ${WIDTH[settings.width] ?? WIDTH.medium}`}
          style={{ fontFamily, fontWeight, fontSize: `${sizeOf(readingFont, settings.size)}px`, lineHeight: settings.lineHeight }}
          lang="th"
        >
          {/* ปุ่มเกลาอยู่ท้ายบท (ไม่กวนตอนเริ่มอ่าน) · มีงาน/ข้อเสนอค้าง = ขึ้นบนสุด */}
          {translator && refineActive && <RefineBar refine={chapter.refine} r={refine} className="mb-6 font-ui font-normal" />}
          {chapter.manualProgress && chapter.manualProgress.done < chapter.manualProgress.total && (
            <div className="mb-6 font-ui font-normal" style={{ fontSize: '0.875rem', lineHeight: 1.5 }}>
              <Notice type="warn">
                ตอนนี้แปลเองยังไม่ครบ ({chapter.manualProgress.done}/{chapter.manualProgress.total} ย่อหน้า) · ย่อหน้าที่ยังไม่แปลจะเป็นภาษาอังกฤษ
                {translator && (
                  <>
                    {' '}
                    ·{' '}
                    <a className="text-translator underline" href={`#/s/${chapter.seriesId}/desk?ch=${chapter.id}`}>
                      แปลต่อที่โต๊ะนักแปล
                    </a>
                  </>
                )}
              </Notice>
            </div>
          )}
          {pairs.map((pair, i) => {
            const before = gapsBefore(i).map(gapNote)
            const isSelected = selected === i
            const isTitle = i === 0 && /^(?:บทที่|ตอนที่)\s*\d+/.test(pair.translation) && pair.translation.length < 120
            // หน้าต่างระบบ [ ... ] = ข้อความธรรมดาแบบโต๊ะนักแปล แค่ไม่ย่อหน้าเข้า (เคยมีกรอบ/พื้นสี อ่านสะดุด, วัฒน์ขอ 11 ธ.ค. 2026)
            const isSystem = SYSTEM_LINE.test(pair.translation ?? '')
            const sourceShown = pair.source && (settings.showSource || openSource.has(i))
            const wrapClass = book && !sourceShown ? 'mb-[0.3em]' : 'mb-[0.9em]'
            return [
              ...before,
              // แบบหนังสือ: ย่อหน้าเข้าและชิดกัน (มีต้นฉบับคั่น = เว้นเท่าเดิม จะได้ไม่ปนกัน)
              <div key={i} id={`read-p-${i}`} className={wrapClass}>
                <p
                  {...(translator ? { 'data-pick': 'target', 'data-para': i } : {})}
                  onClick={() => {
                    if (window.getSelection()?.isCollapsed === false) return // ลากเลือกข้อความ ไม่ใช่การแตะ
                    if (isSelected && tool) return // กำลังแก้/แจ้งอยู่ แตะซ้ำไม่ปิด
                    setTool(null)
                    setSelected(isSelected ? null : i)
                  }}
                  className={`cursor-pointer rounded-sm transition-colors ${book && !isTitle && !isSystem ? 'indent-[2em]' : ''} ${isTitle ? 'pt-2 pb-4 text-[1.35em] leading-snug font-semibold' : ''} ${isSelected ? 'bg-accent-soft ring-4 ring-accent-soft' : ''}`}
                >
                  {isTitle && chapter.titleTh ? chapter.titleTh : <MarkedText text={pair.translation} marks={marksFor(issuesAt(issues, i), i, spot)} />}
                </p>
                {sourceShown && (
                  <p
                    lang="en"
                    {...(translator ? { 'data-pick': 'source', 'data-para': i } : {})}
                    className="mt-1 border-l-2 border-border pl-3 font-ui font-normal text-text-muted"
                    style={{ fontSize: '0.8em', lineHeight: 1.6 }}
                  >
                    {pair.source}
                  </p>
                )}
                {translator && <ParagraphBadges edited={editedSet.has(i)} flags={flagsAt(i)} />}
                <IssueBadges issues={spot ? issuesAt(issues, i).filter((x) => x.key === spot.key) : []} />
                {refineAt.has(i) && <RefineSuggestion item={refineAt.get(i)} current={pair.translation} r={refine} />}
                {isSelected && tool === 'edit' && (
                  <ParagraphEditor
                    initial={pair.translation}
                    busy={busy}
                    onSave={(text) => saveParagraph(i, { text })}
                    onRevert={editedSet.has(i) ? () => saveParagraph(i, { revert: true }) : null}
                    onCancel={() => setTool(null)}
                  />
                )}
                {isSelected && tool === 'flag' && (
                  <FlagForm busy={busy} onSubmit={(reason, note) => sendFlag(i, reason, note)} onCancel={() => setTool(null)} />
                )}
                {isSelected && !tool && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-ui font-normal text-sm" style={{ lineHeight: 1.4 }}>
                    {pair.source ? (
                      !settings.showSource && (
                        <button
                          type="button"
                          onClick={() => toggleSource(i)}
                          className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1 rounded-full border border-control bg-surface px-3"
                        >
                          <Languages size={15} aria-hidden="true" />
                          {openSource.has(i) ? 'ซ่อนต้นฉบับ' : 'ดูต้นฉบับ'}
                        </button>
                      )
                    ) : (
                      <span className="text-text-muted">จับคู่กับต้นฉบับไม่ได้ (จำนวนย่อหน้าไม่ตรงกัน)</span>
                    )}
                    <button
                      type="button"
                      onClick={() => setTool('flag')}
                      className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1 rounded-full border border-control bg-surface px-3"
                    >
                      <Flag size={15} aria-hidden="true" /> แจ้งว่าแปลแปลก
                    </button>
                    {translator && (
                      <button
                        type="button"
                        onClick={() => setTool('edit')}
                        className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1 rounded-full border border-translator/60 bg-translator-soft px-3 text-translator"
                      >
                        <Pencil size={15} aria-hidden="true" /> แก้คำแปล
                      </button>
                    )}
                  </div>
                )}
              </div>,
            ]
          })}
          {gapsBefore(pairs.length).map(gapNote)}

          {translator && (chapter.model || issues.length > 0 || !aligned) && (
            <div className="mt-8 space-y-2 rounded-lg border border-info/30 bg-info-soft p-3 font-ui font-normal text-sm" style={{ lineHeight: 1.5 }}>
              {chapter.model && <p>โมเดล: {chapter.model}</p>}
              {!aligned && (
                <p>
                  ย่อหน้าไม่ตรงกับต้นฉบับ ({chapter.paragraphs.sourceCount} → {chapter.paragraphs.translationCount})
                  {chapter.paragraphs.summary ? ` · น่าจะเป็น: ${chapter.paragraphs.summary}` : ''} ·{' '}
                  <a className="text-translator underline" href={`#/s/${chapter.seriesId}/desk?ch=${chapter.id}`}>
                    ซ่อมเฉพาะจุดในโต๊ะนักแปล
                  </a>
                </p>
              )}
              {issues.length > 0 && (
                <>
                  <p className="font-semibold">จุดที่ต้องตรวจ · กดเพื่อไปที่คำนั้น</p>
                  <IssueList issues={issues} current={spot} onGo={goToIssue} style={styleActions} />
                </>
              )}
            </div>
          )}

          {translator && !refineActive && <RefineBar refine={chapter.refine} r={refine} className="mt-8 font-ui font-normal" />}
          <nav className="mt-10 flex gap-2 font-ui font-normal" style={{ lineHeight: 1.4 }} aria-label="เปลี่ยนตอน">
            <button
              type="button"
              disabled={!neighbours.prev}
              onClick={() => navigate(readPath(neighbours.prev))}
              className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border border-control bg-surface text-base disabled:cursor-default disabled:opacity-40"
            >
              <ChevronLeft size={18} aria-hidden="true" /> ตอนก่อน
            </button>
            <button
              type="button"
              disabled={!neighbours.next}
              onClick={() => navigate(readPath(neighbours.next))}
              className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-1 rounded-md bg-brand text-base text-bg disabled:cursor-default disabled:opacity-40"
            >
              ตอนถัดไป <ChevronRight size={18} aria-hidden="true" />
            </button>
          </nav>
          {!neighbours.next && (
            <p className="mt-3 text-center font-ui font-normal text-sm text-text-muted" style={{ lineHeight: 1.5 }}>
              อ่านถึงตอนล่าสุดที่แปลแล้ว
            </p>
          )}
        </article>
      )}
      {translator && chapter.hasTranslation && (
        <TermPicker seriesId={chapter.seriesId} pairs={pairs} showToast={showToast} onReplaced={refreshChapter} />
      )}
      {translator && styleNode}
      {toast}
    </div>
  )
}

export default Reader

// เปิดห้องอ่านจากเลขบท (#/s/2/ch/19) → หา id ของบทนั้นในเรื่อง แล้วแสดงห้องอ่านตามปกติ
export function ReaderByNumber({ seriesId, number, mode }) {
  // รายการตอนอยู่ในความจำแล้ว (มาจากหน้าเรื่อง/บทก่อน) → รู้เลขตอนทันที ไม่ต้องรอถาม server
  const [chapterId, setChapterId] = useState(() => peek(`/series/${seriesId}/chapters`)?.find((c) => c.number === number)?.id ?? null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (chapterId) return
    let cancelled = false
    apiRequest(`/series/${seriesId}/chapters`)
      .then(async (list) => {
        if (cancelled) return
        const found = list.find((c) => c.number === number)
        if (found) return setChapterId(found.id)
        // ลบไปแล้วแต่ยังอยู่ในถังขยะ → บอกว่ากู้คืนได้ (โหมดนักอ่านก็เห็น เพราะลิงก์อาจถูกบันทึกไว้)
        const trash = await apiRequest(`/series/${seriesId}/trash`).catch(() => null)
        if (cancelled) return
        const inTrash = trash?.chapters.some((c) => c.number === number)
        setError(inTrash ? `บทที่ ${number} อยู่ในถังขยะ กู้คืนได้ที่ท้ายรายการตอนในหน้าเรื่อง (โหมดนักแปล)` : `ไม่พบบทที่ ${number} ในเรื่องนี้`)
      })
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [seriesId, number, chapterId])

  if (chapterId) return <Reader key={chapterId} chapterId={chapterId} seriesId={seriesId} mode={mode} />
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      {error ? (
        <>
          <Notice type="error">{error}</Notice>
          <a href={`#/s/${seriesId}`} className="mt-4 inline-flex min-h-11 items-center text-brand underline">
            กลับหน้าเรื่อง
          </a>
        </>
      ) : (
        <Spinner />
      )}
    </div>
  )
}
