// เมนูในเรื่อง (โหมดนักแปล): รายการตอน · ตัวละคร · คลังศัพท์ (+ ป้ายรอตรวจ กดแล้วเห็นเฉพาะคำรอตรวจ) · ตั้งค่าเรื่อง
function SeriesNav({ seriesId, active, chapterCount, trialCount }) {
  const tab = (key, href, label, note) => (
    <a
      href={href}
      aria-current={active === key ? 'page' : undefined}
      className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 border-b-[3px] px-2 text-[0.95rem] whitespace-nowrap -outline-offset-2 sm:px-3 sm:text-base ${active === key ? 'border-translator font-semibold text-text' : 'border-transparent text-text-muted hover:text-text'}`}
    >
      {label}
      {note != null && <span className="text-xs font-normal text-text-muted">{note}</span>}
    </a>
  )
  return (
    <nav aria-label="เมนูในเรื่อง" className="flex items-center overflow-x-auto border-b border-border [scrollbar-width:none]">
      {tab('chapters', `#/s/${seriesId}`, 'รายการตอน', chapterCount)}
      {tab('glossary', `#/s/${seriesId}/glossary`, 'คลังศัพท์')}
      {trialCount > 0 && (
        <a href={`#/s/${seriesId}/glossary?status=trial`} className="inline-flex min-h-11 shrink-0 items-center text-text -outline-offset-2" aria-label={`ศัพท์รอตรวจ ${trialCount} คำ`}>
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium whitespace-nowrap">รอตรวจ {trialCount}</span>
        </a>
      )}
      {tab('characters', `#/s/${seriesId}/characters`, 'ตัวละคร')}
      {tab('settings', `#/s/${seriesId}?tab=settings`, 'ตั้งค่าเรื่อง')}
    </nav>
  )
}

export default SeriesNav
