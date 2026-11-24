import { useState } from 'react'
import { apiRequest } from '../api'
import ReplaceDialog from '../components/ReplaceDialog'

// เปลี่ยนคำแปลแล้ว → นับว่าคำเดิมอยู่ในตอนที่แปลแล้วกี่จุด แล้วถามก่อนแทนที่ · const [dialog, previewReplace] = useReplaceAll(...)
// onApplied = แทนที่เสร็จแล้ว (โหลดข้อมูลใหม่)
export function useReplaceAll(seriesId, { showToast, onApplied }) {
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)

  // คืน true = เปิดกล่องถามแล้ว
  const previewReplace = async (from, to, tellIfNone) => {
    const result = await apiRequest(`/series/${seriesId}/replace`, { method: 'POST', body: { from, to, dryRun: true } })
    const any = result.total > 0 || Object.values(result.extras ?? {}).some(Boolean)
    if (any) setPreview(result)
    else if (tellIfNone) showToast(`ไม่พบ “${from}” ในตอนที่แปลแล้ว`)
    return any
  }
  const apply = async () => {
    setBusy(true)
    try {
      const { from, to } = preview
      const result = await apiRequest(`/series/${seriesId}/replace`, { method: 'POST', body: { from, to } })
      const others = Object.values(result.extras ?? {}).reduce((n, c) => n + c, 0)
      showToast(`แทนที่แล้ว ${result.total} จุดใน ${result.chapters.length} ตอน${others ? ` และที่อื่นอีก ${others} จุด` : ''}`)
      await onApplied()
      setPreview(null)
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }
  return [preview ? <ReplaceDialog preview={preview} busy={busy} onApply={apply} onClose={() => setPreview(null)} /> : null, previewReplace]
}
