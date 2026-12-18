import { useEffect, useState } from 'react'
import { AlertTriangle, BookMarked, BookOpen, ChevronRight, CirclePlus, Flag, Languages, Layers, Plus, SpellCheck } from 'lucide-react'
import { apiRequest, peek } from '../api'
import { Button, Cover, CoverWash, EmptyState, LoadError, Progress, PageSkeleton } from '../components/ui'
import { libraryTasks } from '../lib/libraryTasks'
import { navigate, readPath } from '../lib/router'
import { useMode } from '../lib/prefs'

const TASK_ICON = { 1: AlertTriangle, 2: AlertTriangle, 3: Flag, 4: SpellCheck, 5: Layers, 6: BookMarked, 7: CirclePlus }
const SHOWN_TASKS = 4

// 01 ห้องสมุด: อ่านต่อจากที่ค้าง + รายชื่อเรื่อง (นักแปล: + เพิ่มเรื่อง + งานค้าง)
function Library({ mode }) {
  const [series, setSeries] = useState(() => peek('/series') ?? null) // เคยเปิดแล้ว = โชว์ของเดิมทันที แล้วโหลดใหม่
  const [error, setError] = useState('')
  const [allTasks, setAllTasks] = useState(false)
  const [, setMode] = useMode()
  const translator = mode === 'translator'

  useEffect(() => {
    let cancelled = false
    apiRequest('/series')
      .then((data) => !cancelled && setSeries(data))
      .catch((e) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <LoadError message={error} />
  if (!series) return <PageSkeleton />

  // นักอ่านเห็นเฉพาะเรื่องที่มีตอนพร้อมอ่าน
  const visible = translator ? series : series.filter((s) => s.doneCount > 0)
  const continuing = series
    .filter((s) => s.lastRead && s.doneCount > 0)
    .sort((a, b) => (b.lastRead.at ?? 0) - (a.lastRead.at ?? 0))[0]
  const tasks = translator ? libraryTasks(series) : []
  const readPercent = continuing ? Math.round(continuing.lastRead.percent * 100) : 0

  return (
    <div className="space-y-9">
      <title>ห้องสมุด · NMT</title>
      {continuing && (
        <section aria-label="อ่านต่อจากที่ค้าง" className="nmt-hero rounded-xl border border-border bg-surface p-4 sm:p-6">
          <CoverWash series={continuing} />
          <div className="flex flex-wrap items-center gap-4 sm:flex-nowrap sm:gap-7">
            <a href={`#/s/${continuing.id}`} aria-label={`หน้าเรื่อง ${continuing.name}`} className="shrink-0 rounded-lg">
              <Cover series={continuing} className="w-20 text-2xl shadow-lg sm:w-36 sm:text-4xl" />
            </a>
            <div className="min-w-0 flex-1 basis-40">
              <p className="text-sm text-text-muted">อ่านค้างไว้</p>
              <h2 className="font-reading text-2xl leading-tight font-semibold break-words sm:text-3xl">{continuing.name}</h2>
              <p className="mt-1 line-clamp-2 sm:text-lg">{continuing.lastRead.title}</p>
              <div className="mt-3 flex max-w-sm items-center gap-3">
                <Progress value={readPercent} label="อ่านตอนนี้ไปแล้ว" className="flex-1" />
                <span className="text-sm text-text-muted tabular-nums">{readPercent}%</span>
              </div>
              <div className="mt-5 hidden gap-2 sm:flex">
                <Button variant="brand" size="lg" icon={BookOpen} onClick={() => navigate(readPath(continuing.lastRead))}>
                  อ่านต่อ
                </Button>
                <Button size="lg" onClick={() => navigate(`/s/${continuing.id}`)}>
                  ดูทุกตอน
                </Button>
              </div>
            </div>
            <div className="flex w-full gap-2 sm:hidden">
              <Button variant="brand" size="lg" icon={BookOpen} className="flex-1" onClick={() => navigate(readPath(continuing.lastRead))}>
                อ่านต่อ
              </Button>
              <Button size="lg" onClick={() => navigate(`/s/${continuing.id}`)}>
                ดูทุกตอน
              </Button>
            </div>
          </div>
        </section>
      )}

      {tasks.length > 0 && (
        <section aria-labelledby="tasks-title">
          <h2 id="tasks-title" className="mb-3 text-lg font-semibold">
            ทำต่อ
          </h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {(allTasks ? tasks : tasks.slice(0, SHOWN_TASKS)).map((task) => {
              const Icon = TASK_ICON[task.rank]
              return (
                <li key={task.key}>
                  <a href={task.href} className="flex min-h-15 items-center gap-3 px-4 py-2 -outline-offset-2 hover:bg-surface-2">
                    <Icon size={20} strokeWidth={1.75} className={`shrink-0 ${task.rank <= 2 ? 'text-danger' : 'text-text-muted'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{task.title}</span>
                      <span className="block truncate text-sm text-text-muted">{task.series.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-sm text-translator">
                      {task.action} <ChevronRight size={16} aria-hidden="true" />
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
          {tasks.length > SHOWN_TASKS && (
            <Button variant="ghost" className="mt-1 text-sm text-text-muted" aria-expanded={allTasks} onClick={() => setAllTasks(!allTasks)}>
              {allTasks ? 'ย่อลง' : `ดูอีก ${tasks.length - SHOWN_TASKS} รายการ`}
            </Button>
          )}
        </section>
      )}

      <section>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h1 className="font-reading text-2xl font-semibold">ห้องสมุด</h1>
          {translator && visible.length > 0 && (
            <Button variant="translator" icon={Plus} onClick={() => navigate('/new')}>
              เพิ่มเรื่อง
            </Button>
          )}
        </div>

        {visible.length === 0 ? (
          translator ? (
            <EmptyState
              icon={BookMarked}
              title="เริ่มจากเรื่องแรก"
              action={
                <Button variant="translator" size="lg" icon={Plus} onClick={() => navigate('/new')}>
                  เพิ่มเรื่อง
                </Button>
              }
            >
              ใส่ชื่อเรื่อง แล้วเพิ่มตอนแรกด้วยไฟล์ (Word, PDF, EPUB, ZIP, .txt) หรือวางข้อความจากเว็บ
            </EmptyState>
          ) : (
            <EmptyState
              icon={BookOpen}
              title="ยังไม่มีตอนที่พร้อมอ่าน"
              action={
                <Button variant="translator" icon={Languages} onClick={() => setMode('translator')}>
                  ไปโหมดนักแปล
                </Button>
              }
            >
              ตอนที่แปลแล้วจะมาอยู่ที่นี่
            </EmptyState>
          )
        ) : (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 md:grid-cols-4 lg:grid-cols-5">
            {visible.map((s) => {
              const total = translator ? s.chapterCount : s.doneCount
              const done = translator ? s.doneCount : s.doneCount - s.unreadCount
              const percent = total ? Math.round((done / total) * 100) : 0
              const label = translator
                ? total
                  ? `แปลแล้ว ${done}/${total} ตอน`
                  : 'ยังไม่มีตอน'
                : done === total
                  ? `อ่านครบ ${total} ตอน`
                  : `อ่านแล้ว ${done}/${total} ตอน`
              return (
                <li key={s.id} className="min-w-0">
                  <a href={`#/s/${s.id}`} className="group block rounded-lg">
                    <Cover series={s} className="w-full text-4xl shadow-lg transition-transform duration-200 group-hover:-translate-y-1" />
                    <p className="mt-3 line-clamp-2 leading-snug font-semibold group-hover:text-brand">{s.name}</p>
                    {total > 0 && <Progress value={percent} label={translator ? 'แปลแล้ว' : 'อ่านแล้ว'} className="mt-2" />}
                    <p className="mt-1 text-sm text-text-muted">{label}</p>
                    {s.lastRead && s.doneCount > 0 && <p className="line-clamp-1 text-xs text-text-muted">ค้าง: {s.lastRead.title}</p>}
                    {s.suspendedAt && <p className="text-xs font-medium text-danger">ถูกผู้ดูแลระงับ</p>}
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

export default Library
