// รายการศัพท์แบบอ่านเร็ว: ป้ายขึ้นเฉพาะคำที่ต้องดู (คำปกติแสดงแค่ประเภท)
import { KIND_LABEL, glossaryStatus } from '../glossaryKinds'

const initial = (entry) => (entry.source[0] ?? '').toUpperCase()

function TermList({ items, letters, selectedId, dups, drafts, onSelect }) {
  return (
    <ul className="overflow-hidden rounded-lg border border-border bg-surface">
      {items.map((e, i) => {
        const head = letters && (i === 0 || initial(items[i - 1]) !== initial(e)) ? initial(e) : ''
        const warn = drafts.get(e.id)?.dirty ? 'ยังไม่บันทึก' : glossaryStatus(e).key === 'trial' ? 'รอตรวจ' : ''
        const tag = warn || (dups.has(e.id) ? 'คำแปลซ้ำ' : '')
        return (
          <li key={e.id} className="border-t border-border first:border-t-0">
            {head && (
              <p aria-hidden="true" className="border-b border-border bg-surface-2 px-4 py-1 text-xs font-semibold text-text-muted">
                {head}
              </p>
            )}
            <button
              type="button"
              id={`term-${e.id}`}
              aria-pressed={selectedId === e.id}
              onClick={() => onSelect(e.id)}
              className={`flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left -outline-offset-2 ${selectedId === e.id ? 'lg:bg-translator-soft' : 'hover:bg-surface-2'}`}
            >
              <span className="min-w-0 flex-1 sm:grid sm:grid-cols-2 sm:items-center sm:gap-3">
                <span className="block font-medium break-words sm:order-2">{e.target}</span>
                <span lang="en" className="block text-sm break-words text-text-muted sm:order-1">
                  {e.source}
                </span>
              </span>
              {tag ? (
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs ${warn ? 'bg-accent-soft text-text' : 'bg-surface-2 text-text-muted'}`}>{tag}</span>
              ) : (
                <span className="shrink-0 text-xs text-text-muted">{KIND_LABEL[e.kind] ?? e.kind}</span>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export default TermList
