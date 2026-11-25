// แท็บ "สำนวน" ในคลังศัพท์: สำนวนแปลที่ให้ระบบเตือน ของเรื่องนี้
import { useEffect, useState } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { apiRequest } from '../api'
import GlossaryTabs from '../components/GlossaryTabs'
import PageHead from '../components/PageHead'
import SeriesNav from '../components/SeriesNav'
import Sheet from '../components/Sheet'
import StyleRuleForm from '../components/StyleRuleForm'
import { Button, LoadError, Spinner } from '../components/ui'
import { useConfirm } from '../lib/useConfirm'
import { useToast } from '../lib/useToast'

function StylePage({ seriesId }) {
  const [series, setSeries] = useState(null)
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [panel, setPanel] = useState(null) // { word } แก้ | { add: true }
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, showToast] = useToast()
  const [dialog, confirm] = useConfirm()

  useEffect(() => {
    let cancelled = false
    Promise.all([apiRequest(`/series/${seriesId}`), apiRequest(`/series/${seriesId}/style-rules`)]).then(
      ([s, list]) => {
        if (cancelled) return
        setSeries(s)
        setData(list)
      },
      (err) => !cancelled && setLoadError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId])

  if (loadError) return <LoadError message={loadError} />
  if (!series || !data) return <Spinner text="กำลังโหลดสำนวน..." />

  const open = (next) => {
    setDirty(false)
    setPanel(next)
  }
  const close = async () => {
    if (busy) return
    if (dirty && !(await confirm({ title: 'ทิ้งที่พิมพ์ไว้?', lines: ['ยังไม่ได้บันทึกสำนวนนี้'], confirmLabel: 'ทิ้ง', cancelLabel: 'กลับไปพิมพ์ต่อ', tone: 'danger' }))) return
    open(null)
  }
  const run = async (task, message) => {
    setBusy(true)
    try {
      setData(await task())
      open(null)
      showToast(message)
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }
  const toggle = (rule) =>
    run(
      () => apiRequest(`/series/${seriesId}/style-rules`, { method: 'PUT', body: { word: rule.word, max: rule.max, hint: rule.hint, except: rule.except, off: !rule.off, previous: rule.word } }),
      rule.off ? `เตือน “${rule.word}” แล้ว` : `ไม่เตือน “${rule.word}” แล้ว`
    )
  const remove = async (rule) => {
    const ok = await confirm(
      rule.builtin
        ? { title: `คืนค่าเดิมของ “${rule.word}”?`, lines: ['จำนวน คำแนะนำ คำยกเว้นที่แก้ไว้จะหาย'], confirmLabel: 'คืนค่าเดิม' }
        : { title: `ลบสำนวน “${rule.word}”?`, lines: ['คำแนะนำและคำยกเว้นของคำนี้จะหาย คำแปลไม่เปลี่ยน', 'ถ้าแค่ไม่อยากให้เตือน ปิดไว้แทนได้'], confirmLabel: 'ลบสำนวนนี้', cancelLabel: 'เก็บไว้', tone: 'danger' }
    )
    if (ok) await run(() => apiRequest(`/series/${seriesId}/style-rules?word=${encodeURIComponent(rule.word)}`, { method: 'DELETE' }), rule.builtin ? 'คืนค่าเดิมแล้ว' : `ลบ “${rule.word}” แล้ว`)
  }

  const editing = panel?.word ? data.rules.find((r) => r.word === panel.word) : null
  const custom = data.rules.filter((r) => !r.builtin)
  const row = (rule) => (
    <li key={rule.word} className="flex items-stretch gap-1 border-b border-border last:border-b-0">
      <button type="button" onClick={() => open({ word: rule.word })} className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-surface-2">
        <span className="min-w-0 flex-1 break-words">
          <span className={rule.off ? 'text-text-muted line-through' : 'font-medium'}>{rule.word}</span>
          {rule.changed && !rule.off && <span className="ml-2 rounded-full bg-translator-soft px-2 py-0.5 text-xs text-translator">แก้แล้ว</span>}
          <span className="block text-sm text-text-muted">
            {rule.off ? 'ปิดอยู่' : rule.max ? `เตือนเมื่อเกิน ${rule.max} ครั้ง/บท` : 'เตือนทุกครั้ง'} · เจอ {rule.usage.count} จุดใน {rule.usage.chapters} บท
            {!rule.off && ` · เตือน ${rule.usage.warned} บท`}
          </span>
          {rule.hint && <span className="block text-sm text-text-muted">{rule.hint}</span>}
          {rule.except.length > 0 && <span className="block text-sm text-text-muted">ยกเว้น: {rule.except.join(', ')}</span>}
          {rule.conflict && <span className="block text-sm text-danger">{rule.conflict}</span>}
        </span>
        <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <label className="flex min-w-14 cursor-pointer items-center justify-center">
        <input type="checkbox" className="size-5" aria-label={`เตือน ${rule.word}`} checked={!rule.off} disabled={busy} onChange={() => toggle(rule)} />
      </label>
    </li>
  )
  const list = 'rounded-lg border border-border bg-surface'

  return (
    <div className="space-y-4">
      <PageHead series={series} title="คลังศัพท์">
        <Button variant="translator" icon={Plus} onClick={() => open({ add: true })} disabled={custom.length >= data.limits.custom}>
          เพิ่มสำนวน
        </Button>
      </PageHead>
      <SeriesNav seriesId={seriesId} active="glossary" chapterCount={series.chapterCount} trialCount={series.trialCount} />
      <GlossaryTabs seriesId={seriesId} view="style" />
      <p className="text-sm text-text-muted">สำนวนที่ระบบเตือนใน “จุดที่ต้องตรวจ” ของเรื่องนี้ แค่เตือน ไม่แก้คำแปลเอง · คำที่คลังศัพท์สั่งให้ใช้จะไม่ถูกเตือน</p>
      <section className="space-y-2">
        <h2 className="font-semibold">
          ที่เพิ่มเอง ({custom.length}/{data.limits.custom})
        </h2>
        {custom.length ? <ul className={list}>{custom.map(row)}</ul> : <p className="text-sm text-text-muted">ยังไม่มี กด “เพิ่มสำนวน” หรือลากเลือกคำไทยในบทแล้วกด “สำนวน”</p>}
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">ของระบบ</h2>
        <ul className={list}>{data.rules.filter((r) => r.builtin).map(row)}</ul>
      </section>

      {panel && (panel.add || editing) && (
        <Sheet title={editing ? 'แก้สำนวน' : 'เพิ่มสำนวน'} onClose={close}>
          <StyleRuleForm
            key={editing?.word ?? 'new'}
            seriesId={seriesId}
            rule={editing}
            busy={busy}
            onDirty={setDirty}
            onSaved={(next, word) => {
              setData(next)
              open(null)
              showToast(editing ? 'บันทึกแล้ว' : `เพิ่มสำนวน “${word}” แล้ว`)
            }}
            onOpen={(r) => open({ word: r.word })}
            onRemove={remove}
          />
        </Sheet>
      )}
      {dialog}
      {toast}
    </div>
  )
}

export default StylePage
