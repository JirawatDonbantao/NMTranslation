// แผ่นเพิ่ม/แก้ศัพท์จากคำที่เลือกในบท · มีคำนี้อยู่แล้ว = เปิดแก้คำเดิม ไม่สร้างซ้ำ
import { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { termBody, termFormOf } from '../lib/glossaryList'
import { findTerm, sentenceWords } from '../lib/pickText'
import { useConfirm } from '../lib/useConfirm'
import { useReplaceAll } from '../lib/useReplaceAll'
import Sheet from './Sheet'
import TermFields from './TermFields'
import { Button, Notice, Spinner } from './ui'

const blank = (pick) => ({ source: pick.side === 'source' ? pick.text : '', target: pick.side === 'target' ? pick.text : '', kind: 'term', note: '', avoid: '' })

function QuickTerm({ seriesId, pick, sentence, showToast, onClose, onSaved, onReplaced }) {
  const [entries, setEntries] = useState(null)
  const [form, setForm] = useState(() => blank(pick))
  const [editing, setEditing] = useState(null) // ศัพท์เดิมที่กำลังแก้
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false) // บันทึกแล้ว รอตอบกล่องแทนที่
  const [dialog, confirm] = useConfirm()
  const [replaceDialog, previewReplace] = useReplaceAll(seriesId, { showToast, onApplied: async () => onReplaced?.() })

  const startEdit = (entry) => {
    setEditing(entry)
    setForm(termFormOf(entry))
    setDirty(false)
    setError('')
  }

  useEffect(() => {
    let cancelled = false
    apiRequest(`/series/${seriesId}/glossary`).then(
      (list) => {
        if (cancelled) return
        setEntries(list)
        const found = pick.side === 'source' && findTerm(list, pick.text)
        if (found) {
          setEditing(found)
          setForm(termFormOf(found))
        }
      },
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId, pick])

  // ปิดกล่องแทนที่แล้ว (ตอบหรือยกเลิก) → ปิดแผ่น
  const waiting = closing && !replaceDialog
  useEffect(() => {
    if (waiting) onClose()
  }, [waiting, onClose])

  const close = async () => {
    if (busy) return
    if (dirty && !(await confirm({ title: 'ทิ้งศัพท์ที่พิมพ์ไว้?', lines: ['ยังไม่ได้บันทึกคำนี้'], confirmLabel: 'ทิ้ง', cancelLabel: 'กลับไปพิมพ์ต่อ', tone: 'danger' }))) return
    onClose()
  }

  const existing = !editing && entries ? findTerm(entries, form.source) : null
  const exact = Boolean(existing) && existing.source === form.source.trim()
  const sameTarget = !editing && pick.side === 'target' && entries ? entries.filter((e) => e.target.trim() === pick.text) : []

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const target = form.target.trim()
      if (editing) await apiRequest(`/glossary/${editing.id}`, { method: 'PUT', body: termBody(form, editing) })
      else await apiRequest(`/series/${seriesId}/glossary`, { method: 'POST', body: { ...termBody(form), source: form.source.trim(), target, onlyNew: true } })
      setDirty(false)
      showToast(editing ? 'บันทึกแล้ว' : `เพิ่ม “${target}” แล้ว บทที่แปลหลังจากนี้จะใช้คำนี้`)
      // บันทึกสำเร็จแล้ว งานต่อจากนี้ล้มก็ไม่ถือว่าบันทึกไม่ได้
      try {
        await onSaved?.()
        if (editing && editing.target !== target) await previewReplace(editing.target, target)
      } catch (err) {
        showToast(err.message)
      }
      setClosing(true)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet title={editing ? 'ศัพท์นี้มีแล้ว' : 'เพิ่มเป็นศัพท์'} onClose={close}>
        {!entries ? (
          error ? (
            <Notice type="error">{error}</Notice>
          ) : (
            <Spinner text="กำลังเปิดคลังศัพท์..." />
          )
        ) : (
          <form className="space-y-4" onSubmit={save}>
            {editing && (
              <p lang="en" className="text-lg font-medium break-words">
                {editing.source}
              </p>
            )}
            {sameTarget.length > 0 && (
              <Notice type="info">
                คำแปลนี้มีในคลังศัพท์แล้ว:{' '}
                {sameTarget.map((t) => (
                  <button key={t.id} type="button" lang="en" className="mr-3 min-h-11 cursor-pointer underline" onClick={() => startEdit(t)}>
                    {t.source}
                  </button>
                ))}
              </Notice>
            )}
            {!editing && pick.side === 'target' && sentence && (
              <WordChooser
                sentence={sentence}
                onChoose={(source) => {
                  setForm((f) => ({ ...f, source }))
                  setDirty(true)
                }}
              />
            )}
            <TermFields
              form={form}
              withSource={!editing}
              focus={editing || pick.side === 'source' ? 'target' : 'source'}
              onChange={(next) => {
                setForm(next)
                setDirty(true)
              }}
            />
            {existing && (
              <Notice type="warn">
                มี “{existing.source}” อยู่แล้ว แปลว่า “{existing.target}”{' '}
                <button type="button" className="min-h-11 cursor-pointer underline" onClick={() => startEdit(existing)}>
                  แก้คำนี้แทน
                </button>
              </Notice>
            )}
            {error && <Notice type="error">{error}</Notice>}
            <Button type="submit" variant="translator" className="w-full" disabled={busy || exact || !form.target.trim() || (!editing && !form.source.trim()) || (editing && !dirty)}>
              {busy ? 'กำลังบันทึก…' : editing ? 'บันทึก' : 'เพิ่มคำนี้'}
            </Button>
            <p className="text-sm text-text-muted">ไม่ใช้คำขอ · บทที่แปลไปแล้วไม่เปลี่ยนเอง</p>
          </form>
        )}
      </Sheet>
      {dialog}
      {replaceDialog}
    </>
  )
}

// เลือกคำต้นฉบับจากประโยคอังกฤษ: แตะคำแรก แล้วแตะคำสุดท้าย (คำเดียวแตะครั้งเดียว)
function WordChooser({ sentence, onChoose }) {
  const words = sentenceWords(sentence)
  const [range, setRange] = useState(null) // [แรก, สุดท้าย]
  const tap = (i) => {
    const next = range && range[0] === range[1] && i > range[0] ? [range[0], i] : [i, i]
    setRange(next)
    onChoose(sentence.slice(words[next[0]].start, words[next[1]].end))
  }
  return (
    <div>
      <p className="mb-1 text-sm text-text-muted">แตะคำต้นฉบับ ถ้ามีหลายคำให้แตะคำแรกแล้วแตะคำสุดท้าย</p>
      <div lang="en" className="flex max-h-52 flex-wrap overflow-y-auto rounded-md border border-border p-1">
        {words.map((w, i) => {
          const on = range && i >= range[0] && i <= range[1]
          return (
            <button key={w.start} type="button" aria-pressed={Boolean(on)} onClick={() => tap(i)} className={`min-h-11 min-w-8 cursor-pointer rounded px-1.5 ${on ? 'bg-translator-soft font-medium text-translator' : 'hover:bg-surface-2'}`}>
              {w.text}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default QuickTerm
