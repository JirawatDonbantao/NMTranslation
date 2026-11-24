// เพิ่มศัพท์: ทีละคำ / วางหลายคำ · มีคำนี้อยู่แล้วจะบอกก่อน ไม่ทับเงียบๆ
import { useState } from 'react'
import { pastedExisting } from '../lib/glossaryList'
import { inputClass } from '../lib/styles'
import TermFields from './TermFields'
import { Button, Notice, Segmented } from './ui'

const EMPTY = { source: '', target: '', kind: 'term', note: '', avoid: '' }
const EXAMPLE = ['Nightmare Spell = มนต์ฝันร้าย', 'Sunny = ซันนี่ | ตัวละคร | ผู้ชาย', 'caravan = ขบวนสินค้า | ศัพท์ | ห้ามใช้: คาราวาน'].join('\n')

function AddTerms({ entries, drafts, initialSource = '', busy, error, onCloseError, onAdd, onImport, onOpen }) {
  const [tab, setTab] = useState(!initialSource && drafts.get('paste') && !drafts.get('new') ? 'paste' : 'one')
  const form = drafts.get('new')?.form ?? { ...EMPTY, source: initialSource }
  const text = drafts.get('paste')?.form ?? ''
  const existing = entries.find((e) => e.source === form.source.trim())
  const replaced = tab === 'paste' ? pastedExisting(text, entries) : []
  const errorBox = error && (
    <Notice type="error" onClose={onCloseError}>
      {error}
    </Notice>
  )

  return (
    <div className="space-y-4">
      <Segmented
        label="วิธีเพิ่มศัพท์"
        value={tab}
        onChange={setTab}
        options={[
          ['one', 'ทีละคำ'],
          ['paste', 'วางหลายคำ'],
        ]}
      />
      {tab === 'one' ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!existing) onAdd(form)
          }}
        >
          <TermFields
            withSource
            focus={form.source ? 'target' : 'source'}
            form={form}
            onChange={(next) => drafts.set('new', { form: next, dirty: Boolean(next.source.trim() || next.target.trim() || next.note.trim()) })}
          />
          {existing && (
            <Notice type="warn">
              มีคำนี้แล้ว แปลว่า “{existing.target}”{' '}
              <button type="button" className="min-h-11 cursor-pointer underline" onClick={() => onOpen(existing.id)}>
                เปิดคำนี้
              </button>
            </Notice>
          )}
          {errorBox}
          <Button type="submit" variant="translator" className="w-full" disabled={busy || Boolean(existing) || !form.source.trim() || !form.target.trim()}>
            {busy ? 'กำลังบันทึก…' : 'เพิ่มคำนี้'}
          </Button>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            onImport(text)
          }}
        >
          <label className="block">
            <span className="mb-1 block text-sm text-text-muted">บรรทัดละคำ: คำต้นฉบับ = คำแปล | ประเภท | โน้ต</span>
            <textarea
              className={`${inputClass} h-52 text-sm`}
              value={text}
              placeholder={EXAMPLE}
              onChange={(e) => drafts.set('paste', e.target.value ? { form: e.target.value, dirty: Boolean(e.target.value.trim()) } : null)}
            />
          </label>
          {replaced.length > 0 && (
            <Notice type="warn">
              มีอยู่แล้ว {replaced.length} คำ จะถูกแทนด้วยที่วางใหม่: {replaced.slice(0, 5).map((e) => e.source).join(', ')}
              {replaced.length > 5 && ` และอีก ${replaced.length - 5} คำ`}
            </Notice>
          )}
          {errorBox}
          <Button type="submit" variant="translator" className="w-full" disabled={busy || !text.trim()}>
            {busy ? 'กำลังบันทึก…' : 'บันทึกทั้งหมด'}
          </Button>
        </form>
      )}
    </div>
  )
}

export default AddTerms
