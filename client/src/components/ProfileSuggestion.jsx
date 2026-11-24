// เฟส 3.10 E: ข้อมูลตัวละครที่ AI เสนอ (ยังไม่ส่งให้ AI ตอนแปล จนกว่าจะกดใช้)
import { useState } from 'react'
import { Check, Sparkles, X } from 'lucide-react'
import { apiRequest } from '../api'
import { suggestionText } from '../lib/characterProfile'
import { Button } from './ui'

function ProfileSuggestion({ entry, onChanged, onError }) {
  const [busy, setBusy] = useState(false)
  const suggested = entry.profile?.suggested
  if (!suggested) return null
  const answer = async (accept) => {
    setBusy(true)
    try {
      await apiRequest(`/glossary/${entry.id}/profile-suggestion${accept ? '/accept' : ''}`, { method: accept ? 'POST' : 'DELETE' })
      await onChanged()
    } catch (err) {
      onError?.(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rounded-md border border-info bg-info-soft p-2 text-sm">
      <p className="flex items-start gap-1">
        <Sparkles size={15} className="mt-0.5 shrink-0 text-info" aria-hidden="true" />
        <span>
          <span className="font-medium">ระบบเสนอ:</span> {suggestionText(suggested)}
          {suggested.why && <span className="mt-1 block text-text-muted">{suggested.why}</span>}
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="translator" icon={Check} disabled={busy} onClick={() => answer(true)}>
          {suggested.sameAs ? 'ใช่ ผูกเป็นคนเดียวกัน' : 'ใช้ (เติมช่องว่าง)'}
        </Button>
        <Button size="sm" icon={X} disabled={busy} onClick={() => answer(false)}>
          ทิ้ง ไม่เสนอตัวนี้อีก
        </Button>
      </div>
    </div>
  )
}

export default ProfileSuggestion
