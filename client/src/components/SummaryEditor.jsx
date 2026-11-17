import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { apiRequest } from '../api'
import { Button } from './ui'

const MAX_SUMMARY = 1000

// สรุปตอน (เฟส 3): AI เขียนให้ตอนแปล แล้วส่งเป็นบริบทให้ตอนถัดไป · แก้เองได้ถ้าสรุปผิด (ชื่อ/สรรพนามผิดจะลามไปตอนถัดไป)
function SummaryEditor({ chapter, onSaved, onError }) {
  const [draft, setDraft] = useState(null) // null = ไม่ได้แก้อยู่
  const [busy, setBusy] = useState(false)
  const summary = chapter.summary ?? ''

  const save = async () => {
    setBusy(true)
    try {
      const updated = await apiRequest(`/chapters/${chapter.id}`, { method: 'PUT', body: { summary: draft.trim() } })
      onSaved(updated.summary ?? '')
      setDraft(null)
    } catch (err) {
      onError?.(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex-1 font-semibold">สรุปตอนนี้</h2>
        {draft === null && (
          <button
            type="button"
            onClick={() => setDraft(summary)}
            aria-label="แก้สรุปตอน"
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded px-2 text-xs text-translator hover:bg-surface-2"
          >
            <Pencil size={14} aria-hidden="true" /> แก้
          </button>
        )}
      </div>
      <p className="mb-2 text-xs text-text-muted">AI ใช้สรุปนี้เป็นบริบทตอนแปลตอนถัดไป (ชื่อ สรรพนาม เหตุการณ์)</p>
      {draft !== null ? (
        <div className="space-y-2">
          <textarea
            autoFocus
            value={draft}
            maxLength={MAX_SUMMARY}
            onChange={(e) => setDraft(e.target.value)}
            className="h-40 w-full rounded-md border border-border bg-bg p-2 text-sm text-text focus:border-translator focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" variant="translator" disabled={busy} onClick={save}>
              บันทึก
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setDraft(null)}>
              ยกเลิก
            </Button>
            <span className="ml-auto text-xs text-text-muted">
              {draft.length}/{MAX_SUMMARY}
            </span>
          </div>
        </div>
      ) : summary ? (
        <p className="whitespace-pre-line">{summary}</p>
      ) : (
        <p className="text-text-muted">ยังไม่มีสรุป (ระบบจะเขียนให้ตอนแปลตอนนี้ หรือกด “แก้” เพื่อเขียนเอง)</p>
      )}
    </section>
  )
}

export default SummaryEditor
