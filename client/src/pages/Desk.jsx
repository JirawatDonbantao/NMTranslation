// 05 โต๊ะนักแปล (คอม): ซ้าย = รายการตอน · กลาง = ต้นฉบับคู่คำแปลทีละย่อหน้า คลิกแก้ได้ · ขวา = ศัพท์ในตอน + จุดที่ต้องตรวจ + ข้อมูลโมเดล
// แผงซ้าย/ขวาพับได้ (จำไว้ในเครื่อง) · จอแคบกว่า 1024px: คอลัมน์เดียว เลือกตอนจากเมนู ข้อมูลประกอบอยู่ท้ายหน้า
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BookOpen, ArrowLeft, Check, CheckCircle2, Combine, Download, Keyboard, Loader2, PanelLeft, PanelRight, Pencil, RotateCcw, Sparkles, Square, Trash2, Undo2 } from 'lucide-react'
import { apiRequest, streamRequest } from '../api'
import { refreshQuota } from '../lib/quota'
import { ParagraphBadges, ParagraphEditor } from '../components/ParagraphTools'
import ParagraphGap from '../components/ParagraphGap'
import Avatar from '../components/Avatar'
import TermPicker from '../components/TermPicker'
import DeskChapters from '../components/DeskChapters'
import DownloadSheet from '../components/DownloadSheet'
import Menu from '../components/Menu'
import ChapterTitleEditor from '../components/ChapterTitleEditor'
import { IssueBadges, IssueList, MarkedText } from '../components/Issues'
import HighlightedSource from '../components/HighlightedSource'
import ProfileSuggestion from '../components/ProfileSuggestion'
import SummaryEditor from '../components/SummaryEditor'
import { Button, IconButton, Notice, Spinner, PageSkeleton } from '../components/ui'
import { RefineBar, RefineSuggestion } from '../components/RefineTools'
import { useUnsaved } from '../lib/useUnsaved'
import { useConfirm } from '../lib/useConfirm'
import { useStyleIssue } from '../lib/useStyleIssue'
import { mergeQuestion, unmergeQuestion } from '../lib/merge'
import { useElapsed, useTranslateRunner } from '../lib/useTranslateRunner'
import { useRefine } from '../lib/useRefine'
import { useToast } from '../lib/useToast'
import { glossaryStatus, termInSource } from '../glossaryKinds'
import { GENDER_LABEL, NAME_TYPE_LABEL, WORLD_LABEL, chapterCharacters, groupLabels, hasPronouns, numberAt, profileAt } from '../lib/characterProfile'
import { ruleWords } from '../lib/pronounRule'
import { trialCount } from '../lib/glossaryList'
import { issuesAt, marksFor, swapAll } from '../lib/issues'
import { flagLabel } from '../lib/flags'
import { navigate, readPath } from '../lib/router'
import { useDeskPanels } from '../lib/prefs'

const COLUMN = 'lg:h-[calc(100dvh-60px)] lg:overflow-y-auto'
const timeNow = () => new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })

function chapterLabel(c) {
  return c.titleTh ?? c.title
}

