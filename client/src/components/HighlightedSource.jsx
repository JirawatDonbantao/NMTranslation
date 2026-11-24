import { useMemo } from 'react'
import { profileSummary } from '../lib/characterProfile'

// เฟส 3.8 C: ขีดเส้นศัพท์ใน Glossary ในข้อความต้นฉบับ · ชี้/แตะแล้วเห็นคำแปล + โน้ต (+ สรรพนามของตัวละคร)
// กติกาการจับคำตรงกับ termInSource (ฝั่ง server เหมือนกัน): ชื่อตัวละคร/คำที่มีตัวใหญ่ = ตรงตัวพิมพ์ · ทั้งคำ · คำยาวก่อน
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function findMatches(text, terms) {
  const found = []
  const sorted = [...terms].sort((a, b) => b.source.length - a.source.length)
  for (const term of sorted) {
    const caseSensitive = term.kind === 'character' || /[A-Z]/.test(term.source)
    const re = new RegExp(`(?<![A-Za-z])${escape(term.source.trim())}(?![A-Za-z])`, caseSensitive ? 'g' : 'gi')
    for (const m of text.matchAll(re)) {
      const start = m.index
      const end = start + m[0].length
      if (found.some((f) => start < f.end && end > f.start)) continue // ทับคำที่ยาวกว่าที่เจอแล้ว
      found.push({ start, end, term })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

function tooltip(term) {
  return [`${term.source} → ${term.target}`, term.note, term.kind === 'character' ? profileSummary(term.profile) : '']
    .filter(Boolean)
    .join('\n')
}

// onCharacter(ศัพท์) = กดชื่อตัวละครในต้นฉบับแล้วเปิดการ์ด (เฟส 3.10 C) · ไม่ส่ง = แค่ชี้ดูคำแปล
function HighlightedSource({ text, terms, onCharacter }) {
  const parts = useMemo(() => {
    if (!text || !terms?.length) return [text]
    const out = []
    let at = 0
    for (const m of findMatches(text, terms)) {
      if (m.start > at) out.push(text.slice(at, m.start))
      out.push(
        <mark
          key={m.start}
          title={tooltip(m.term)}
          {...(onCharacter && m.term.kind === 'character'
            ? {
                role: 'button',
                tabIndex: 0,
                onClick: () => onCharacter(m.term),
                onKeyDown: (e) => ['Enter', ' '].includes(e.key) && (e.preventDefault(), onCharacter(m.term)),
              }
            : {})}
          className="cursor-help rounded-sm bg-transparent text-inherit underline decoration-translator decoration-dotted decoration-2 underline-offset-4"
        >
          {text.slice(m.start, m.end)}
        </mark>
      )
      at = m.end
    }
    if (at < text.length) out.push(text.slice(at))
    return out
  }, [text, terms, onCharacter])
  return <>{parts}</>
}

export default HighlightedSource
