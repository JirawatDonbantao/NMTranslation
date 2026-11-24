import { BookOpen, Languages, Moon, Sun, Zap } from 'lucide-react'
import QuotaBadge from '../QuotaBadge'
import { IconButton } from './ui'
import { useAppTheme, useMode } from '../lib/prefs'

// แถบบนติดขอบ: โลโก้ · สลับโหมดนักอ่าน/นักแปล · ธีม · (นักแปล) โควตา + หน้าแปลด่วน
function TopBar() {
  const [mode, setMode] = useMode()
  const [theme, setTheme] = useAppTheme()
  const translator = mode === 'translator'

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-bg/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-1.5 px-4 sm:gap-2">
        <a href="#/" className="mr-auto flex min-h-11 items-center gap-2 font-semibold" aria-label="NMT หน้าห้องสมุด">
          <BookOpen size={22} strokeWidth={1.75} className="text-brand" aria-hidden="true" />
          <span className={`text-lg tracking-wide ${translator ? 'hidden min-[400px]:inline' : ''}`}>NMT</span>
        </a>

        {translator && (
          <>
            <QuotaBadge />
            <a
              href="#/translate"
              aria-label="แปลด่วน"
              title="แปลด่วน"
              className="inline-flex min-h-11 sm:min-h-9 min-w-11 sm:min-w-9 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-sm text-text-muted hover:bg-surface-2 hover:text-text sm:px-2"
            >
              <Zap size={16} strokeWidth={1.75} aria-hidden="true" />
              {/* มือถือ: ไอคอนอย่างเดียว ให้แถบบนพอดีจอ */}
              <span className="hidden sm:inline">แปลด่วน</span>
            </a>
          </>
        )}

        <div role="group" aria-label="โหมดการใช้งาน" className="flex shrink-0 rounded-full border border-control bg-surface p-0.5 text-sm">
          <button
            type="button"
            aria-pressed={!translator}
            onClick={() => setMode('reader')}
            className={`inline-flex min-h-11 sm:min-h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 sm:px-3 ${!translator ? 'bg-brand text-bg' : 'text-text-muted'}`}
          >
            <BookOpen size={15} strokeWidth={1.75} aria-hidden="true" />
            {/* มือถือ: แสดงชื่อเฉพาะโหมดที่เลือกอยู่ (ไอคอนอย่างเดียวเดายาก) */}
            <span className={translator ? 'sr-only sm:not-sr-only' : ''}>นักอ่าน</span>
          </button>
          <button
            type="button"
            aria-pressed={translator}
            onClick={() => setMode('translator')}
            className={`inline-flex min-h-11 sm:min-h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 sm:px-3 ${translator ? 'bg-translator text-bg' : 'text-text-muted'}`}
          >
            <Languages size={15} strokeWidth={1.75} aria-hidden="true" />
            <span className={translator ? '' : 'sr-only sm:not-sr-only'}>นักแปล</span>
          </button>
        </div>

        <IconButton
          label={theme === 'dark' ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมกลางคืน'}
          icon={theme === 'dark' ? Sun : Moon}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        />
      </div>
      {translator && <div className="h-0.5 bg-translator" aria-hidden="true" />}
    </header>
  )
}

export default TopBar
