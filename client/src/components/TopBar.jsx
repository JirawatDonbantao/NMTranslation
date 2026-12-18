import QuotaBadge from '../QuotaBadge'
import Logo from './Logo'
import ModeSwitch from './ModeSwitch'
import { useMode } from '../lib/prefs'
import { useMainLinks } from '../lib/useMainLinks'

function TopBar() {
  const [mode] = useMode()
  const translator = mode === 'translator'
  const links = useMainLinks()

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-bg">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1.5 px-4 sm:gap-2">
        <a href="#/" className="mr-auto flex min-h-11 items-center gap-2 font-semibold" aria-label="NMT หน้าห้องสมุด">
          <Logo className="size-8" />
          <span className="text-xl font-semibold tracking-wider text-(--nmt-logo)">NMT</span>
        </a>

        <nav aria-label="เมนูบน" className="hidden items-center gap-0.5 sm:flex">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              aria-current={l.on ? 'page' : undefined}
              className={`relative inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-sm ${l.on ? 'bg-brand-soft font-medium text-brand' : 'text-text-muted hover:bg-surface-2 hover:text-text'}`}
            >
              <l.icon size={16} strokeWidth={1.75} aria-hidden="true" />
              {l.label}
              {l.dot && <span aria-label="มีข้อความใหม่" className="absolute top-1 right-1 size-2 rounded-full bg-danger" />}
            </a>
          ))}
        </nav>

        {translator && <QuotaBadge />}
        <ModeSwitch compact />
      </div>
    </header>
  )
}

// แถบล่างบนมือถือ (ซ่อนบนคอม) · ไม่มีในห้องอ่านและโต๊ะนักแปล (ใช้จอเต็ม)
export function BottomNav() {
  const links = useMainLinks()
  return (
    <nav
      aria-label="เมนูหลัก"
      className="nmt-bottom-nav fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-bg pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {links.map((l) => (
        <a
          key={l.href}
          href={l.href}
          aria-current={l.on ? 'page' : undefined}
          className={`relative flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs ${l.on ? 'font-medium text-brand' : 'text-text-muted'}`}
        >
          <l.icon size={22} strokeWidth={l.on ? 2.25 : 1.75} aria-hidden="true" />
          {l.label}
          {l.dot && <span aria-label="มีข้อความใหม่" className="absolute top-2 left-[calc(50%+0.5rem)] size-2 rounded-full bg-danger" />}
        </a>
      ))}
    </nav>
  )
}

export default TopBar