function Desk({ seriesId, route }) {
  const [series, setSeries] = useState(null)
  const [chapters, setChapters] = useState(null)
  const [entries, setEntries] = useState([])
  const [chapter, setChapter] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [issueSpot, setIssueSpot] = useState(null) // จุดที่ต้องตรวจที่กดมา { chapterId, key, at }
  const [editingTitle, setEditingTitle] = useState(false) // เปิดฟอร์มแก้ชื่อตอนอยู่ไหม
  const [editing, setEditing] = useState(null) // เลขย่อหน้าที่กำลังแก้
  const [busy, setBusy] = useState(false)
  const [finding, setFinding] = useState(null) // เฟส 3.10 F: AbortController ระหว่างให้ AI หาศัพท์
  const [findError, setFindError] = useState('')
  const [openCharacter, setOpenCharacter] = useState(null) // id ตัวละครที่กดจากต้นฉบับ
  const [saved, setSaved] = useState(null) // { at } | { error } สถานะบันทึกล่าสุดของตอนที่เปิดอยู่
  // บันทึกไม่สำเร็จแล้วกล่องพิมพ์ปิดไปแล้ว (คลิกออก/เปลี่ยนตอน) → เก็บข้อความไว้ให้ลองใหม่ ห้ามหาย · { chapterId, label, index, text }[]
  const [unsaved, setUnsaved] = useUnsaved()
  const [panels, setPanels] = useDeskPanels()
  const rightOpen = panels.right ?? window.innerWidth >= 1280
  const center = useRef(null)
  const openId = useRef(null) // ตอนที่เปิดอยู่ตอนนี้ (เช็กหลังรอ server ตอบ)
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
    openId.current = chapterId
    if (!chapterId) return
    let cancelled = false
    apiRequest(`/chapters/${chapterId}`).then(
      (data) => {
        if (cancelled) return
        setEditing(null)
        setUndoStack([])
        setSaved(null)
        setError('')
        setChapter(data)
        if (center.current) center.current.scrollTop = 0
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [chapterId])

  // กันสปอยล์: ชื่ออื่น/สังกัดที่ยังไม่รู้ ณ บทที่เปิด ไม่แสดง
  const known = useMemo(() => {
    if (!chapter || !chapters) return entries
    const number = numberAt(chapters, chapter.id)
    return entries.map((e) => profileAt(e, number))
  }, [entries, chapter, chapters])

  const terms = useMemo(() => {
    if (!chapter) return []
    const translation = chapter.text ?? ''
    return known
      .filter((e) => termInSource(e, chapter.sourceText))
      .map((e) => ({ ...e, used: translation.includes(e.target) }))
      .sort((a, b) => Number(a.used) - Number(b.used) || a.source.localeCompare(b.source))
  }, [chapter, known])

  const cast = useMemo(() => chapterCharacters(terms, known, chapter?.sourceText), [terms, known, chapter])
  const reloadEntries = async () => setEntries(await apiRequest(`/series/${seriesId}/glossary`))

  // เฟส 3.10 C: กดชื่อในต้นฉบับ → กางแผงขวา เลื่อนไปการ์ดตัวละครนั้น (ชื่อเรียกอื่น = การ์ดตัวหลัก)
  const showCharacter = (term) => {
    if (!window.getSelection()?.isCollapsed) return // ลากเลือกคำอยู่ ไม่ใช่การกด
    const main = chapterCharacters([term], known)[0]
    if (!main) return
    setPanels({ ...panels, right: true })
    setOpenCharacter(main.id)
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`cast-${main.id}`)?.scrollIntoView({ block: 'center' })))
  }

  // หลังแก้: อัปเดตตอนนี้ + ตัวนับในรายการตอนซ้ายมือ
  // ผลของตอนที่สั่งไว้ก่อนเปลี่ยนตอน (ตอบกลับช้า) อัปเดตแค่รายการ ไม่แย่งจอของตอนที่เปิดอยู่
  const applyChapter = (data) => {
    setChapter((c) => (c && c.id !== data.id ? c : data))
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

  const refreshChapter = () => apiRequest(`/chapters/${chapter.id}`).then(applyChapter)
  const [styleNode, styleActions] = useStyleIssue(seriesId, { showToast, onChanged: refreshChapter })

  // เกลาบท (เฟส 3 ก้อน B)
  const refine = useRefine(chapter?.id ?? null, applyChapter, showToast, {
    label: chapter?.number != null ? `บทที่ ${chapter.number}` : '',
    href: chapter ? `#/s/${seriesId}/desk?ch=${chapter.id}` : '',
  })

  // เฟส 3.9 A: แปลที่เหลือด้วย AI แล้วรวม (พิมพ์ต่อระหว่างรอได้ ระบบรวมจากที่บันทึกล่าสุด)
  const reloadChapter = async (id) => {
    const data = await apiRequest(`/chapters/${id}`)
    if (openId.current === id) setUndoStack([]) // ข้อความก่อนรวมใช้ย้อนทีละย่อหน้าไม่ได้แล้ว (มี “ย้อนการรวม” แทน)
    setChapter((c) => (c?.id === id ? data : c))
    setChapters((list) => list.map((c) => (c.id === id ? { ...c, hasTranslation: data.hasTranslation, hasEdit: data.hasEdit, manual: data.manual, merged: data.merged, manualCounts: data.manualProgress ? { done: data.manualProgress.done, total: data.manualProgress.total } : undefined, error: data.error, status: data.status, titleTh: data.titleTh } : c)))
    const where = openId.current === id ? '' : `${chapterLabel(data)}: `
    showToast(
      where +
        (data.merged
          ? 'รวมกับ AI แล้ว · กด “ย้อนการรวม” ได้'
          : data.error || (data.manual ? 'แปลเสร็จแล้ว' : 'แปลเสร็จแล้ว · ที่พิมพ์ไว้ตรงกับ AI ทั้งหมด จึงใช้ฉบับ AI'))
    )
  }
  const runner = useTranslateRunner({ onChapterDone: ({ chapter: done }) => done && reloadChapter(done.id), onStopped: (id) => apiRequest(`/chapters/${id}`).then(applyChapter, () => {}) })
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
      setSaved({ at: timeNow() })
      if (message) showToast(message)
    } catch (err) {
      setSaved({ error: err.message }) // ค้างบนแถบหัวจนกว่าจะบันทึกได้ (ข้อความในกล่องยังอยู่)
    } finally {
      setBusy(false)
    }
  }

  const sameParagraph = (u, chapterId, index) => u.chapterId === chapterId && u.index === index
  const saveParagraph = (i, body, message) =>
    run(async () => {
      const before = chapter.paragraphs?.pairs?.[i]?.translation
      const keep = { seriesId, chapterId: chapter.id, label: chapterLabel(chapter), index: i, text: body.text }
      let saved
      try {
        saved = await apiRequest(`/chapters/${chapter.id}/paragraphs/${i}`, { method: 'PUT', body })
      } catch (err) {
        if (body.text) setUnsaved((list) => [...list.filter((u) => !sameParagraph(u, keep.chapterId, i)), keep])
        throw err
      }
      setUnsaved((list) => list.filter((u) => !sameParagraph(u, saved.id, i)))
      applyChapter(saved)
      if (openId.current !== saved.id) return // เปลี่ยนตอนไปแล้ว
      // จำข้อความก่อนบันทึกไว้ให้ย้อนได้ (สูงสุด 30 ครั้ง)
      if (before !== undefined) setUndoStack((stack) => [...stack.slice(-29), { index: i, before }])
      // เฟส 3.8 B แปลเอง: บันทึกแล้วไปย่อหน้าที่ยังไม่แปลถัดไปเลย (พิมพ์ต่อเนื่องได้)
      const next = saved.manualProgress?.untranslated?.find((n) => n > i)
      setEditing(saved.manual && !body.revert && next !== undefined ? next : null)
    }, message ?? (body.revert && 'ย้อนย่อหน้านี้แล้ว'))

  const retryUnsaved = (u) =>
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${u.chapterId}/paragraphs/${u.index}`, { method: 'PUT', body: { text: u.text } }))
      setUnsaved((list) => list.filter((x) => x !== u))
      if (openId.current === u.chapterId) setEditing(null)
    }, 'บันทึกแล้ว')

  // เฟส 3.8 C: ขอ AI ช่วยย่อหน้านี้ (+1 คำขอ) → คืนข้อความให้กล่องแก้ ไม่บันทึกเอง
  const suggestParagraph = async (i) => {
    const result = await streamRequest(`/chapters/${chapter.id}/paragraphs/${i}/suggest`, {}, null)
    refreshQuota()
    return result.text
  }

  // ซ่อมย่อหน้าไม่ตรงต้นฉบับเฉพาะจุด (2 ธ.ค. 2026): แทรกย่อหน้าที่ AI ตกหล่น / ลบบรรทัดที่ AI เติมเอง · เก็บเป็นฉบับแก้
  const insertParagraph = (before, text) =>
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/paragraphs/insert`, { method: 'POST', body: { before, text } }))
      setUndoStack([]) // เลขย่อหน้าเลื่อนแล้ว ย้อนทีละย่อหน้าแบบเดิมใช้ไม่ได้
    }, 'เติมย่อหน้าแล้ว')
  const removeParagraph = async (i) => {
    const ok = await confirm({
      title: `ลบคำแปลบรรทัดที่ ${i}?`,
      lines: ['ตัวจับคู่เดาว่า AI เติมบรรทัดนี้เอง (ไม่มีในต้นฉบับ) ตรวจก่อนลบ', 'ฉบับ AI เดิมยังเก็บไว้ · ย้อนได้ด้วย “ทิ้งที่แก้ทั้งตอน”'],
      confirmLabel: 'ลบบรรทัดนี้',
      tone: 'danger',
    })
    if (!ok) return
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/paragraphs/${i}`, { method: 'DELETE' }))
      setUndoStack([])
    }, 'ลบบรรทัดแล้ว')
  }

  // เฟส 3.8 B: เริ่มแปลเองจากโต๊ะนักแปลได้เลย (ไม่ต้องกลับไปหน้าเรื่อง)
  const startManual = () =>
    run(async () => {
      applyChapter(await apiRequest(`/chapters/${chapter.id}/manual`, { method: 'POST' }))
      setEditing(0)
    }, 'เริ่มแปลเองแล้ว')

  // เฟส 3.10 F: ให้ AI หาตัวละคร/ศัพท์ในบทนี้ (+1 คำขอ) → เข้าเป็น "รอตรวจ" ไม่แตะคำแปล
  const findTerms = async () => {
    const ok = await confirm({
      title: 'ให้ AI หาตัวละคร/ศัพท์ในบทนี้?',
      lines: [
        'ใช้ประมาณ 1 คำขอ',
        'คำใหม่เข้าคลังศัพท์เป็น “รอตรวจ” ข้อมูลตัวละครเป็น “ระบบเสนอ” ต้องกดใช้ก่อนจึงมีผล',
        'คำแปลที่คุณพิมพ์ไว้ไม่ถูกแตะ',
      ],
      confirmLabel: 'หาในบทนี้',
    })
    if (!ok) return
    const controller = new AbortController()
    setFinding(controller)
    setFindError('')
    try {
      const result = await streamRequest(`/chapters/${chapter.id}/terms/find`, {}, null, controller.signal)
      await reloadEntries()
      const n = result.newTerms.length
      showToast(n || result.suggested ? `เจอคำใหม่ ${n} คำ · เสนอข้อมูลตัวละคร ${result.suggested + result.newTerms.filter((t) => t.profile?.suggested).length} ตัว` : 'ไม่เจอคำใหม่ในบทนี้')
    } catch (err) {
      if (err.name !== 'AbortError') setFindError(err.message)
    } finally {
      setFinding(null)
      refreshQuota()
    }
  }

  const jumpTo = (i) => document.getElementById(`desk-p-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })

  const spot = issueSpot?.chapterId === chapter?.id ? issueSpot : null
  // ไปจุดที่เตือน: เลื่อนไปย่อหน้า + กรอบรอบคำ
  const goToIssue = (issue, at) => {
    setIssueSpot({ chapterId: chapter.id, key: issue.key, at })
    jumpTo(issue.places[at].index)
  }
  // คำเดียวสองความหมาย (Saint = นักบุญ / เซนต์): สลับคำไทยเฉพาะจุดนี้ แล้วบันทึกเป็นฉบับแก้ (ย้อนได้)
  const swapSense = (issue, at) => {
    const place = issue.places[at]
    const text = chapter.paragraphs?.pairs?.[place.index]?.translation ?? ''
    if (busy || text.slice(place.start, place.end) !== place.text) return showToast('ย่อหน้านี้เปลี่ยนไปแล้ว ลองกดที่รายการอีกครั้ง')
    setIssueSpot({ chapterId: chapter.id, key: issue.key, at })
    saveParagraph(place.index, { text: text.slice(0, place.start) + place.swap + text.slice(place.end) }, `เปลี่ยนเป็น “${place.swap}” แล้ว · ย้อนได้`)
  }
  // เปลี่ยนคำนี้ทุกจุดในบท บันทึกครั้งเดียว ย้อนครั้งเดียว
  const swapSenseAll = (issue, at) => {
    const items = swapAll(issue, at, (i) => chapter.paragraphs?.pairs?.[i]?.translation ?? '')
    if (busy || !items) return showToast('คำแปลเปลี่ยนไปแล้ว ลองกดที่รายการอีกครั้ง')
    run(async () => {
      const saved = await apiRequest(`/chapters/${chapter.id}/paragraphs`, { method: 'PUT', body: { items } })
      applyChapter(saved)
      if (openId.current !== saved.id) return
      setIssueSpot(null)
      setEditing(null)
      setUndoStack((stack) => [...stack.slice(-29), { items: items.map((x) => ({ index: x.index, before: x.text, text: x.before })) }])
    }, `เปลี่ยนเป็น “${issue.places[at].swap}” ทั้งบทแล้ว · ย้อนได้`)
  }
  const spotIndex = spot ? chapter.issues?.find((x) => x.key === spot.key)?.places[spot.at]?.index : undefined

  // ย้อนการบันทึกล่าสุด: ส่งข้อความก่อนหน้าของย่อหน้านั้นกลับไป (ย่อหน้าที่ยังไม่แปล = ข้อความต้นฉบับ → กลับเป็นยังไม่แปล)
  const undo = () => {
    const last = undoStack.at(-1)
    if (!last || busy) return
    if (last.items) {
      return run(async () => {
        applyChapter(await apiRequest(`/chapters/${chapter.id}/paragraphs`, { method: 'PUT', body: { items: last.items } }))
        setUndoStack((stack) => stack.slice(0, -1))
        setEditing(null)
      }, 'ย้อนการเปลี่ยนทั้งบทแล้ว')
    }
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
      if (document.querySelector('dialog[open]')) return // กล่องยืนยันเปิดอยู่ ห้ามย้อนข้างหลัง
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
  if (!series || !chapters) return <PageSkeleton variant="reading" />

  const trials = trialCount(entries)
  const labelOf = (id) => chapterLabel(chapters.find((c) => c.id === id) ?? { title: 'ตอนอื่น' })
  const pairs = chapter?.paragraphs?.pairs ?? []
  const aligned = chapter?.paragraphs?.aligned
  const gaps = chapter?.paragraphs?.gaps ?? []
  const gapsBefore = (i) => gaps.filter((g) => g.before === i)
  const KIND_NOTE = { extra: 'AI น่าจะเติมบรรทัดนี้เอง (ไม่มีในต้นฉบับ)', merged: 'AI น่าจะรวมต้นฉบับหลายย่อหน้าไว้ในบรรทัดนี้', split: 'AI น่าจะแตกต้นฉบับย่อหน้าเดียวเป็นหลายบรรทัด' }
  const gapRow = (gap) => (
    <ParagraphGap
      key={`gap-${gap.sourceIndexes[0]}`}
      gap={gap}
      busy={busy}
      onSuggest={(sourceIndex) => suggestParagraph(sourceIndex)}
      onInsert={(before, text) => insertParagraph(before, text)}
    />
  )
  const edited = new Set(chapter?.editedParagraphs ?? [])
  const flagsAt = (i) => (chapter?.flags ?? []).filter((f) => f.paragraphIndex === i)
  const refineAt = new Map(((refine.live ?? chapter?.refine)?.items ?? []).map((item) => [item.index, item]))
  const untranslated = new Set(chapter?.manualProgress?.untranslated ?? []) // เฟส 3.8 B: ย่อหน้าที่ยังไม่ได้แปลเอง
  const progress = chapter?.manualProgress

  return (
    <div
      className="lg:grid lg:grid-cols-[var(--desk)]"
      style={{ '--desk': `${panels.left ? '250px ' : ''}minmax(0,1fr)${rightOpen ? ' 300px' : ''}` }}
    >
      {/* ซ้าย: รายการตอน */}
      {panels.left && (
        <nav aria-label="ตอนทั้งหมด" className="hidden flex-col border-r border-border p-2 lg:flex lg:h-[calc(100dvh-60px)]">
          <a href={`#/s/${series.id}`} className="mb-1 flex min-h-11 items-center gap-1 px-2 text-sm font-semibold hover:underline">
            <ArrowLeft size={16} className="shrink-0" aria-hidden="true" /> <span className="truncate">{series.name}</span>
          </a>
          <DeskChapters chapters={chapters} activeId={chapter?.id ?? null} />
        </nav>
      )}

      {/* กลาง: ต้นฉบับ ↔ คำแปล */}
      <section ref={center} aria-label="ต้นฉบับคู่คำแปล" className={`min-w-0 px-4 pb-16 ${COLUMN}`}>
        <div className="flex items-center justify-between gap-2 pt-2 lg:hidden">
          <a href={`#/s/${series.id}`} className="inline-flex min-h-11 min-w-0 items-center gap-1 text-text-muted">
            <ArrowLeft size={18} className="shrink-0" aria-hidden="true" /> <span className="truncate">{series.name}</span>
          </a>
          <button type="button" className="min-h-11 shrink-0 cursor-pointer text-sm text-translator underline" onClick={() => document.getElementById('desk-info')?.scrollIntoView()}>
            จุดตรวจ/ศัพท์
          </button>
        </div>
        <label className="mb-2 block lg:hidden">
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

        {error && (
          <div className="mt-2">
            <Notice type="error" onClose={() => setError('')}>
              {error}
            </Notice>
          </div>
        )}
        {requested && !chapterId ? (
          <p className="py-10 text-center text-text-muted">ไม่พบตอนนี้ในเรื่อง (อาจถูกลบไปแล้ว) · เลือกตอนจากรายการ</p>
        ) : !chapter ? (
          !error && <Spinner />
        ) : (
          <>
            <header className="sticky top-[59px] z-10 -mx-4 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-bg px-4 py-2 lg:top-0">
              <span className="hidden lg:block"><IconButton
                label={panels.left ? 'พับรายการตอน' : 'กางรายการตอน'}
                aria-pressed={panels.left}
                icon={PanelLeft}
                onClick={() => setPanels({ ...panels, left: !panels.left })}
              /></span>
              <div className="min-w-0 flex-1 basis-40">
                <h1 className="truncate text-lg font-semibold">{chapterLabel(chapter)}</h1>
                <SaveStatus busy={busy} saved={saved} />
              </div>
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
                  title={`ย้อนการบันทึกล่าสุด (${undoStack.at(-1).items ? 'เปลี่ยนคำทั้งบท' : `ย่อหน้า ${undoStack.at(-1).index}`}) · Ctrl+Z`}
                >
                  <span>ย้อน<span className="hidden sm:inline">การบันทึก</span> ({undoStack.length})</span>
                </Button>
              )}
              <Menu
                label="คำสั่งของตอนนี้"
                items={[
                  { label: 'แก้ชื่อตอน', icon: Pencil, onSelect: () => setEditingTitle(true) },
                  chapter.hasTranslation && { label: 'ดาวน์โหลด…', icon: Download, onSelect: () => setDownloading(true) },
                  chapter.hasEdit && 'line',
                  chapter.hasEdit && { label: 'ทิ้งที่แก้ทั้งตอน…', icon: RotateCcw, danger: true, disabled: busy, onSelect: revertChapter },
                ]}
              />
              <span className="hidden lg:block"><IconButton
                label={rightOpen ? 'พับข้อมูลประกอบ' : 'กางข้อมูลประกอบ'}
                aria-pressed={rightOpen}
                icon={PanelRight}
                onClick={() => setPanels({ ...panels, right: !rightOpen })}
              /></span>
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

            {runner.running && (
              <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-info/30 bg-info-soft p-2 text-sm">
                <Loader2 size={18} className="animate-spin text-info" aria-hidden="true" />
                <span className="min-w-0 flex-1">{runner.running.chapterId === chapter.id ? 'AI กำลังแปลที่เหลือของตอนนี้' : `AI กำลังแปลตอนอื่น: ${labelOf(runner.running.chapterId)}`} · {elapsed} วิ · พิมพ์ต่อได้ ระบบรวมจากที่บันทึกล่าสุด · ออกจากหน้านี้ = หยุดแปล</span>
                <Button size="sm" icon={Square} onClick={runner.stop}>
                  หยุด
                </Button>
              </div>
            )}
            {runner.error && (
              <div className="mt-2">
                <Notice type="error" onClose={runner.clearError}>
                  {runner.failure && runner.failure.chapterId !== chapter.id && `${labelOf(runner.failure.chapterId)}: `}
                  {/* ตอนแปลเองเข้าคิวไม่ได้ (ต้องสั่งรวมเอง) จึงตัดคำแนะนำเรื่องคิวออก */}
                      {runner.error.replace(/ \(เพิ่มเข้าคิวไว้ได้[^)]*\)/, '')} · ที่คุณพิมพ์ไว้ยังอยู่ครบ
                </Notice>
              </div>
            )}
            {unsaved.filter((u) => u.seriesId === seriesId).map((u) => (
              <div key={`${u.chapterId}:${u.index}`} role="alert" className="mb-2 rounded-md border border-danger bg-danger-soft p-3 text-sm">
                <p className="font-medium">
                  ยังไม่ได้บันทึก: {u.chapterId === chapter.id ? '' : `${u.label} · `}ย่อหน้า {u.index}
                </p>
                <p lang="th" className="mt-1 whitespace-pre-wrap font-reading">{u.text}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="translator" disabled={busy} onClick={() => retryUnsaved(u)}>
                    ลองบันทึกอีกครั้ง
                  </Button>
                  <Button size="sm" onClick={() => setUnsaved((list) => list.filter((x) => x !== u))}>
                    ทิ้งข้อความนี้
                  </Button>
                </div>
              </div>
            ))}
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
                    <p>
                      ย่อหน้าไม่ตรงกับต้นฉบับ (ต้นฉบับ {chapter.paragraphs.sourceCount} → คำแปล {chapter.paragraphs.translationCount}) ·
                      ระบบจับคู่ให้โดยการเดาจากความยาว บทพูด และเครื่องหมาย ตรวจก่อนซ่อม
                    </p>
                    {chapter.paragraphs.problems?.length > 0 && (
                      <ul className="mt-1 list-disc pl-5">
                        {chapter.paragraphs.problems.slice(0, 8).map((p) => {
                          const go = () =>
                            p.translationIndexes.length
                              ? jumpTo(p.translationIndexes[0])
                              : document.getElementById(`desk-gap-${p.sourceIndexes[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                          const label = { missing: 'AI ตกหล่น', extra: 'AI เติมเอง', merged: 'AI รวมย่อหน้า', split: 'AI แตกย่อหน้า' }[p.kind]
                          const where = p.unsure
                            ? `1 ย่อหน้า ในช่วงต้นฉบับ ${p.span[0]}–${p.span[1]} (ไม่แน่ใจว่าย่อหน้าไหน)`
                            : p.sourceIndexes.length
                              ? `ต้นฉบับย่อหน้าที่ ${p.sourceIndexes.join('–')}`
                              : `คำแปลบรรทัดที่ ${p.translationIndexes.join('–')}`
                          return (
                            <li key={`${p.kind}-${p.sourceIndexes.join()}-${p.translationIndexes.join()}`}>
                              <button type="button" className="min-h-11 cursor-pointer text-left text-translator underline sm:min-h-0" onClick={go}>
                                {label} {where}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                    <p className="mt-1 text-xs text-text-muted">ซ่อมเฉพาะจุดได้ในรายการด้านล่าง ไม่ต้องแปลใหม่ทั้งบท</p>
                  </Notice>
                )}
                {progress && (
                  <div className="mt-2 rounded-md border border-translator/40 bg-translator-soft p-3 text-sm">
                    <p className="mb-1 font-medium">
                      แปลเอง (ไม่ใช้ AI): แปลแล้ว {progress.done}/{progress.total} ย่อหน้า
                      {progress.untranslated.length > 0 && (
                        <button
                          type="button"
                          className="ml-2 min-h-11 cursor-pointer text-translator underline"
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
                    {chapter.aiTranslation && (
                      <Button size="sm" icon={Combine} disabled={busy} onClick={() => mergeAction('merge', 'รวมกับฉบับ AI แล้ว')}>
                        รวมกับฉบับ AI ที่มีอยู่ (0 คำขอ)
                      </Button>
                    )}
                    <Button size="sm" icon={Sparkles} disabled={busy || Boolean(runner.running)} onClick={translateRest}>
                      {chapter.aiTranslation ? 'แปลใหม่ด้วย AI แล้วรวม (~1 คำขอ)' : 'แปลที่เหลือด้วย AI'}
                    </Button>
                  </div>
                )}
                {chapter.merged && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-translator/40 p-2 text-sm">
                    <span className="min-w-0 flex-1">รวมที่แปลเองกับฉบับ AI แล้ว · ย่อหน้าที่พิมพ์เองติดป้าย “แก้แล้ว”</span>
                    <Button size="sm" icon={Undo2} disabled={busy} onClick={async () => (await confirm(unmergeQuestion(chapter))) && mergeAction('unmerge', 'ย้อนการรวมแล้ว กลับเป็นแปลเอง')}>
                      ย้อนการรวม
                    </Button>
                  </div>
                )}
                <RefineBar refine={chapter.refine} r={refine} className="mt-2" />
                <ol className="mt-2 space-y-1">
                  {pairs.map((pair, i) => {
                    const before = gapsBefore(i).map(gapRow)
                    const flags = flagsAt(i)
                    const isEditing = editing === i
                    const here = untranslated.has(i) ? [] : issuesAt(chapter.issues, i)
                    return [
                      ...before,
                      <li
                        key={i}
                        id={`desk-p-${i}`}
                        className={`grid gap-x-4 gap-y-1 rounded-md p-2 md:grid-cols-2 ${flags.length ? 'bg-accent-soft/60' : isEditing ? 'bg-translator-soft' : 'hover:bg-surface-2'} ${spotIndex === i ? 'ring-2 ring-translator' : ''}`}
                      >
                        <p lang="en" className="text-sm text-text-muted" style={{ lineHeight: 1.6 }}>
                          <span className="mr-1 font-mono text-xs opacity-60">{i}</span>
                          {pair.source ? (
                            <span data-pick="source" data-para={i}>
                              <HighlightedSource text={pair.source} terms={terms} onCharacter={showCharacter} />
                            </span>
                          ) : (
                            '—'
                          )}
                        </p>
                        <div lang="th" className="min-w-0">
                          {isEditing ? (
                            <ParagraphEditor
                              initial={untranslated.has(i) ? '' : pair.translation}
                              autosave={Boolean(chapter.manual || chapter.merged)}
                              suggest={() => suggestParagraph(pair.sourceIndexes?.[0] ?? i)}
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
                            <div
                              role="button"
                              tabIndex={0}
                              title="คลิกเพื่อแก้"
                              // ลากเลือกคำ (เพิ่มเป็นศัพท์) ไม่เปิดกล่องแก้
                              onClick={() => window.getSelection()?.isCollapsed !== false && setEditing(i)}
                              onKeyDown={(e) => {
                                if (e.target !== e.currentTarget || !['Enter', ' '].includes(e.key)) return
                                e.preventDefault()
                                setEditing(i)
                              }}
                              className="min-h-11 w-full cursor-text rounded text-left font-reading"
                              style={{ lineHeight: 1.7 }}
                            >
                              {untranslated.has(i) ? (
                                <span className="text-text-muted italic">— ยังไม่แปล คลิกเพื่อพิมพ์ —</span>
                              ) : (
                                <span data-pick="target" data-para={i}>
                                  <MarkedText text={pair.translation} marks={marksFor(here, i, spot)} />
                                </span>
                              )}
                            </div>
                          )}
                          <ParagraphBadges edited={edited.has(i) && !untranslated.has(i)} flags={flags} />
                          <IssueBadges issues={here} />
                          {refineAt.has(i) && <RefineSuggestion item={refineAt.get(i)} current={pair.translation} r={refine} />}
                          {!aligned && KIND_NOTE[pair.kind] && (
                            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-text-muted">
                              <AlertTriangle size={14} className="shrink-0 text-accent" aria-hidden="true" />
                              {KIND_NOTE[pair.kind]}
                              {pair.kind === 'extra' && (
                                <Button size="sm" variant="ghostDanger" icon={Trash2} disabled={busy} onClick={() => removeParagraph(i)}>
                                  ลบบรรทัดนี้
                                </Button>
                              )}
                            </p>
                          )}
                        </div>
                      </li>,
                    ]
                  })}
                  {gapsBefore(pairs.length).map(gapRow)}
                </ol>
              </>
            )}
          </>
        )}
      </section>

      {/* ขวา: ศัพท์ · จุดที่ต้องตรวจ · โมเดล */}
      <aside
        id="desk-info"
        aria-label="ข้อมูลประกอบ"
        className={`scroll-mt-16 border-t border-border p-4 text-sm lg:border-t-0 lg:border-l ${COLUMN} ${rightOpen ? '' : 'lg:hidden'}`}
      >
        {chapter && (
          <div className="space-y-5">
            <section>
              <h2 className="mb-2 font-semibold">จุดที่ต้องตรวจ</h2>
              {chapter.flags?.length || chapter.issues?.some((x) => !x.quiet) || chapter.error ? (
                <>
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
                </ul>
                </>
              ) : (
                <p className="mb-2 text-text-muted">ไม่มีจุดค้าง</p>
              )}
              <IssueList issues={chapter.issues ?? []} current={spot} onGo={goToIssue} style={styleActions} sense={{ swap: swapSense, swapAll: swapSenseAll, busy }} />
            </section>

            <section>
              <h2 className="mb-2 font-semibold">ตัวละครในบทนี้ ({cast.length})</h2>
              {cast.length === 0 && <p className="text-text-muted">ยังไม่เจอตัวละครที่จดไว้</p>}
              <ul className="space-y-2">
                {cast.map((c) => (
                  <li key={c.id} id={`cast-${c.id}`} className={`rounded-md border p-2 ${openCharacter === c.id ? 'border-translator bg-translator-soft' : 'border-border'}`}>
                    <div className="float-right ml-2">
                      <Avatar entry={c} size="sm" />
                    </div>
                    <p className="font-medium">
                      {c.target} <span className="font-normal text-text-muted">{[{ name: c.source, type: c.profile?.nameType }, ...(c.profile?.aliases ?? [])].map((a) => `${a.name}${a.target ? ` = ${a.target}` : ''}${a.type ? ` (${NAME_TYPE_LABEL[a.type]})` : ''}`).join(' / ')}</span>
                    </p>
                    {c.profile?.groups?.length > 0 && <p className="text-xs text-text-muted">ตระกูล/สังกัด {groupLabels(c.profile, entries).map((g) => g.label).join(', ')}</p>}
                    {c.profile?.firstChapter != null && <p className="text-xs text-text-muted">ปรากฏตัวครั้งแรกบทที่ {c.profile.firstChapter}</p>}
                    {hasPronouns(c.profile) ? (
                      <p>
                        แทนตัว <strong>{c.profile.self || '—'}</strong> · เรียกคนอื่น <strong>{c.profile.others || '—'}</strong>
                      </p>
                    ) : (
                      <p className="text-text-muted">{ruleWords(series?.pronounRule, c.profile?.world) ? `ตามกฎเรื่อง ${Object.values(ruleWords(series.pronounRule, c.profile.world)).filter(Boolean).join(' → ')}` : 'ยังไม่มีสรรพนาม'}</p>
                    )}
                    {c.profile?.special?.map((s) => (
                      <p key={s.to}>
                        พูดกับ{s.to}: <strong>{s.use}</strong>
                      </p>
                    ))}
                    {(c.profile?.gender || c.profile?.world || c.profile?.role) && (
                      <p className="text-xs text-text-muted">{[GENDER_LABEL[c.profile.gender], WORLD_LABEL[c.profile.world], c.profile.role].filter(Boolean).join(' · ')}</p>
                    )}
                    {c.profile?.suggested && (
                      <div className="mt-2">
                        <ProfileSuggestion entry={c} onChanged={reloadEntries} onError={(err) => setFindError(err.message)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <a href={`#/s/${series.id}/characters`} className="mt-2 inline-flex min-h-11 items-center text-translator underline">
                หน้าตัวละครทั้งหมด
              </a>
              {chapter.manual && (
                <Button size="sm" icon={finding ? Square : Sparkles} className="mt-1 w-full" onClick={finding ? () => finding.abort() : findTerms}>
                  {finding ? 'AI กำลังหา… กดเพื่อหยุด' : 'ให้ AI หาตัวละคร/ศัพท์ (~1 คำขอ)'}
                </Button>
              )}
              {findError && (
                <div className="mt-2">
                  <Notice type="error" onClose={() => setFindError('')}>
                    {findError}
                  </Notice>
                </div>
              )}
            </section>

            <section>
              <h2 className="mb-1 font-semibold">ศัพท์ในตอนนี้ ({terms.length})</h2>
              <p className="mb-2 text-xs text-text-muted">ที่มี ⚠ = ไม่เจอคำแปลนี้ในตอน (อาจแปลไม่ตรงคลังศัพท์)</p>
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
                      {status.key === 'trial' && <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${status.className}`}>{status.label}</span>}
                    </li>
                  )
                })}
              </ul>
              <a href={`#/s/${series.id}/glossary`} className="mt-2 inline-flex min-h-11 items-center text-translator underline">
                เปิดคลังศัพท์
              </a>
              {trials > 0 && (
                <a
                  href={`#/s/${series.id}/glossary?status=trial`}
                  className="mt-2 flex min-h-11 items-center rounded-md border border-control px-3 hover:bg-surface-2"
                >
                  รอตรวจ {trials} คำ
                </a>
              )}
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
      {chapter?.hasTranslation && (
        <TermPicker seriesId={seriesId} pairs={pairs} showToast={showToast} onSaved={reloadEntries} onReplaced={refreshChapter} />
      )}
      {styleNode}
      {dialog}
      {downloading && chapter && <DownloadSheet seriesId={seriesId} chapterId={chapter.id} onClose={() => setDownloading(false)} />}
      {toast}
    </div>
  )
}

// สถานะบันทึก: เห็นตลอดบนแถบหัว · บันทึกไม่ได้ = ข้อความค้างอยู่ (ไม่หายเองแบบ toast)
function SaveStatus({ busy, saved }) {
  if (saved?.error && !busy) {
    return (
      <p role="alert" className="flex items-start gap-1 text-sm text-danger">
        <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /> บันทึกไม่สำเร็จ: {saved.error}
      </p>
    )
  }
  return (
    <p role="status" className="flex min-h-5 items-center gap-1 text-xs text-text-muted">
      {busy ? (
        <>
          <Loader2 size={13} className="animate-spin" aria-hidden="true" /> กำลังบันทึก…
        </>
      ) : saved?.at ? (
        <>
          <CheckCircle2 size={13} className="text-success" aria-hidden="true" /> บันทึกแล้ว {saved.at}
        </>
      ) : (
        'ยังไม่มีการแก้ในรอบนี้'
      )}
    </p>
  )
}

export default Desk
