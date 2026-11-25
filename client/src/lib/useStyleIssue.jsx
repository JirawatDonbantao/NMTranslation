// ปุ่มในรายการจุดที่ต้องตรวจ: "ไม่ต้องเตือนคำนี้" กับ "แก้เงื่อนไข" · const [node, actions] = useStyleIssue(...) · วาง {node} ในหน้า
import { useState } from 'react'
import { apiRequest } from '../api'
import QuickStyle from '../components/QuickStyle'
import { useConfirm } from './useConfirm'

export function useStyleIssue(seriesId, { showToast, onChanged }) {
  const [word, setWord] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dialog, confirm] = useConfirm()

  const mute = async (issue) => {
    if (busy) return
    const ok = await confirm({
      title: `ไม่ต้องเตือน “${issue.word}” อีก?`,
      lines: ['มีผลทุกบทของเรื่องนี้ คำแปลไม่เปลี่ยน', 'เปิดกลับได้ใน คลังศัพท์ → สำนวน', 'ถ้าเตือนผิดเฉพาะบางคำ ใช้ “แก้เงื่อนไข” แล้วใส่คำยกเว้นแทน'],
      confirmLabel: 'ไม่ต้องเตือน',
    })
    if (!ok) return
    setBusy(true)
    try {
      const { rules } = await apiRequest(`/series/${seriesId}/style-rules`)
      const rule = rules.find((r) => r.word === issue.word)
      // ถูกลบไปแล้วจากอีกหน้า = ไม่เตือนอยู่แล้ว
      if (rule) await apiRequest(`/series/${seriesId}/style-rules`, { method: 'PUT', body: { word: rule.word, max: rule.max, hint: rule.hint, except: rule.except, off: true, previous: rule.word } })
      showToast(`ไม่เตือน “${issue.word}” แล้ว`)
      await onChanged()
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  const node = (
    <>
      {word && <QuickStyle seriesId={seriesId} word={word} showToast={showToast} onClose={() => setWord(null)} onChanged={onChanged} />}
      {dialog}
    </>
  )
  return [node, { mute, edit: (issue) => setWord(issue.word), busy }]
}
