import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { apiRequest } from '../api'
import SeriesForm from '../components/SeriesForm'
import { Button, Notice } from '../components/ui'
import { inputClass } from '../lib/styles'
import { navigate } from '../lib/router'
import { useTermDrafts } from '../lib/useTermDrafts'
import { saveCoverChange } from '../lib/cover'

// 07 เพิ่มเรื่องใหม่: ชื่อ + แนวเรื่อง + น้ำเสียง + ศัพท์เริ่มต้น (ไม่บังคับ) → ไปหน้าเพิ่มตอนต่อ
function NewSeries() {
  const drafts = useTermDrafts('new-series')
  const kept = drafts.get('form')?.form // พิมพ์ค้างไว้ก่อนไปหน้าอื่น
  const [form, setFormState] = useState(kept?.form ?? { name: '', genres: [], styleNote: '', synopsis: '', modelPref: '', rights: 'private' })
  const [terms, setTermsState] = useState(kept?.terms ?? '')
  const keep = (next) => {
    const value = { form, terms, ...next }
    const f = value.form
    const any = f.name.trim() || f.genres.length || f.styleNote.trim() || f.synopsis.trim() || f.cover || value.terms.trim()
    drafts.set('form', any ? { form: value, dirty: true } : null)
  }
  const setForm = (next) => {
    setFormState(next)
    keep({ form: next })
  }
  const setTerms = (next) => {
    setTermsState(next)
    keep({ terms: next })
  }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    let created = null
    try {
      const { cover, ...fields } = form
      created = await apiRequest('/series', { method: 'POST', body: { ...fields, name: form.name.trim() } })
      await saveCoverChange(created.id, cover)
      if (terms.trim()) await apiRequest(`/series/${created.id}/glossary/import`, { method: 'POST', body: { text: terms } })
      drafts.set('form', null)
      navigate(`/s/${created.id}/add`, { replace: true })
    } catch (err) {
      const lines = err.details?.map((d) => `บรรทัด ${d.line}: ${d.message}`).join(', ')
      if (created) {
        // สร้างเรื่องแล้ว แต่ศัพท์มีบรรทัดผิด → ไปแก้ศัพท์ทีหลังในหน้า Glossary ได้
        setError(`สร้างเรื่องแล้ว แต่ยังบันทึกไม่ครบ — ${lines || err.message}`)
        drafts.set('form', null) // สร้างแล้ว กลับมาหน้านี้ต้องไม่เผลอสร้างซ้ำ
        setFormState((f) => ({ ...f, createdId: created.id }))
      } else setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-2xl space-y-5">
      <a href="#/" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> ห้องสมุด
      </a>
      <title>เพิ่มเรื่อง · NMT</title>
      <h1 className="font-reading text-2xl font-semibold">เพิ่มเรื่องใหม่</h1>

      <SeriesForm value={form} onChange={setForm} />

      <label className="block">
        <span className="mb-1 block font-medium">
          ศัพท์เริ่มต้น <span className="text-sm font-normal text-text-muted">(ไม่บังคับ · บรรทัดละคำ)</span>
        </span>
        <textarea
          className={`${inputClass} h-28 font-mono text-sm`}
          value={terms}
          onChange={(e) => setTerms(e.target.value)}
          placeholder={'Sunny = ซันนี่ | ตัวละคร\nNightmare Spell = มนต์ฝันร้าย'}
        />
        <span className="mt-1 block text-sm text-text-muted">
          ไม่ใส่ก็ได้ ระบบจะจดชื่อตัวละครและศัพท์ให้เองระหว่างแปล
        </span>
      </label>

      {error && <Notice type="error">{error}</Notice>}

      <div className="flex flex-wrap gap-2">
        {form.createdId ? (
          <Button variant="translator" size="lg" onClick={() => navigate(`/s/${form.createdId}/add`, { replace: true })}>
            ข้ามไปเพิ่มตอน
          </Button>
        ) : (
          <Button type="submit" variant="translator" size="lg" disabled={saving || !form.name.trim()}>
            {saving ? 'กำลังบันทึก...' : 'สร้างเรื่อง แล้วเพิ่มตอน'}
          </Button>
        )}
      </div>
    </form>
  )
}

export default NewSeries
