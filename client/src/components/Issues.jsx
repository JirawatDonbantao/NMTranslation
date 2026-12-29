// จุดที่ต้องตรวจ: รายการที่กดแล้วพาไปจุดนั้น + ระบายสีคำในย่อหน้า + ป้ายข้างย่อหน้า (โต๊ะนักแปล / ห้องอ่านโหมดนักแปล)
import { AlertTriangle, ArrowLeftRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { splitMarks, stepPlace } from '../lib/issues'
import { Button, IconButton } from './ui'

const SERIOUS = new Set(['typo', 'avoid', 'leftover'])
const MARK = {
  serious: 'bg-danger-soft decoration-danger',
  soft: 'bg-accent-soft decoration-accent',
}

// สี + เส้นใต้หยัก (ไม่ใช้สีอย่างเดียว) · จุดที่กำลังดูมีกรอบ
export function MarkedText({ text, marks }) {
  if (!marks.length) return text
  return splitMarks(text, marks).map((part, i) =>
    part.mark ? (
      <mark
        key={i}
        title={part.mark.label}
        data-active={part.mark.active || undefined}
        className={`rounded-sm text-inherit underline decoration-wavy decoration-2 underline-offset-4 ${SERIOUS.has(part.mark.kind) ? MARK.serious : MARK.soft} ${part.mark.active ? 'outline-2 outline-offset-2 outline-text' : ''}`}
      >
        {part.text}
      </mark>
    ) : (
      <span key={i}>{part.text}</span>
    )
  )
}

export function IssueBadges({ issues: all }) {
  const issues = all.filter((issue) => !issue.quiet)
  if (!issues.length) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1 font-ui text-xs font-normal" style={{ lineHeight: 1.4 }}>
      {issues.map((issue) => (
        <span key={issue.key} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-text ${SERIOUS.has(issue.kind) ? 'bg-danger-soft' : 'bg-accent-soft'}`}>
          <AlertTriangle size={12} className="shrink-0" aria-hidden="true" /> {issue.title}
        </span>
      ))}
    </span>
  )
}

// current = { key, at } จุดที่กำลังดู · onGo(issue, at) = ไปจุดที่ at ของเรื่องนั้น
// style = { mute, edit, busy } ปุ่มของสำนวน (lib/useStyleIssue)
// sense = { swap(issue, at), swapAll(issue, at), busy } ปุ่มสลับคำไทยของคำที่มีสองความหมาย (โต๊ะนักแปลเท่านั้น)
// issue.quiet = ไม่ใช่คำเตือน (คำนี้มีแบบเดียวทั้งบท) แสดงสีจาง ไม่มีเครื่องหมายเตือน
export function IssueList({ issues, current, onGo, style, sense }) {
  return (
    <ul className="space-y-1">
      {issues.map((issue) => {
        const here = current?.key === issue.key
        const at = here ? Math.min(current.at, issue.places.length - 1) : 0
        const place = issue.places[at]
        const many = issue.places.length > 1
        const same = issue.kind === 'sense' ? issue.places.filter((p) => p.text === place.text).length : 0
        const Icon = issue.quiet ? ArrowLeftRight : AlertTriangle
        return (
          <li key={issue.key} className={`flex flex-wrap items-start gap-1 rounded-md ${here ? 'bg-surface-2' : ''}`}>
            <button type="button" onClick={() => onGo(issue, at)} aria-current={here || undefined} className={`flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-1 rounded-md p-1 text-left hover:bg-surface-2 ${issue.quiet ? 'text-text-muted' : ''}`}>
              <Icon size={16} className={`mt-0.5 shrink-0 ${SERIOUS.has(issue.kind) ? 'text-danger' : ''}`} aria-hidden="true" />
              <span className="min-w-0 break-words">
                <span className="font-medium">ย่อหน้า {place.index}:</span> {issue.title}
                {(issue.kind === 'typo' || (here && issue.kind === 'sense')) && ` “${place.text}”`}
                {many && <span className="text-text-muted"> ({here ? `${at + 1}/` : ''}{issue.places.length} จุด)</span>}
                {issue.hint && <span className="block text-xs text-text-muted">{issue.hint}</span>}
                {issue.count > issue.places.length && <span className="block text-xs text-text-muted">แสดง {issue.places.length} จากทั้งหมด {issue.count} จุด</span>}
              </span>
            </button>
            {many && here && (
              <span className="flex shrink-0">
                <IconButton label="จุดก่อนหน้า" icon={ChevronLeft} onClick={() => onGo(issue, stepPlace(issue, at, -1))} />
                <IconButton label="จุดถัดไป" icon={ChevronRight} onClick={() => onGo(issue, stepPlace(issue, at, 1))} />
              </span>
            )}
            {sense && here && issue.kind === 'sense' && place.swap && (
              <span className="flex w-full flex-wrap gap-2 px-2 pb-2">
                <Button size="sm" disabled={sense.busy} onClick={() => sense.swap(issue, at)}>
                  จุดนี้เปลี่ยนเป็น “{place.swap}”
                </Button>
                {same > 1 && (
                  <Button size="sm" disabled={sense.busy} onClick={() => sense.swapAll(issue, at)}>
                    เปลี่ยน “{place.text}” ทั้งบท ({same} จุด) เป็น “{place.swap}”
                  </Button>
                )}
              </span>
            )}
            {style && issue.kind === 'style' && (
              <span className="flex w-full flex-wrap gap-1 pl-4">
                <Button size="sm" variant="ghost" disabled={style.busy} onClick={() => style.mute(issue)}>
                  ไม่ต้องเตือนคำนี้
                </Button>
                <Button size="sm" variant="ghost" disabled={style.busy} onClick={() => style.edit(issue)}>
                  แก้เงื่อนไข
                </Button>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
