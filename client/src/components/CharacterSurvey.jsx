// AI สำรวจตัวละคร (3.11): เลือกคน → 1 คำขอ → ตรวจข้อเสนอในแผ่นเดียว กดใช้/ทิ้งทีละคน หรือใช้ทั้งหมด
import { useEffect, useRef, useState } from 'react'
import { Check, Sparkles, Square, X } from 'lucide-react'
import { apiRequest, streamRequest } from '../api'
import { attemptText } from '../lib/attempt'
import { suggestionText } from '../lib/characterProfile'
import { refreshQuota } from '../lib/quota'
import Avatar from './Avatar'
import Sheet from './Sheet'
import { Button, EmptyState, Notice, Spinner } from './ui'

const FIELD_LABEL = { gender: 'เพศ', world: 'โลก', role: 'บทบาท', self: 'แทนตัว', others: 'เรียกคนอื่น' }

// people = ตัวละครหลักล่าสุด · onChanged = โหลดใหม่ · confirm = กล่องยืนยันของหน้า
function CharacterSurvey({ seriesId, people, onChanged, onClose, showToast, confirm, startReview = false }) {
  const pending = people.filter((c) => c.profile?.suggested)
  const [step, setStep] = useState(startReview ? 'review' : 'pick')
  const [data, setData] = useState(null) // { people, max, latest }
  const [picked, setPicked] = useState(new Set())
  const [running, setRunning] = useState(null) // { startedAt, attempt }
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null) // { asked, count }
  const controller = useRef(null)

  useEffect(() => {
    if (step !== 'pick') return
    let cancelled = false
    apiRequest(`/series/${seriesId}/characters/survey`).then(
      (d) => {
        if (cancelled) return
        setData(d)
        setPicked(new Set(d.people.filter((p) => p.wanted).slice(0, d.max).map((p) => p.id)))
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId, step])

  // ปิดแผ่น/ออกจากหน้า = หยุด
  useEffect(() => () => controller.current?.abort(), [])
  const startedAt = running?.startedAt
  useEffect(() => {
    if (!startedAt) return
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - startedAt) / 1000)), 500)
    return () => clearInterval(timer)
  }, [startedAt])

  const run = async () => {
    const abort = new AbortController()
    controller.current = abort
    setError('')
    setSeconds(0)
    setRunning({ startedAt: Date.now(), attempt: null })
    try {
      const r = await streamRequest(`/series/${seriesId}/characters/survey`, { ids: [...picked] }, null, abort.signal, (event) => event.type === 'attempt' && setRunning((s) => s && { ...s, attempt: event }))
      await onChanged()
      setResult({ asked: r.asked, count: r.suggested.length })
      setStep('review')
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message)
    } finally {
      if (controller.current === abort) controller.current = null
      setRunning(null)
      refreshQuota()
    }
  }

  const close = async () => {
    if (running && !(await confirm({ title: 'หยุดสำรวจ?', lines: ['คำขอที่ส่งไปแล้วอาจถูกนับโควตา', 'ยังไม่มีข้อมูลไหนเปลี่ยน'], confirmLabel: 'หยุด', cancelLabel: 'รอต่อ' }))) return
    controller.current?.abort()
    onClose()
  }

  const answer = async (list, accept) => {
    setBusy(true)
    setError('')
    let done = 0
    try {
      for (const c of list) {
        await apiRequest(`/glossary/${c.id}/profile-suggestion${accept ? '/accept' : ''}`, { method: accept ? 'POST' : 'DELETE' })
        done += 1
      }
    } catch (err) {
      setError(list.length > 1 ? `ทำได้ ${done} จาก ${list.length} คน: ${err.message}` : err.message)
    }
    try {
      await onChanged()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
    if (done) showToast(accept ? `ใช้ข้อมูล ${done} คนแล้ว` : `ทิ้งข้อเสนอของ ${list[0].target} แล้ว`)
  }
  const acceptAll = async () => {
    const list = pending.filter((c) => !c.profile.suggested.sameAs) // ผูกชื่อเป็นคนเดียวกัน ต้องดูทีละคู่
    const ok = await confirm({
      title: `ใช้ข้อมูลที่เสนอทั้ง ${list.length} คน?`,
      lines: ['เติมเฉพาะช่องที่ยังว่าง ที่กรอกเองไม่ถูกทับ', 'แก้ทีหลังได้ในการ์ดของแต่ละคน · ไม่ใช้คำขอ'],
      confirmLabel: `ใช้ทั้ง ${list.length} คน`,
    })
    if (ok) answer(list, true)
  }

  if (step === 'review') {
    const bulk = pending.filter((c) => !c.profile.suggested.sameAs).length
    return (
      <Sheet title="ตรวจข้อมูลที่ระบบเสนอ" onClose={close}>
        <div className="space-y-4">
          {result && (
            <p className="text-sm text-text-muted">
              สำรวจ {result.asked} คน ได้ข้อเสนอที่มีหลักฐานในบท {result.count} คน
            </p>
          )}
          {error && (
            <Notice type="error" onClose={() => setError('')}>
              {error}
            </Notice>
          )}
          {pending.length === 0 ? (
            <EmptyState
              icon={Check}
              title={result && result.count === 0 ? 'ไม่มีข้อมูลใหม่ที่เชื่อได้' : 'ตรวจครบแล้ว'}
              action={<Button onClick={close}>ปิด</Button>}
            >
              {result && result.count === 0 ? 'บทที่แปลแล้วยังมีหลักฐานไม่พอ ลองใหม่เมื่อแปลเพิ่ม หรือกรอกเองในการ์ด' : ''}
            </EmptyState>
          ) : (
            <>
              <p className="text-sm">กดใช้แล้วเติมเฉพาะช่องว่าง AI จะใช้ตอนแปลบทถัดไป</p>
              <ul className="space-y-3">
                {pending.map((c) => (
                  <li key={c.id} className="rounded-lg border border-border p-4">
                    <div className="flex items-center gap-3">
                      <Avatar entry={c} size="sm" />
                      <p className="min-w-0 flex-1 font-medium break-words">
                        {c.target} <span className="font-normal text-text-muted">{c.source}</span>
                      </p>
                    </div>
                    <p className="mt-2 break-words">{suggestionText(c.profile.suggested)}</p>
                    {c.profile.suggested.why && (
                      <p lang="en" className="mt-2 border-l-2 border-translator pl-3 text-sm break-words text-text-muted">
                        {c.profile.suggested.why}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="translator" icon={Check} disabled={busy} onClick={() => answer([c], true)}>
                        {c.profile.suggested.sameAs ? 'ใช่ คนเดียวกัน' : 'ใช้'}
                      </Button>
                      <Button icon={X} disabled={busy} onClick={() => answer([c], false)}>
                        ทิ้ง
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {bulk > 1 && (
                <div className="sticky bottom-0 z-10 -mx-5 -mb-5 border-t border-border bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  <Button variant="translator" className="w-full" disabled={busy} onClick={acceptAll}>
                    ใช้ทั้ง {bulk} คน
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </Sheet>
    )
  }

  const toggle = (id) =>
    setPicked((set) => {
      const next = new Set(set)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const tooMany = data && picked.size > data.max
  return (
    <Sheet title="ให้ AI สำรวจตัวละคร" onClose={close}>
      <div className="space-y-4">
        {error && (
          <Notice type="error" onClose={() => setError('')}>
            {error}
          </Notice>
        )}
        {running ? (
          <div role="status" className="space-y-3 py-8 text-center">
            <Sparkles size={28} className="mx-auto animate-pulse text-translator" aria-hidden="true" />
            <p className="text-lg font-medium">กำลังอ่านบทที่แปลแล้ว</p>
            <p className="text-text-muted tabular-nums">{seconds} วินาที มักใช้ 1–3 นาที</p>
            {running.attempt && <p className="text-sm text-text-muted">{attemptText(running.attempt)}</p>}
            <Button icon={Square} onClick={() => controller.current?.abort()}>
              หยุด
            </Button>
          </div>
        ) : !data ? (
          !error && <Spinner text="กำลังดูว่าใครยังขาดข้อมูล..." />
        ) : data.people.length === 0 ? (
          <EmptyState icon={Check} title="ไม่มีใครต้องสำรวจ" action={<Button onClick={close}>ปิด</Button>}>
            ตัวละครที่เจอในบทที่แปลแล้วมีข้อมูลครบ หรือยังไม่มีบทที่แปล
          </EmptyState>
        ) : (
          <>
            <p>
              AI อ่านเฉพาะบทที่แปลแล้ว (ถึงบทที่ {data.latest}) แล้วเสนอเพศ โลก บทบาท และสรรพนาม ให้คุณกดรับทีละคน
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                เลือก {picked.size} จาก {data.people.length} คน
              </span>
              <Button size="sm" variant="ghost" onClick={() => setPicked(picked.size ? new Set() : new Set(data.people.slice(0, data.max).map((p) => p.id)))}>
                {picked.size ? 'ไม่เลือกเลย' : 'เลือกทั้งหมด'}
              </Button>
            </div>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {data.people.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
                    <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-translator)]" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                    <Avatar entry={p} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{p.target}</span>
                      <span className="block truncate text-sm text-text-muted">
                        {p.pending ? 'มีข้อเสนอรอตรวจอยู่' : p.refused ? 'เคยกดทิ้งข้อเสนอ' : `ยังไม่มี ${p.missing.map((f) => FIELD_LABEL[f]).join(' ')}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm text-text-muted">{p.chapterCount} บท</span>
                  </label>
                </li>
              ))}
            </ul>
            {tooMany && <p className="text-sm text-danger">เลือกได้ครั้งละไม่เกิน {data.max} คน</p>}
            <div className="sticky bottom-0 z-10 -mx-5 -mb-5 space-y-1 border-t border-border bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <Button variant="translator" icon={Sparkles} className="w-full" disabled={!picked.size || tooMany} onClick={run}>
                สำรวจ {picked.size} คน ใช้ประมาณ 1 คำขอ
              </Button>
              <p className="text-center text-sm text-text-muted">ได้เป็นข้อเสนอ ยังไม่เปลี่ยนข้อมูลจนกว่าจะกดใช้</p>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}

export default CharacterSurvey
