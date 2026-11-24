// เฟส 3.10 B: ตัวละครของเรื่อง (โหมดนักแปลเท่านั้น กันสปอยล์) — ข้อมูลชุดเดียวกับคลังศัพท์ แก้ที่ไหนก็ได้ ไม่ขัดกัน
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BookA, Check, Link2, Pencil, Plus, Search, SearchX, Star, Unlink, Users } from 'lucide-react'
import { apiRequest } from '../api'
import { MergeDialog, MergeSuggestions } from '../components/MergeCharacters'
import CharacterProfileForm from '../components/CharacterProfileForm'
import ProfileSuggestion from '../components/ProfileSuggestion'
import PageHead from '../components/PageHead'
import Sheet from '../components/Sheet'
import SeriesNav from '../components/SeriesNav'
import { Button, Chip, EmptyState, LoadError, Notice, Spinner } from '../components/ui'
import { glossaryStatus } from '../glossaryKinds'
import { GENDER_LABEL, NAME_TYPE_LABEL, WORLD_LABEL, groupLabels, hasPronouns, sameThaiName } from '../lib/characterProfile'
import { paginate } from '../lib/glossaryList'
import { navigate, readPath } from '../lib/router'
import { inputClass } from '../lib/styles'
import { useConfirm } from '../lib/useConfirm'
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

function Characters({ seriesId, initialQuery = '' }) {
  const [series, setSeries] = useState(null)
  const [characters, setCharacters] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState(null) // การ์ดที่เปิดดู
  const [dirty, setDirty] = useState(false) // ฟอร์มในแผ่นแก้ค้าง
  const [dialog, confirm] = useConfirm()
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
        // มาจากคลังศัพท์ → เปิดการ์ดของคนนั้น (ชื่ออื่น = การ์ดของตัวหลัก)
        const exact = initialQuery && list.find((c) => c.source === initialQuery)
        if (exact) setOpenId(exact.aliasOf ?? exact.id)
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId, initialQuery])

  useEffect(() => {
    if (!dirty) return
    const onLeave = (e) => e.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty])

  // ชื่อเรียกอื่นไม่มีการ์ดของตัวเอง (อยู่ในการ์ดตัวหลัก) · ตัวที่เจอบ่อยขึ้นก่อน
  const mains = useMemo(
    () => (characters ?? []).filter((c) => c.aliasOf === null).map((c) => ({ ...c, sameThai: sameThaiName(c, characters) })).sort((a, b) => b.chapterCount - a.chapterCount || a.source.localeCompare(b.source)),
    [characters]
  )
  const byAlias = useMemo(() => new Map((characters ?? []).map((c) => [c.source.toLowerCase(), c])), [characters])

  if (error && !series) return <LoadError message={error} />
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
    if (await run(() => apiRequest(`/glossary/${id}`, { method: 'PUT', body: changes }), 'บันทึกแล้ว')) {
      setEditingId(null)
      setDirty(false)
    }
  }
  const setAliases = (c, aliases, message) =>
    run(() => apiRequest(`/glossary/${c.id}`, { method: 'PUT', body: { profile: { ...c.profile, aliases } } }), message)

  const merge = (main, other, type) =>
    run(() => apiRequest(`/glossary/${main.id}/merge`, { method: 'POST', body: { otherId: other.id, type } }), `รวม ${other.target} เข้ากับ ${main.target} แล้ว`)
  const refuse = (main, other) => run(() => apiRequest(`/glossary/${main.id}/not-same`, { method: 'POST', body: { otherId: other.id } }), 'ไม่เสนอคู่นี้อีก')

  const opened = mains.find((c) => c.id === openId) ?? null
  // ปิดแผ่น/เลิกแก้ ทั้งที่แก้ค้าง → ถามก่อน
  const leaveForm = async () => {
    if (dirty && !(await confirm({ title: 'ทิ้งที่แก้ไว้?', lines: ['ข้อมูลที่พิมพ์ในฟอร์มนี้ยังไม่ได้บันทึก'], confirmLabel: 'ทิ้งที่แก้', cancelLabel: 'กลับไปแก้ต่อ', tone: 'danger' }))) return false
    setDirty(false)
    setEditingId(null)
    return true
  }
  const closeSheet = async () => {
    if (await leaveForm()) {
      setOpenId(null)
      setError('')
    }
  }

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
      {dialog}
      <PageHead series={series} title="ตัวละคร">
        <Button icon={Plus} onClick={() => setAdding(adding ? null : { source: '', target: '' })} aria-expanded={Boolean(adding)}>
          เพิ่มตัวละคร
        </Button>
      </PageHead>
      <SeriesNav seriesId={seriesId} active="characters" chapterCount={series.chapterCount} trialCount={series.trialCount} />
      {error && !opened && (
        <Notice type="error" onClose={() => setError('')}>
          {error}
        </Notice>
      )}

      <MergeSuggestions pairs={pairs} characters={characters} onMerge={merge} onRefuse={refuse} />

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
        <EmptyState
          icon={Users}
          title="ยังไม่มีตัวละคร"
          action={
            <Button icon={Plus} onClick={() => setAdding({ source: '', target: '' })}>
              เพิ่มตัวละคร
            </Button>
          }
        >
          แปลตอนแรกแล้วระบบจะจดชื่อให้เอง ใส่สรรพนามไว้ AI จะใช้ตามทุกตอน
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-52 flex-1">
              <span className="sr-only">ค้นหาตัวละคร</span>
              <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted" aria-hidden="true" />
              <input type="search" value={query} onChange={(e) => change(() => setQuery(e.target.value))} placeholder="ค้นหาชื่อ บทบาท สังกัด" className={`${inputClass} pl-9`} />
            </label>
            {(groupNames.length > 0 || group) && (
              <div className="w-full sm:w-64">
                <select aria-label="กรองตามตระกูล/สังกัด" value={group} onChange={(e) => change(() => setGroup(e.target.value))} className={inputClass}>
                  <option value="">ทุกตระกูล/สังกัด</option>
                  {groupNames.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.label} · {mains.filter((c) => inGroup(c, g.name)).length} คน
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div role="group" aria-label="กรองตัวละคร" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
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
          {found.length === 0 && (
            <EmptyState
              icon={SearchX}
              title={query.trim() ? `ไม่พบ “${query.trim()}”` : 'ไม่มีตัวละครในกลุ่มนี้'}
              action={
                <Button
                  onClick={() =>
                    change(() => {
                      setQuery('')
                      setGroup('')
                      setFilter('all')
                    })
                  }
                >
                  ดูทุกคน
                </Button>
              }
            />
          )}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((c) => (
              <li key={c.id} className="min-w-0">
                <PersonTile c={c} byAlias={byAlias} groups={groupLabels(c.profile, entries)} onOpen={() => setOpenId(c.id)} />
              </li>
            ))}
          </ul>
          {opened && (
            <Sheet title="ตัวละคร" onClose={closeSheet}>
              {error && (
                <div className="mb-4">
                  <Notice type="error" onClose={() => setError('')}>
                    {error}
                  </Notice>
                </div>
              )}
              {editingId === opened.id ? (
                <CharacterProfileForm key={opened.id} entry={opened} entries={entries} onCancel={leaveForm} onSave={saveProfile} onDirty={() => setDirty(true)} />
              ) : (
                <Card
                  c={opened}
                  byAlias={byAlias}
                  groups={groupLabels(opened.profile, entries)}
                  onGroup={(name) => {
                    setOpenId(null)
                    change(() => setGroup(name))
                  }}
                  onEdit={() => setEditingId(opened.id)}
                  onConfirm={() => run(() => apiRequest(`/glossary/${opened.id}`, { method: 'PUT', body: {} }), 'ยืนยันชื่อแล้ว')}
                  onMerge={() => setMerging(opened)}
                  onFirst={(number) => run(() => apiRequest(`/glossary/${opened.id}/first-chapter`, { method: 'PUT', body: { number } }), 'บันทึกบทที่ปรากฏตัวแล้ว')}
                  onUnlink={(alias) => setAliases(opened, opened.profile.aliases.filter((a) => a !== alias), `แยก ${alias.name} ออกแล้ว`)}
                  onMakeMain={(alias) => run(() => apiRequest(`/glossary/${opened.id}/make-main`, { method: 'POST', body: { name: alias.name } }), `ใช้ ${alias.name} เป็นชื่อหลักแล้ว`)}
                  onChanged={load}
                  onError={fail}
                />
              )}
            </Sheet>
          )}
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
      {merging && <MergeDialog entry={merging} mains={mains} onMerge={merge} onClose={() => setMerging(null)} />}
      {toast}
    </div>
  )
}

