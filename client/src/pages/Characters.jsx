// เฟส 3.10 B: ตัวละครของเรื่อง (โหมดนักแปลเท่านั้น กันสปอยล์) — ข้อมูลชุดเดียวกับคลังศัพท์ แก้ที่ไหนก็ได้ ไม่ขัดกัน
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, BookA, Check, Link2, Pencil, Plus, Star, Unlink } from 'lucide-react'
import { apiRequest } from '../api'
import { MergeDialog, MergeSuggestions } from '../components/MergeCharacters'
import CharacterProfileForm from '../components/CharacterProfileForm'
import ProfileSuggestion from '../components/ProfileSuggestion'
import SeriesNav from '../components/SeriesNav'
import { Button, Chip, Notice, Spinner } from '../components/ui'
import { glossaryStatus } from '../glossaryKinds'
import { GENDER_LABEL, NAME_TYPE_LABEL, WORLD_LABEL, groupLabels, hasPronouns, sameThaiName } from '../lib/characterProfile'
import { paginate } from '../lib/glossaryList'
import { navigate, readPath } from '../lib/router'
import { inputClass } from '../lib/styles'
import { useToast } from '../lib/useToast'

const PAGE = 30
const FILTERS = [
  ['all', 'ทั้งหมด', () => true],
  ['suggested', 'ระบบเสนอ', (c) => Boolean(c.profile?.suggested)],
  ['empty', 'ยังไม่มีสรรพนาม', (c) => !hasPronouns(c.profile)],
  ['trial', 'ชื่อรอตรวจ', (c) => glossaryStatus(c).key === 'trial'],
  ['same', 'ชื่อไทยซ้ำ', (c) => c.sameThai.length > 0],
]

const fetchAll = (id) => Promise.all([apiRequest(`/series/${id}`), apiRequest(`/series/${id}/characters`), apiRequest(`/series/${id}/characters/merge-suggestions`).catch(() => []), apiRequest(`/series/${id}/glossary`)]) // หาคู่ไม่ได้ ก็ยังดูตัวละครได้

