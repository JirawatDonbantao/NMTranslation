// เมนูในเรื่อง (โหมดนักแปล): รายการตอน · คลังศัพท์ · ตั้งค่าเรื่อง — ใช้ทั้งหน้าเรื่องและหน้าคลังศัพท์
function SeriesNav({ seriesId, active, chapterCount, trialCount }) {
  const items = [
    ['chapters', `#/s/${seriesId}`, 'รายการตอน', chapterCount],
    ['glossary', `#/s/${seriesId}/glossary`, 'คลังศัพท์', trialCount > 0 ? `รอตรวจ ${trialCount}` : null],
    ['settings', `#/s/${seriesId}?tab=settings`, 'ตั้งค่าเรื่อง', null],
  ]
  return (
    <nav aria-label="เมนูในเรื่อง" className="flex overflow-x-auto border-b border-border [scrollbar-width:none]">
      {items.map(([key, href, label, note]) => (
        <a
          key={key}
          href={href}
          aria-current={active === key ? 'page' : undefined}
          className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 border-b-[3px] px-2 text-sm whitespace-nowrap sm:px-3 sm:text-base outline-offset-[-3px] ${active === key ? 'border-translator font-semibold text-text' : 'border-transparent text-text-muted hover:text-text'}`}
        >
          {label}
          {note != null && <span className="rounded-full bg-surface-2 px-2 text-xs font-medium text-text">{note}</span>}
        </a>
      ))}
    </nav>
  )
}

export default SeriesNav
