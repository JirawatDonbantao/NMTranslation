// กฎสรรพนามของเรื่อง: เลือก 1 ใน 3 แบบ (ให้ AI เลือกเอง / สำเร็จรูปตามโลก / กำหนดเอง)
import { useId } from 'react'
import { EMPTY_RULE, PRONOUN_PRESET, RULE_MODES, WORLDS, ruleIsBlank } from '../lib/pronounRule'
import { inputClass } from '../lib/styles'
import { Button } from './ui'

function PronounRule({ value, onChange }) {
  const name = useId()
  const rule = { ...EMPTY_RULE, ...value }
  const set = (patch) => onChange({ ...rule, ...patch })
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 font-medium">สรรพนามของเรื่อง</legend>
      <p className="text-sm text-text-muted">ใช้กับตัวละครที่ยังไม่ได้กรอกสรรพนามเอง คนที่กรอกแล้วใช้ของตัวเองเสมอ</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {RULE_MODES.map(([mode, label, hint]) => (
          <label
            key={mode}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:focus-visible]:outline-2 ${rule.mode === mode ? 'border-translator bg-translator-soft' : 'border-control hover:bg-surface-2'}`}
          >
            <input type="radio" name={name} className="mt-1 size-5 shrink-0 accent-[var(--color-translator)]" checked={rule.mode === mode} onChange={() => set({ mode })} />
            <span className="min-w-0">
              <span className="block font-medium">{label}</span>
              <span className="block text-sm text-text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      {rule.mode === 'world' && (
        <div className="space-y-2 rounded-lg bg-surface-2 p-4">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            {WORLDS.map(([world, label]) => (
              <div key={world}>
                <dt className="text-text-muted">คนจาก{label}</dt>
                <dd>
                  แทนตัว {PRONOUN_PRESET[world].self} เรียกคนอื่น {PRONOUN_PRESET[world].others}
                </dd>
              </div>
            ))}
          </dl>
          <Button size="sm" onClick={() => set({ mode: 'custom', modern: PRONOUN_PRESET.modern, ancient: PRONOUN_PRESET.ancient })}>
            เอาชุดนี้ไปแก้เอง
          </Button>
        </div>
      )}

      {rule.mode === 'custom' && (
        <div className="space-y-4 rounded-lg bg-surface-2 p-4">
          <p className="text-sm text-text-muted">เรื่องที่มีโลกเดียว ใส่แค่ชุดเดียว อีกชุดเว้นว่างไว้ได้ เช่น นิยายบ่มเพาะใส่ชุดโบราณ/แฟนตาซี</p>
          {WORLDS.map(([world, label]) => (
            <div key={world} role="group" aria-label={`คนจาก${label}`}>
              <p className="mb-1 text-sm font-medium">คนจาก{label}</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-sm">
                  <span className="mb-1 block text-text-muted">แทนตัวเอง</span>
                  <input className={`${inputClass} text-base`} maxLength={40} value={rule[world].self} placeholder={`เช่น ${PRONOUN_PRESET[world].self}`} onChange={(e) => set({ [world]: { ...rule[world], self: e.target.value } })} />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-text-muted">เรียกคนอื่น</span>
                  <input className={`${inputClass} text-base`} maxLength={60} value={rule[world].others} placeholder={`เช่น ${PRONOUN_PRESET[world].others}`} onChange={(e) => set({ [world]: { ...rule[world], others: e.target.value } })} />
                </label>
              </div>
            </div>
          ))}
          <label className="block text-sm">
            <span className="mb-1 block text-text-muted">คำสั่งเพิ่ม (ไม่บังคับ)</span>
            <textarea className={`${inputClass} min-h-20 text-base`} maxLength={300} value={rule.note} placeholder="เช่น ตอนโกรธใช้ แก ได้ · พูดกับผู้อาวุโสใช้ ท่าน" onChange={(e) => set({ note: e.target.value })} />
          </label>
          {ruleIsBlank(rule) && <p className="text-sm text-text-muted">ยังไม่ได้ใส่คำ ตอนนี้ AI ยังเลือกเอง</p>}
        </div>
      )}
      <p className="text-sm text-text-muted">มีผลกับบทที่แปลหรือเกลาหลังจากนี้ บทที่แปลไปแล้วไม่เปลี่ยน</p>
    </fieldset>
  )
}

export default PronounRule