function Characters({ seriesId }) {
  const [series, setSeries] = useState(null)
  const [characters, setCharacters] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [pageNo, setPageNo] = useState(1)
  const [editingId, setEditingId] = useState(null)
  const [entries, setEntries] = useState([]) // ศัพท์ทั้งเรื่อง (คำแปลของตระกูล/สังกัด)
  const [group, setGroup] = useState('') // กรองตามตระกูล/สังกัด
  const [pairs, setPairs] = useState([]) // คู่ที่น่าจะเป็นคนเดียวกัน
  const [merging, setMerging] = useState(null) // การ์ดที่กด "รวมกับ…"
  const [adding, setAdding] = useState(null) // { source, target } | null
  const [toast, showToast] = useToast()

  const load = useCallback(
    () =>
      fetchAll(seriesId).then(([s, list, merges, glossary]) => {
        setEntries(glossary)
        setSeries(s)
        setCharacters(list)
        setPairs(merges)
      }),
    [seriesId]
  )
  useEffect(() => {
    let cancelled = false
    fetchAll(seriesId).then(
      ([s, list, merges, glossary]) => {
        if (cancelled) return
        setEntries(glossary)
        setSeries(s)
        setCharacters(list)
        setPairs(merges)
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId])

  // ชื่อเรียกอื่นไม่มีการ์ดของตัวเอง (อยู่ในการ์ดตัวหลัก) · ตัวที่เจอบ่อยขึ้นก่อน
  const mains = useMemo(
    () => (characters ?? []).filter((c) => c.aliasOf === null).map((c) => ({ ...c, sameThai: sameThaiName(c, characters) })).sort((a, b) => b.chapterCount - a.chapterCount || a.source.localeCompare(b.source)),
    [characters]
  )
  const byAlias = useMemo(() => new Map((characters ?? []).map((c) => [c.source.toLowerCase(), c])), [characters])

  if (error && !series) return <Notice type="error">{error}</Notice>
  if (!series || !characters) return <Spinner text="กำลังโหลดตัวละคร..." />

  const fail = (err) => setError(err.message)
  const run = async (task, message) => {
    try {
      await task()
      await load()
      setError('')
      if (message) showToast(message)
      return true
    } catch (err) {
      fail(err)
      return false
    }
  }
  const saveProfile = async (id, changes) => {
    if (await run(() => apiRequest(`/glossary/${id}`, { method: 'PUT', body: changes }), 'บันทึกแล้ว')) setEditingId(null)
  }
  const setAliases = (c, aliases, message) =>
    run(() => apiRequest(`/glossary/${c.id}`, { method: 'PUT', body: { profile: { ...c.profile, aliases } } }), message)

  const merge = (main, other, type) =>
    run(() => apiRequest(`/glossary/${main.id}/merge`, { method: 'POST', body: { otherId: other.id, type } }), `รวม ${other.target} เข้ากับ ${main.target} แล้ว`)
  const refuse = (main, other) => run(() => apiRequest(`/glossary/${main.id}/not-same`, { method: 'POST', body: { otherId: other.id } }), 'ไม่เสนอคู่นี้อีก')

  const test = FILTERS.find(([key]) => key === filter)[2]
  const q = query.trim().toLowerCase()
  const matches = (c) =>
    !q ||
    [c.source, c.target, c.note, c.profile?.role, ...groupLabels(c.profile, entries).map((g) => g.label), ...(c.profile?.aliases ?? []).flatMap((a) => [a.name, byAlias.get(a.name.toLowerCase())?.target])].some((t) =>
      t?.toLowerCase().includes(q)
    )
  const inGroup = (c, name) => (c.profile?.groups ?? []).some((g) => g.toLowerCase() === name.toLowerCase())
  const groupNames = [...new Map(mains.flatMap((c) => groupLabels(c.profile, entries)).map((g) => [g.name.toLowerCase(), g])).values()]
  const found = mains.filter((c) => test(c) && matches(c) && (!group || inGroup(c, group)))
  const { page, pages, items } = paginate(found, pageNo, PAGE)
  const change = (fn) => {
    setPageNo(1)
    fn()
  }

  return (
    <div className="space-y-4">
      <a href={`#/s/${seriesId}`} className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> {series.name}
      </a>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 flex-1 text-xl font-semibold">ตัวละคร</h1>
        <Button icon={Plus} onClick={() => setAdding(adding ? null : { source: '', target: '' })} aria-expanded={Boolean(adding)}>
          เพิ่มตัวละคร
        </Button>
      </div>
      <SeriesNav seriesId={seriesId} active="characters" chapterCount={series.chapterCount} trialCount={series.trialCount} />
      {error && (
        <Notice type="error" onClose={() => setError('')}>
          {error}
        </Notice>
      )}

      <MergeSuggestions pairs={pairs} characters={characters} onMerge={merge} onRefuse={refuse} />
      {merging && <MergeDialog entry={merging} mains={mains} onMerge={merge} onClose={() => setMerging(null)} />}

      {adding && (
        <form
          className="grid gap-2 rounded-lg border border-border bg-surface p-4 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault()
            const body = { source: adding.source.trim(), target: adding.target.trim(), kind: 'character' }
            if (byAlias.has(body.source.toLowerCase())) return setError(`มีตัวละคร “${body.source}” อยู่แล้ว`)
            if (await run(() => apiRequest(`/series/${seriesId}/glossary`, { method: 'POST', body }), `เพิ่ม ${body.target} แล้ว`)) setAdding(null)
          }}
        >
          <input autoFocus className={inputClass} placeholder="ชื่อในต้นฉบับ เช่น Sunny" aria-label="ชื่อในต้นฉบับ" value={adding.source} onChange={(e) => setAdding({ ...adding, source: e.target.value })} />
          <input className={inputClass} placeholder="ชื่อไทย เช่น ซันนี่" aria-label="ชื่อไทย" value={adding.target} onChange={(e) => setAdding({ ...adding, target: e.target.value })} />
          <Button type="submit" variant="translator" disabled={!adding.source.trim() || !adding.target.trim()}>
            เพิ่ม
          </Button>
        </form>
      )}

      {mains.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-text-muted">
          ยังไม่มีตัวละคร · แปลตอนแรก ระบบจะจดให้เอง หรือกด “เพิ่มตัวละคร”
        </p>
      ) : (
        <>
          <input type="search" value={query} onChange={(e) => change(() => setQuery(e.target.value))} placeholder="ค้นหาตัวละคร" aria-label="ค้นหาตัวละคร" className={inputClass} />
          <div role="group" aria-label="กรองตัวละคร" className="flex flex-wrap gap-2">
            {FILTERS.map(([key, label, fn]) => {
              const count = mains.filter(fn).length
              return (
                (key === 'all' || key === filter || count > 0) && (
                  <Chip key={key} tone="translator" selected={filter === key} onClick={() => change(() => setFilter(key))}>
                    {label} {count}
                  </Chip>
                )
              )
            })}
          </div>
          {(groupNames.length > 0 || group) && (
            <select aria-label="กรองตามตระกูล/สังกัด" value={group} onChange={(e) => change(() => setGroup(e.target.value))} className={`${inputClass} max-w-72`}>
              <option value="">ทุกตระกูล/สังกัด</option>
              {groupNames.map((g) => (
                <option key={g.name} value={g.name}>
                  {g.label} · {mains.filter((c) => inGroup(c, g.name)).length} คน
                </option>
              ))}
            </select>
          )}
          {found.length === 0 && (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-text-muted">
              <p className="mb-3">ไม่พบตัวละครที่ตรงกับที่ค้นหาหรือกรองไว้</p>
              <Button
                onClick={() =>
                  change(() => {
                    setQuery('')
                    setGroup('')
                    setFilter('all')
                  })
                }
              >
                ดูทั้งหมด
              </Button>
            </div>
          )}
          <ul className="grid gap-3 md:grid-cols-2">
            {items.map((c) => (
              <li key={c.id} className={`min-w-0 rounded-lg border border-border bg-surface p-4 ${editingId === c.id ? 'md:col-span-2' : ''}`}>
                {editingId === c.id ? (
                  <CharacterProfileForm entry={c} entries={entries} onCancel={() => setEditingId(null)} onSave={saveProfile} />
                ) : (
                  <Card
                    c={c}
                    byAlias={byAlias}
                    groups={groupLabels(c.profile, entries)}
                    onGroup={(name) => change(() => setGroup(name))}
                    onEdit={() => setEditingId(c.id)}
                    onConfirm={() => run(() => apiRequest(`/glossary/${c.id}`, { method: 'PUT', body: {} }), 'ยืนยันชื่อแล้ว')}
                    onMerge={() => setMerging(c)}
                    onFirst={(number) => run(() => apiRequest(`/glossary/${c.id}/first-chapter`, { method: 'PUT', body: { number } }), 'บันทึกบทที่ปรากฏตัวแล้ว')}
                    onUnlink={(alias) => setAliases(c, c.profile.aliases.filter((a) => a !== alias), `แยก ${alias.name} ออกแล้ว`)}
                    onMakeMain={(alias) => run(() => apiRequest(`/glossary/${c.id}/make-main`, { method: 'POST', body: { name: alias.name } }), `ใช้ ${alias.name} เป็นชื่อหลักแล้ว`)}
                    onChanged={load}
                    onError={fail}
                  />
                )}
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label="หน้าของตัวละคร" className="flex items-center justify-end gap-2 text-sm">
              <Button disabled={page <= 1} onClick={() => setPageNo(page - 1)}>
                ก่อนหน้า
              </Button>
              หน้า {page}/{pages}
              <Button disabled={page >= pages} onClick={() => setPageNo(page + 1)}>
                ถัดไป
              </Button>
            </nav>
          )}
        </>
      )}
      {toast}
    </div>
  )
}

