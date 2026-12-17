// เฟส 3.10 B: ตัวละครของเรื่อง (โหมดนักแปลเท่านั้น กันสปอยล์) — ข้อมูลชุดเดียวกับคลังศัพท์ แก้ที่ไหนก็ได้ ไม่ขัดกัน
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BookA, Check, ImagePlus, Link2, Pencil, Plus, Search, SearchX, Sparkles, Star, Trash2, Unlink, Users } from 'lucide-react'
import { apiRequest } from '../api'
import { MergeDialog, MergeSuggestions } from '../components/MergeCharacters'
import Avatar from '../components/Avatar'
import CharacterSurvey from '../components/CharacterSurvey'
import CharacterProfileForm from '../components/CharacterProfileForm'
import ProfileSuggestion from '../components/ProfileSuggestion'
import GroupsView from '../components/GroupsView'
import ImageCropper from '../components/ImageCropper'
import PageHead from '../components/PageHead'
import Sheet from '../components/Sheet'
import SeriesNav from '../components/SeriesNav'
import { Button, Chip, EmptyState, LoadError, Notice, Segmented, Spinner } from '../components/ui'
import { glossaryStatus } from '../glossaryKinds'
import { GENDER_LABEL, NAME_TYPE_LABEL, WORLD_LABEL, groupLabels, hasPronouns, hiddenAt, profileAt, sameThaiName } from '../lib/characterProfile'
import { paginate } from '../lib/glossaryList'
import { navigate, readPath } from '../lib/router'
import { inputClass } from '../lib/styles'
import { checkImageFile, loadImage } from '../lib/cover'
import { saveImage } from '../lib/characterImage'
import { useTermDrafts } from '../lib/useTermDrafts'
import { ruleIsBlank, ruleLabel, ruleWords } from '../lib/pronounRule'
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

