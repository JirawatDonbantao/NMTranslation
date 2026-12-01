// ตระกูล/สังกัดของเรื่อง: สมาชิก คำแปล โน้ต เจอครั้งแรก · เพิ่ม/เอาสมาชิกออกได้ · นับเฉพาะที่รู้แล้ว ณ บทล่าสุดที่แปล
import { useEffect, useState } from 'react'
import { BookA, Plus, Users, X } from 'lucide-react'
import { apiRequest } from '../api'
import { groupsOf } from '../lib/characterProfile'
import { readPath } from '../lib/router'
import { inputClass } from '../lib/styles'
import Avatar from './Avatar'
import { Button, EmptyState } from './ui'

// people = ตัวละครหลัก (profile ครบ) · onOpen(ตัวละคร) · run(งาน, ข้อความ) = ทำแล้วโหลดใหม่
function GroupsView({ seriesId, people, entries, latest, focus, onOpen, run }) {
  const groups = groupsOf(people, entries, latest)
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (focus) document.getElementById(`group-${focus.toLowerCase()}`)?.scrollIntoView({ block: 'center' })
  }, [focus])

  const known = name.trim() && entries.find((e) => e.source.toLowerCase() === name.trim().toLowerCase())
  const add = async (e) => {
    e.preventDefault()
    setBusy(true)
    const ok = await run(
      () =>
        known
          ? apiRequest(`/glossary/${known.id}`, { method: 'PUT', body: { kind: 'group' } })
          : apiRequest(`/series/${seriesId}/glossary`, { method: 'POST', body: { source: name.trim(), target: target.trim(), kind: 'group', onlyNew: true } }),
      'เพิ่มตระกูล/สังกัดแล้ว'
    )
    setBusy(false)
    if (ok) {
      setName('')
      setTarget('')
    }
  }

  return (
    <div className="space-y-4">
      {groups.length === 0 && (
        <EmptyState icon={Users} title="ยังไม่มีตระกูล/สังกัด">
          เพิ่มด้านล่าง แล้วเลือกว่าใครอยู่ในสังกัดนี้ AI จะรู้ตอนแปลบทที่มีคนนั้น
        </EmptyState>
      )}
      <ul className="grid gap-3 lg:grid-cols-2">
        {groups.map((g) => (
          <li key={g.key} id={`group-${g.key}`} className={`min-w-0 scroll-mt-20 rounded-lg border bg-surface p-4 ${focus?.toLowerCase() === g.key ? 'border-translator' : 'border-border'}`}>
            <GroupCard group={g} people={people} seriesId={seriesId} onOpen={onOpen} run={run} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="grid gap-2 rounded-lg border border-border bg-surface p-4 sm:grid-cols-[1fr_1fr_auto]">
        <h2 className="font-semibold sm:col-span-3">เพิ่มตระกูล/สังกัด</h2>
        <input lang="en" className={inputClass} aria-label="ชื่อในต้นฉบับ" placeholder="ชื่อในต้นฉบับ เช่น Han Li" value={name} onChange={(e) => setName(e.target.value)} />
        {known ? (
          <p className="flex min-h-11 items-center text-sm">มีในคลังศัพท์แล้ว “{known.target}” {known.kind !== 'group' && 'จะเปลี่ยนประเภทให้'}</p>
        ) : (
          <input className={inputClass} aria-label="คำแปล" placeholder="คำแปล เช่น ฮันหลี" value={target} onChange={(e) => setTarget(e.target.value)} />
        )}
        <Button type="submit" variant="translator" icon={Plus} disabled={busy || !name.trim() || (known ? known.kind === 'group' : !target.trim())}>
          เพิ่ม
        </Button>
      </form>
    </div>
  )
}

function GroupCard({ group, people, seriesId, onOpen, run }) {
  const { entry, members } = group
  const [picked, setPicked] = useState('')
  const [usage, setUsage] = useState(null)
  const entryId = entry?.id
  useEffect(() => {
    if (!entryId) return
    let cancelled = false
    apiRequest(`/glossary/${entryId}/usage`).then(
      (data) => !cancelled && setUsage(data),
      () => {}
    )
    return () => {
      cancelled = true
    }
  }, [entryId])

  const rest = people.filter((c) => !(c.profile?.groups ?? []).some((g) => g.toLowerCase() === group.key))
  const setGroups = (c, groups, message) => run(() => apiRequest(`/glossary/${c.id}`, { method: 'PUT', body: { profile: { ...c.profile, groups }, profileBase: c.profile ?? {} } }), message)

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-reading text-xl font-semibold break-words">{entry?.target ?? group.name}</h2>
          <p lang="en" className="text-sm break-words text-text-muted">
            {group.name}
          </p>
        </div>
        <a
          href={`#/s/${seriesId}/glossary?q=${encodeURIComponent(group.name)}`}
          aria-label={`คลังศัพท์ ${group.name}`}
          title="เปิดในคลังศัพท์"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-text-muted hover:bg-surface-2 hover:text-text"
        >
          <BookA size={18} aria-hidden="true" />
        </a>
      </div>
      {!entry && <p className="text-sm text-text-muted">ยังไม่มีคำแปลในคลังศัพท์ เพิ่มชื่อนี้ในช่องด้านล่างได้</p>}
      {entry && entry.kind !== 'group' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-text-muted">ในคลังศัพท์ยังไม่ใช่ประเภทตระกูล</span>
          <Button size="sm" onClick={() => run(() => apiRequest(`/glossary/${entry.id}`, { method: 'PUT', body: { kind: 'group' } }), 'เปลี่ยนประเภทแล้ว')}>
            เปลี่ยนเป็นตระกูล/องค์กร
          </Button>
        </div>
      )}
      {entry?.note && <p className="text-sm break-words">{entry.note}</p>}
      {usage?.count > 0 && (
        <p className="text-sm text-text-muted">
          เจอ {usage.count} บท ครั้งแรก{' '}
          <a className="inline-flex min-h-11 items-center text-translator underline sm:min-h-0" href={`#${readPath({ seriesId, number: usage.first.number, id: usage.first.chapterId })}`}>
            {usage.first.number > 0 ? `บทที่ ${usage.first.number}` : 'ตอนนำ'}
          </a>
        </p>
      )}
      <ul aria-label={`สมาชิก ${members.length} คน`} className="space-y-1">
        {members.map((c) => (
          <li key={c.id} className="flex items-center gap-1">
            <button type="button" onClick={() => onOpen(c)} className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md px-1 text-left hover:bg-surface-2">
              <Avatar entry={c} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.target}</span>
                {c.profile?.role && <span className="block truncate text-sm text-text-muted">{c.profile.role}</span>}
              </span>
            </button>
            <button
              type="button"
              aria-label={`เอา ${c.target} ออกจาก ${group.name}`}
              title="เอาออกจากสังกัดนี้"
              onClick={() => setGroups(c, c.profile.groups.filter((g) => g.toLowerCase() !== group.key), `เอา ${c.target} ออกแล้ว`)}
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-2 hover:text-text"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {members.length === 0 && <p className="text-sm text-text-muted">ยังไม่มีสมาชิก</p>}
      {rest.length > 0 && (
        <div className="flex gap-2">
          <select aria-label={`เพิ่มคนใน ${group.name}`} className={inputClass} value={picked} onChange={(e) => setPicked(e.target.value)}>
            <option value="">เพิ่มคนในสังกัดนี้</option>
            {rest.map((c) => (
              <option key={c.id} value={c.id}>
                {c.target} ({c.source})
              </option>
            ))}
          </select>
          <Button
            disabled={!picked}
            onClick={async () => {
              const c = people.find((x) => x.id === Number(picked))
              setPicked('')
              if (c) await setGroups(c, [...(c.profile?.groups ?? []), group.name], `เพิ่ม ${c.target} แล้ว`)
            }}
          >
            เพิ่ม
          </Button>
        </div>
      )}
    </div>
  )
}

export default GroupsView
