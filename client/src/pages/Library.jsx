import { useEffect, useState } from 'react'
import { AlertTriangle, BookOpen, Flag, Languages, Layers, Plus, Sparkles } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, Cover, Notice, Spinner } from '../components/ui'
import { navigate, readPath } from '../lib/router'
import { useMode } from '../lib/prefs'

// 01 ห้องสมุด: อ่านต่อจากที่ค้าง + รายชื่อเรื่อง (นักแปล: + เพิ่มเรื่อง + งานค้าง)
function Library({ mode }) {
  const [series, setSeries] = useState(null)
  const [error, setError] = useState('')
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

  if (error) return <Notice type="error">{error}</Notice>
  if (!series) return <Spinner />

  // นักอ่านเห็นเฉพาะเรื่องที่มีตอนพร้อมอ่าน
  const visible = translator ? series : series.filter((s) => s.doneCount > 0)
  const continuing = series
    .filter((s) => s.lastRead && s.doneCount > 0)
    .sort((a, b) => (b.lastRead.at ?? 0) - (a.lastRead.at ?? 0))[0]
  const failed = series.reduce((n, s) => n + s.failedCount + (s.warnCount ?? 0), 0)
  const trial = series.reduce((n, s) => n + s.trialCount, 0)
  const untranslated = series.reduce((n, s) => n + (s.chapterCount - s.doneCount - s.failedCount), 0)
  const flagged = series.reduce((n, s) => n + (s.flagCount ?? 0), 0)

  return (
    <div className="space-y-6">
      {continuing && (
        <section aria-label="อ่านต่อจากที่ค้าง" className="rounded-lg border border-border bg-surface p-4">
          <p className="mb-3 text-sm text-text-muted">อ่านต่อจากที่ค้าง</p>
          <div className="flex flex-wrap items-center gap-4">
            <Cover series={continuing} className="w-16 text-lg" />
            <div className="min-w-40 flex-1">
              <p className="truncate text-lg font-semibold">{continuing.name}</p>
              <p className="truncate text-sm text-text-muted">
                {continuing.lastRead.title}
              </p>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2"
                role="progressbar"
                aria-label="อ่านไปแล้ว"
                aria-valuenow={Math.round(continuing.lastRead.percent * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full bg-brand" style={{ width: `${Math.round(continuing.lastRead.percent * 100)}%` }} />
              </div>
            </div>
            <Button
            variant="brand"
            size="lg"
            icon={BookOpen}
            className="w-full sm:w-auto"
            onClick={() => navigate(readPath(continuing.lastRead))}
          >
            อ่านต่อทันที
          </Button>
          </div>
        </section>
      )}

      {translator && (failed > 0 || trial > 0 || untranslated > 0 || flagged > 0) && (
        <section aria-label="สิ่งที่ต้องดูแล" className="rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-2 font-semibold">สิ่งที่ต้องดูแลตอนนี้</h2>
          <ul className="space-y-1 text-sm">
            {series
              .filter((s) => s.failedCount || s.warnCount || s.trialCount || s.flagCount || s.chapterCount - s.doneCount - s.failedCount > 0)
              .map((s) => (
                <li key={s.id}>
                  {/* มีคนแจ้ง → พาไปโต๊ะนักแปล (เปิดตอนแรกที่ถูกแจ้งให้เอง) */}
                  <a
                    href={s.flagCount ? `#/s/${s.id}/desk` : `#/s/${s.id}`}
                    className="flex min-h-11 sm:min-h-9 flex-wrap items-center gap-x-3 gap-y-1 hover:underline"
                  >
                    <span className="font-medium">{s.name}</span>
                    {s.flagCount > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Flag size={14} aria-hidden="true" /> นักอ่านแจ้ง {s.flagCount} จุด
                      </span>
                    )}
                    {s.failedCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-danger">
                        <AlertTriangle size={14} aria-hidden="true" /> แปลไม่สำเร็จ {s.failedCount} ตอน
                      </span>
                    )}
                    {s.warnCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-danger">
                        <AlertTriangle size={14} aria-hidden="true" /> ย่อหน้าหาย {s.warnCount} ตอน
                      </span>
                    )}
                    {s.queuedCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-info">
                        <Layers size={14} aria-hidden="true" /> อยู่ในคิวแปล {s.queuedCount} ตอน
                      </span>
                    )}
                    {s.chapterCount - s.doneCount - s.failedCount - (s.queuedCount ?? 0) > 0 && (
                      <span className="text-text-muted">
                        ยังไม่แปล {s.chapterCount - s.doneCount - s.failedCount - (s.queuedCount ?? 0)} ตอน
                      </span>
                    )}
                    {s.trialCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-text-muted">
                        <Sparkles size={14} aria-hidden="true" /> ศัพท์รอตรวจ {s.trialCount}
                      </span>
                    )}
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">ห้องสมุด</h1>
          {translator && (
            <Button variant="translator" icon={Plus} onClick={() => navigate('/new')}>
              เพิ่มเรื่องใหม่
            </Button>
          )}
        </div>

        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-text-muted">
            {translator ? (
              <p>ยังไม่มีเรื่อง กด “เพิ่มเรื่องใหม่” เพื่อเริ่ม</p>
            ) : (
              <>
                <p className="mb-4">ยังไม่มีตอนที่แปลพร้อมอ่าน</p>
                <Button variant="translator" icon={Languages} onClick={() => setMode('translator')}>
                  ไปโหมดนักแปลเพื่อเพิ่มเรื่อง
                </Button>
              </>
            )}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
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
                    <Cover series={s} className="w-full text-4xl" />
                    <p className="mt-2 line-clamp-2 font-medium group-hover:text-brand">{s.name}</p>
                    <div
                      role="progressbar"
                      aria-label={translator ? 'แปลแล้ว' : 'อ่านแล้ว'}
                      aria-valuenow={percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"
                    >
                      <div className="h-full bg-brand" style={{ width: `${percent}%` }} />
                    </div>
                    <p className="mt-1 text-sm text-text-muted">{label}</p>
                    {s.lastRead && s.doneCount > 0 && <p className="line-clamp-1 text-xs text-text-muted">ค้าง: {s.lastRead.title}</p>}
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