function Characters({ seriesId, route }) {
  const initialQuery = route.query.get('q') ?? ''
  const view = route.query.get('view') === 'groups' ? 'groups' : 'people'
  const focusGroup = route.query.get('focus')
  const drafts = useTermDrafts(seriesId) // ฟอร์มที่แก้ค้าง key = profile:<id>
  const [survey, setSurvey] = useState(null) // 'pick' | 'review'
  const [cropping, setCropping] = useState(null) // { entry, image } กำลังจัดรูป
  const [series, setSeries] = useState(null)
  const [characters, setCharacters] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState(null) // การ์ดที่เปิดดู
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
      drafts.set(`profile:${id}`, null)
      setEditingId(null)
    }
  }
  const setAliases = (c, aliases, message) =>
    run(() => apiRequest(`/glossary/${c.id}`, { method: 'PUT', body: { profile: { ...c.profile, aliases }, profileBase: c.profile ?? {} } }), message)

  const merge = (main, other, type) =>
    run(() => apiRequest(`/glossary/${main.id}/merge`, { method: 'POST', body: { otherId: other.id, type } }), `รวม ${other.target} เข้ากับ ${main.target} แล้ว`)
  const refuse = (main, other) => run(() => apiRequest(`/glossary/${main.id}/not-same`, { method: 'POST', body: { otherId: other.id } }), 'ไม่เสนอคู่นี้อีก')

  const waiting = mains.filter((c) => c.profile?.suggested).length
  const opened = mains.find((c) => c.id === openId) ?? null
  const latest = series.latestTranslated
  const openCard = (id) => {
    setError('')
    setOpenId(id)
    setEditingId(drafts.get(`profile:${id}`)?.dirty ? id : null) // แก้ค้างไว้ → กลับเข้าฟอร์มเลย
  }
  const closeSheet = () => {
    setOpenId(null)
    setEditingId(null)
    setError('')
  }
  const cancelForm = async () => {
    const key = `profile:${openId}`
    if (drafts.get(key)?.dirty && !(await confirm({ title: 'ทิ้งที่แก้ไว้?', lines: ['ข้อมูลที่พิมพ์ในฟอร์มนี้ยังไม่ได้บันทึก'], confirmLabel: 'ทิ้งที่แก้', cancelLabel: 'กลับไปแก้ต่อ', tone: 'danger' }))) return
    drafts.set(key, null)
    setEditingId(null)
  }
  const pickImage = async (entry, file) => {
    try {
      checkImageFile(file)
      setCropping({ entry, image: await loadImage(file) })
    } catch (err) {
      setError(err.message)
    }
  }
  const closeCropper = () => {
    URL.revokeObjectURL(cropping.image.src)
    setCropping(null)
  }
  const removeImage = async (entry) => {
    if (!(await confirm({ title: `เอารูปของ ${entry.target} ออก?`, lines: ['รูปนี้หายจากเว็บ ใส่ใหม่ได้ · ข้อมูลอื่นไม่เปลี่ยน'], confirmLabel: 'เอาออก', cancelLabel: 'เก็บไว้', tone: 'danger' }))) return
    run(() => saveImage(entry.id, null), 'เอารูปออกแล้ว')
  }
  const showView = (next, focus) => navigate(`/s/${seriesId}/characters${next === 'groups' ? `?view=groups${focus ? `&focus=${encodeURIComponent(focus)}` : ''}` : ''}`, { replace: !focus })

  const test = FILTERS.find(([key]) => key === filter)[2]
  const q = query.trim().toLowerCase()
  const matches = (c) =>
    !q ||
    [c.source, c.target, c.note, c.profile?.role, ...groupLabels(profileAt(c, latest).profile, entries).map((g) => g.label), ...(profileAt(c, latest).profile?.aliases ?? []).flatMap((a) => [a.name, (a.target || byAlias.get(a.name.toLowerCase())?.target)])].some((t) =>
      t?.toLowerCase().includes(q)
    )
  const inGroup = (c, name) => (profileAt(c, latest).profile?.groups ?? []).some((g) => g.toLowerCase() === name.toLowerCase())
  const groupNames = [...new Map(mains.flatMap((c) => groupLabels(profileAt(c, latest).profile, entries)).map((g) => [g.name.toLowerCase(), g])).values()]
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
        {view === 'people' && mains.length > 0 && (
          <Button icon={Sparkles} onClick={() => setSurvey('pick')}>
            AI สำรวจ
          </Button>
        )}
        {view === 'people' && (
          <Button icon={Plus} onClick={() => setAdding(adding ? null : { source: '', target: '' })} aria-expanded={Boolean(adding)}>
            <span className="max-sm:sr-only">เพิ่มตัวละคร</span>
          </Button>
        )}
      </PageHead>
      <SeriesNav seriesId={seriesId} active="characters" chapterCount={series.chapterCount} trialCount={series.trialCount} />
      {error && !opened && (
        <Notice type="error" onClose={() => setError('')}>
          {error}
        </Notice>
      )}

      <div className="max-w-sm">
        <Segmented
          label="มุมมอง"
          value={view}
          onChange={(v) => showView(v)}
          options={[
            ['people', 'ตัวละคร'],
            ['groups', 'ตระกูล/สังกัด'],
          ]}
        />
      </div>
      {view === 'groups' && <GroupsView seriesId={seriesId} people={mains} entries={entries} latest={latest} focus={focusGroup} onOpen={(c) => openCard(c.id)} run={run} />}

      {view === 'people' && mains.length > 0 && (
        <p className="text-sm text-text-muted">
          คนที่ยังไม่มีสรรพนาม: {ruleIsBlank(series.pronounRule) ? 'AI เลือกเอง' : ruleLabel(series.pronounRule)}{' '}
          <a className="inline-flex min-h-11 items-center text-translator underline sm:min-h-0" href={`#/s/${seriesId}?tab=settings`}>
            เปลี่ยน
          </a>
        </p>
      )}
      {view === 'people' && waiting > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info bg-info-soft py-2 pr-2 pl-4">
          <p className="min-w-0 flex-1">ระบบเสนอข้อมูล {waiting} คน รอคุณตรวจ</p>
          <Button variant="translator" onClick={() => setSurvey('review')}>
            ตรวจ
          </Button>
        </div>
      )}
      {view === 'people' && <MergeSuggestions pairs={pairs} characters={characters} onMerge={merge} onRefuse={refuse} />}

      {view === 'people' && adding && (
        <form
          className="grid gap-2 rounded-lg border border-border bg-surface p-4 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault()
            const body = { source: adding.source.trim(), target: adding.target.trim(), kind: 'character', onlyNew: true }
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

      {view === 'groups' ? null : mains.length === 0 ? (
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
                <PersonTile c={profileAt(c, latest)} byAlias={byAlias} rule={series.pronounRule} groups={groupLabels(profileAt(c, latest).profile, entries)} unsaved={Boolean(drafts.get(`profile:${c.id}`)?.dirty)} onOpen={() => openCard(c.id)} />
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
            <CharacterProfileForm key={opened.id} entry={opened} entries={entries} draft={drafts.get(`profile:${opened.id}`)} onDraft={(value) => drafts.set(`profile:${opened.id}`, value)} onCancel={cancelForm} onSave={saveProfile} />
          ) : (
            <Card
              c={profileAt(opened, latest)}
            rule={series.pronounRule}
            hidden={hiddenAt(opened, latest)}
            onPickImage={(file) => pickImage(opened, file)}
            onRemoveImage={() => removeImage(opened)}
              byAlias={byAlias}
              groups={groupLabels(profileAt(opened, latest).profile, entries)}
              onGroup={(name) => {
                closeSheet()
                showView('groups', name)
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
      {survey && (
        <CharacterSurvey
          key={survey}
          seriesId={seriesId}
          people={mains}
          startReview={survey === 'review'}
          onChanged={load}
          onClose={() => setSurvey(null)}
          showToast={showToast}
          confirm={confirm}
        />
      )}
      {cropping && (
        <ImageCropper
          image={cropping.image}
          name={cropping.entry.target}
          onClose={closeCropper}
          onSave={async (dataUrl) => {
            await saveImage(cropping.entry.id, dataUrl)
            closeCropper()
            showToast('บันทึกรูปแล้ว')
            await load().catch((err) => setError(err.message))
          }}
        />
      )}
      {merging && <MergeDialog entry={merging} mains={mains} onMerge={merge} onClose={() => setMerging(null)} />}
      {toast}
    </div>
  )
}

// การ์ดย่อ: ชื่อ + สิ่งที่ต้องใช้ตอนแปล (สรรพนาม) · กดดูรายละเอียดทั้งหมด
function PersonTile({ c, rule, byAlias, groups, unsaved, onOpen }) {
  const p = c.profile ?? {}
  const words = ruleWords(rule, p.world)
  const aliases = (p.aliases ?? []).map((a) => (a.target || byAlias.get(a.name.toLowerCase())?.target) ?? a.name)
  const tag = unsaved ? 'ยังไม่บันทึก' : p.suggested ? 'ระบบเสนอข้อมูล' : glossaryStatus(c).key === 'trial' ? 'ชื่อรอตรวจ' : c.sameThai.length ? 'ชื่อไทยซ้ำ' : ''
  return (
    <button type="button" onClick={onOpen} className="flex h-full w-full cursor-pointer items-start gap-3 rounded-lg border border-control bg-surface p-4 text-left transition-colors hover:bg-surface-2">
      <Avatar entry={c} />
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
          <span className="mt-2 block text-sm break-words text-text-muted">{words ? `ตามกฎเรื่อง ${[words.self, words.others].filter(Boolean).join(' → ')}` : 'ยังไม่มีสรรพนาม'}</span>
        )}
        {tag && <span className="mt-2 inline-block rounded-md bg-accent-soft px-2 py-0.5 text-xs">{tag}</span>}
      </span>
    </button>
  )
}

function Card({ c, rule, hidden, onPickImage, onRemoveImage, byAlias, groups, onGroup, onEdit, onConfirm, onMerge, onFirst, onUnlink, onMakeMain, onChanged, onError }) {
  const p = c.profile ?? {}
  const words = ruleWords(rule, p.world)
  const status = glossaryStatus(c)
  const facts = [GENDER_LABEL[p.gender], WORLD_LABEL[p.world], p.role].filter(Boolean)
  return (
    <article className="space-y-3">
      <header className="flex flex-wrap items-center gap-4">
        <CardImage c={c} onPick={onPickImage} onRemove={onRemoveImage} />
        <div className="min-w-0 flex-1 basis-40">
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
        <p className="text-sm text-text-muted">{words ? `ใช้กฎของเรื่อง: แทนตัว ${words.self || '—'} เรียกคนอื่น ${words.others || '—'}` : 'ยังไม่มีสรรพนาม AI จะเลือกเอง'}</p>
      )}

      {p.aliases?.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border text-sm" aria-label="ชื่ออื่นของคนนี้">
          {p.aliases.map((a) => (
            <li key={a.name} className="flex items-center gap-1 pl-3">
              <span className="min-w-0 flex-1 py-1 break-words">
                {(a.target || byAlias.get(a.name.toLowerCase())?.target) ?? <em className="text-text-muted">ยังไม่มีคำแปล</em>} <span className="text-text-muted">{a.name}</span>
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
      {hidden && <p className="rounded-md bg-surface-2 p-2 text-sm text-text-muted">ซ่อนกันสปอยล์ {hidden.count} อย่าง จะแสดงเมื่อแปลถึงบทที่ {hidden.next}</p>}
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

// รูปในการ์ด: กดรูปหรือปุ่มเพื่อเลือกไฟล์
function CardImage({ c, onPick, onRemove }) {
  const input = useRef(null)
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button type="button" onClick={() => input.current?.click()} aria-label={c.imageVersion ? `เปลี่ยนรูป ${c.target}` : `ใส่รูป ${c.target}`} className="cursor-pointer rounded-full">
        <Avatar entry={c} size="lg" />
      </button>
      <div className="flex">
        <button type="button" onClick={() => input.current?.click()} className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 text-sm text-translator hover:bg-surface-2">
          <ImagePlus size={15} aria-hidden="true" /> {c.imageVersion ? 'เปลี่ยน' : 'ใส่รูป'}
        </button>
        {c.imageVersion && (
          <button type="button" onClick={onRemove} aria-label={`เอารูป ${c.target} ออก`} title="เอารูปออก" className="inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-2 hover:text-danger">
            <Trash2 size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
      />
    </div>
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
