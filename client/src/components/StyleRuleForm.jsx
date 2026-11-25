// ฟอร์มสำนวนหนึ่งคำ (แท็บสำนวน + แผ่นที่เปิดจากในบท) · ขณะพิมพ์บอกว่าเจอกี่จุดกี่บท ก่อนบันทึก
import { useEffect, useState } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { apiRequest } from '../api'
import { inputClass } from '../lib/styles'
import { Button, Notice } from './ui'

const formOf = (rule, word = '') => ({ word: rule?.word ?? word, max: String(rule?.max ?? 2), hint: rule?.hint ?? '', except: (rule?.except ?? []).join('\n'), off: rule?.off ?? false })
// ช่องว่างเปล่าไม่ใช่ 0 (ส่ง null ให้ server บอกว่าต้องใส่เลข)
const bodyOf = (form) => ({
  word: form.word,
  max: form.max.trim() === '' ? null : Number(form.max),
  hint: form.hint,
  except: form.except.split(/[\n,]/).map((w) => w.trim()).filter(Boolean),
  off: form.off,
})

// rule = สำนวนเดิมที่แก้ (null = เพิ่มใหม่) · onSaved(list) · onOpen(rule) = ไปแก้สำนวนที่มีอยู่แล้ว · onRemove(rule) = ลบ/คืนค่าเดิม
function StyleRuleForm({ seriesId, rule = null, initialWord = '', busy: outerBusy = false, onDirty, onSaved, onOpen, onRemove }) {
  const [form, setForm] = useState(() => formOf(rule, initialWord))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null) // { key, data | error }
  const change = (part) => {
    setForm((f) => ({ ...f, ...part }))
    setDirty(true)
    setError('')
    onDirty?.(true)
  }

  const key = JSON.stringify(bodyOf(form))
  const typed = Boolean(form.word.trim())
  useEffect(() => {
    if (!typed) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      apiRequest(`/series/${seriesId}/style-rules/preview`, { method: 'POST', body: JSON.parse(key) }).then(
        (data) => !cancelled && setPreview({ key, data }),
        (err) => !cancelled && setPreview({ key, data: { error: err.message } })
      )
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [seriesId, key, typed])

  const found = typed && preview?.key === key ? preview.data : null
  const renamed = !rule || form.word.trim() !== rule.word
  const taken = found?.taken && (!rule || found.taken.word !== rule.word) ? found.taken : null
  const blocked = Boolean(taken || (renamed && found?.conflict) || found?.error)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const list = await apiRequest(`/series/${seriesId}/style-rules`, { method: 'PUT', body: { ...bodyOf(form), ...(rule ? { previous: rule.word } : { isNew: true }) } })
      setDirty(false)
      onDirty?.(false)
      setBusy(false)
      onSaved(list, form.word.trim())
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  const locked = busy || outerBusy

  return (
    <form className="space-y-4" onSubmit={save}>
      {rule?.builtin ? (
        <p className="text-lg font-medium break-words">{rule.word}</p>
      ) : (
        <label className="block">
          <span className="mb-1 block text-sm text-text-muted">สำนวนที่ไม่อยากเห็น</span>
          <input autoFocus={!rule && !initialWord} className={inputClass} value={form.word} maxLength={80} onChange={(e) => change({ word: e.target.value })} />
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-sm text-text-muted">เตือนเมื่อเกินกี่ครั้งต่อบท (0 = เตือนทุกครั้ง)</span>
        <input type="number" inputMode="numeric" min="0" max="50" className={inputClass} value={form.max} onChange={(e) => change({ max: e.target.value })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm text-text-muted">คำแนะนำ (ไม่ใส่ก็ได้)</span>
        <input className={inputClass} value={form.hint} maxLength={100} placeholder="เช่น ใช้ “เหมือน” แทน" onChange={(e) => change({ hint: e.target.value })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm text-text-muted">คำยกเว้น บรรทัดละคำ (คำยาวกว่าที่มีสำนวนนี้อยู่ข้างใน)</span>
        <textarea className={inputClass} rows={3} value={form.except} placeholder="เช่น ความสามารถ" onChange={(e) => change({ except: e.target.value })} />
      </label>

      <div className="space-y-2" aria-live="polite">
        {typed && !found && <p className="text-sm text-text-muted">กำลังนับในบทที่แปลแล้ว…</p>}
        {found?.error && <Notice type="warn">{found.error}</Notice>}
        {taken && (
          <Notice type="warn">
            มีสำนวน “{taken.word}” อยู่แล้ว{taken.off ? ' (ปิดอยู่)' : ''}{' '}
            <button type="button" className="min-h-11 cursor-pointer underline" onClick={() => onOpen(taken)}>
              แก้สำนวนนี้แทน
            </button>
          </Notice>
        )}
        {found?.conflict && <Notice type="warn">{found.conflict}</Notice>}
        {found?.short && !found.conflict && !taken && <Notice type="warn">คำสั้นมาก อาจไปติดอยู่ในคำอื่น ดูตัวอย่างก่อนบันทึก</Notice>}
        {found && !found.error && !found.conflict && !taken && (
          <div className="rounded-md bg-surface-2 p-3 text-sm">
            <p className="font-medium">
              {found.count ? `เจอ ${found.count} จุดใน ${found.chapters} บท · จะเตือน ${form.off ? 0 : found.warned} บท` : 'ไม่เจอในบทที่แปลแล้ว'}
            </p>
            {found.examples.length > 0 && (
              <ul className="mt-2 space-y-1">
                {found.examples.map((x, i) => (
                  <li key={i} className="break-words">
                    <span className="text-text-muted">{x.number != null ? `บท ${x.number}: ` : ''}</span>…{x.before}
                    <mark className="rounded-sm bg-accent-soft text-inherit underline">{x.word}</mark>
                    {x.after}…
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {rule && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input type="checkbox" className="size-5" checked={!form.off} onChange={(e) => change({ off: !e.target.checked })} /> เตือนสำนวนนี้
        </label>
      )}
      {error && <Notice type="error">{error}</Notice>}
      <Button type="submit" variant="translator" className="w-full" disabled={locked || !typed || blocked || (rule && !dirty)}>
        {busy ? 'กำลังบันทึก…' : rule ? 'บันทึก' : 'เพิ่มสำนวนนี้'}
      </Button>
      {onRemove && rule?.builtin && rule.changed && (
        <Button className="w-full" icon={RotateCcw} disabled={locked} onClick={() => onRemove(rule)}>
          คืนค่าเดิม
        </Button>
      )}
      {onRemove && rule && !rule.builtin && (
        <Button variant="ghostDanger" className="w-full" icon={Trash2} disabled={locked} onClick={() => onRemove(rule)}>
          ลบสำนวนนี้
        </Button>
      )}
      <p className="text-sm text-text-muted">ไม่ใช้คำขอ · แค่เตือน ไม่แก้คำแปลเอง · มีผลทั้งเรื่องนี้</p>
    </form>
  )
}

export default StyleRuleForm