function Card({ c, byAlias, groups, onGroup, onEdit, onConfirm, onMerge, onFirst, onUnlink, onMakeMain, onChanged, onError }) {
  const p = c.profile ?? {}
  const status = glossaryStatus(c)
  const facts = [GENDER_LABEL[p.gender], WORLD_LABEL[p.world], p.role].filter(Boolean)
  return (
    <article className="space-y-3">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold break-words">{c.target}</h2>
          <p className="text-sm break-words text-text-muted">
            {c.source}
            {p.nameType && ` · ${NAME_TYPE_LABEL[p.nameType]}`}
          </p>
        </div>
        {status.key === 'trial' && <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${status.className}`}>{status.label}</span>}
      </header>

      <FirstSeen c={c} onFirst={onFirst} />

      {groups.length > 0 && (
        <p className="text-sm">
          <span className="text-text-muted">ตระกูล/สังกัด </span>
          {groups.map((g, i) => (
            <span key={g.name}>
              {i > 0 && ', '}
              <button type="button" className="min-h-11 cursor-pointer underline sm:min-h-0" title="ดูทุกคนในสังกัดนี้" onClick={() => onGroup(g.name)}>
                {g.label}
              </button>
            </span>
          ))}
        </p>
      )}
      {facts.length > 0 && <p className="text-sm">{facts.join(' · ')}</p>}
      {hasPronouns(p) || p.special?.length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md bg-surface-2 p-2 text-sm">
          <dt className="text-text-muted">แทนตัวเอง</dt>
          <dd>{p.self || '—'}</dd>
          <dt className="text-text-muted">เรียกคนอื่น</dt>
          <dd>{p.others || '—'}</dd>
          {p.special?.map((s) => (
            <div key={s.to} className="contents">
              <dt className="text-text-muted">พูดกับ{s.to}</dt>
              <dd>{s.use}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-text-muted">ยังไม่มีสรรพนาม AI จะเลือกเอง</p>
      )}

      {p.aliases?.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border text-sm" aria-label="ชื่ออื่นของคนนี้">
          {p.aliases.map((a) => (
            <li key={a.name} className="flex items-center gap-1 pl-3">
              <span className="min-w-0 flex-1 py-1 break-words">
                {byAlias.get(a.name.toLowerCase())?.target ?? <em className="text-text-muted">ยังไม่มีคำแปล</em>} <span className="text-text-muted">{a.name}</span>
                {a.type && <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs whitespace-nowrap">{NAME_TYPE_LABEL[a.type]}</span>}
              </span>
              <button
                type="button"
                aria-label={`ใช้ ${a.name} เป็นชื่อหลัก`}
                title="ใช้เป็นชื่อหลัก"
                onClick={() => onMakeMain(a)}
                className="inline-flex size-11 cursor-pointer items-center justify-center text-text-muted hover:text-text sm:size-9"
              >
                <Star size={14} aria-hidden="true" />
              </button>
              <button type="button" aria-label={`แยก ${a.name} ออก`} title="แยกออก" onClick={() => onUnlink(a)} className="inline-flex size-11 cursor-pointer items-center justify-center text-text-muted hover:text-text sm:size-9">
                <Unlink size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {c.sameThai.length > 0 && (
        <p className="flex items-start gap-1 rounded-md bg-accent-soft p-2 text-sm">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>ชื่อไทยซ้ำกับ {c.sameThai.join(', ')} · ถ้าคนเดียวกันให้ผูก ถ้าคนละคนควรเปลี่ยนคำแปล</span>
        </p>
      )}
      {c.note && <p className="text-sm text-text-muted">{c.note}</p>}
      <ProfileSuggestion entry={c} onChanged={onChanged} onError={onError} />

      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={Pencil} onClick={onEdit}>
          แก้ข้อมูล
        </Button>
        {status.key === 'trial' && (
          <Button size="sm" icon={Check} onClick={onConfirm}>
            ชื่อถูกแล้ว
          </Button>
        )}
        <Button size="sm" icon={Link2} onClick={onMerge}>
          รวมกับ…
        </Button>
        <Button size="sm" variant="ghost" icon={BookA} onClick={() => navigate(`/s/${c.seriesId}/glossary?q=${encodeURIComponent(c.source)}`)}>
          คลังศัพท์
        </Button>
      </div>
    </article>
  )
}

const chapterName = (number) => (number > 0 ? `บทที่ ${number}` : 'ตอนนำ')

// พูดถึงครั้งแรก / ปรากฏตัวครั้งแรก (คนละเรื่อง: เรนถูกพูดถึงบท 1 แต่ยังไม่โผล่) · บทที่ระบบเดา กดยืนยันได้
function FirstSeen({ c, onFirst }) {
  const confirmed = c.profile?.firstChapter ?? null
  const guess = c.appearance
  const link = (number, id) => (
    <button type="button" className="min-h-11 cursor-pointer text-text underline sm:min-h-0" onClick={() => navigate(readPath({ seriesId: c.seriesId, number, id }))}>
      {chapterName(number)}
    </button>
  )
  if (!c.mention && confirmed === null) return <p className="text-sm text-text-muted">ยังไม่เจอในตอนที่มี</p>
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {c.mention && (
        <>
          <dt className="text-text-muted">พูดถึงครั้งแรก</dt>
          <dd title={c.mention.excerpt}>
            {link(c.mention.number, c.mention.chapterId)} · เจอ {c.chapterCount} บท
          </dd>
        </>
      )}
      <dt className="text-text-muted">ปรากฏตัวครั้งแรก</dt>
      <dd>
        {confirmed !== null ? (
          chapterName(confirmed)
        ) : guess ? (
          <span className="flex flex-wrap items-center gap-x-2">
            <span title={guess.excerpt}>{link(guess.number, guess.chapterId)} (ระบบเดา)</span>
            {guess.number !== null && (
              <button type="button" className="min-h-11 cursor-pointer text-translator underline sm:min-h-0" onClick={() => onFirst(guess.number)}>
                ใช่ บทนี้
              </button>
            )}
          </span>
        ) : (
          'ยังไม่พบว่าอยู่ในฉาก'
        )}
      </dd>
      {confirmed === null && guess && <dd className="col-span-2 text-xs break-words text-text-muted">“{guess.excerpt}”</dd>}
    </dl>
  )
}

export default Characters