// การ์ดย่อ: ชื่อ + สิ่งที่ต้องใช้ตอนแปล (สรรพนาม) · กดดูรายละเอียดทั้งหมด
function PersonTile({ c, byAlias, groups, onOpen }) {
  const p = c.profile ?? {}
  const aliases = (p.aliases ?? []).map((a) => byAlias.get(a.name.toLowerCase())?.target ?? a.name)
  const tag = p.suggested ? 'ระบบเสนอข้อมูล' : glossaryStatus(c).key === 'trial' ? 'ชื่อรอตรวจ' : c.sameThai.length ? 'ชื่อไทยซ้ำ' : ''
  return (
    <button type="button" onClick={onOpen} className="flex h-full w-full cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:border-control">
      <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-translator-soft font-reading text-xl font-semibold text-translator">
        {Array.from(c.target.replace(/^[เแโใไ]+/, ''))[0] ?? '?'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg leading-snug font-semibold break-words">{c.target}</span>
        <span lang="en" className="block text-sm break-words text-text-muted">
          {c.source}
        </span>
        {aliases.length > 0 && <span className="line-clamp-1 text-sm text-text-muted">อีกชื่อ {aliases.join(', ')}</span>}
        {groups.length > 0 && <span className="line-clamp-1 text-sm">{groups.map((g) => g.label).join(', ')}</span>}
        {hasPronouns(p) ? (
          <span className="mt-2 block text-sm break-words">
            <span className="text-text-muted">แทนตัว</span> {p.self || '—'} <span className="ml-2 text-text-muted">เรียก</span> {p.others || '—'}
          </span>
        ) : (
          <span className="mt-2 block text-sm text-text-muted">ยังไม่มีสรรพนาม</span>
        )}
        {tag && <span className="mt-2 inline-block rounded-md bg-accent-soft px-2 py-0.5 text-xs">{tag}</span>}
      </span>
    </button>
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
          <h3 className="font-reading text-2xl leading-snug font-semibold break-words">{c.target}</h3>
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
  if (!c.mention && confirmed === null) return <p className="text-sm text-text-muted">ยังไม่เจอในบทที่แปลแล้ว</p>
  return (
    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-sm">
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
