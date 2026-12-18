import { BookOpen, Languages } from 'lucide-react'
import { useMode } from '../lib/prefs'

// สลับโหมดนักอ่าน/นักแปล · compact = แถบบน (มือถือเห็นชื่อเฉพาะโหมดที่เลือก) · ปกติ = หน้าตั้งค่า (เต็มความกว้าง)
function ModeSwitch({ compact = false }) {
  const [mode, setMode] = useMode()
  const translator = mode === 'translator'
  const item = (on, tone) =>
    `inline-flex min-h-11 ${compact ? 'sm:min-h-9 px-2.5 sm:px-3' : 'flex-1 justify-center px-3'} shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full ${on ? `${tone} text-bg` : 'text-text-muted'}`
  return (
    <div role="group" aria-label="โหมดการใช้งาน" className={`flex shrink-0 rounded-full border border-control bg-surface p-0.5 text-sm ${compact ? '' : 'w-full'}`}>
      <button type="button" aria-pressed={!translator} onClick={() => setMode('reader')} className={item(!translator, 'bg-brand')}>
        <BookOpen size={15} strokeWidth={1.75} aria-hidden="true" />
        <span className={compact && translator ? 'sr-only sm:not-sr-only' : ''}>นักอ่าน</span>
      </button>
      <button type="button" aria-pressed={translator} onClick={() => setMode('translator')} className={item(translator, 'bg-translator')}>
        <Languages size={15} strokeWidth={1.75} aria-hidden="true" />
        <span className={compact && !translator ? 'sr-only sm:not-sr-only' : ''}>นักแปล</span>
      </button>
    </div>
  )
}

export default ModeSwitch
