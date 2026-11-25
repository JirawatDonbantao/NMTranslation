// แผ่นเพิ่ม/แก้สำนวนจากในบท · มีสำนวนนี้แล้ว = เปิดแก้ของเดิม ไม่สร้างซ้ำ
import { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { useConfirm } from '../lib/useConfirm'
import Sheet from './Sheet'
import StyleRuleForm from './StyleRuleForm'
import { Notice, Spinner } from './ui'

function QuickStyle({ seriesId, word, showToast, onClose, onChanged }) {
  const [rules, setRules] = useState(null)
  const [editing, setEditing] = useState(word)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [dialog, confirm] = useConfirm()

  useEffect(() => {
    let cancelled = false
    apiRequest(`/series/${seriesId}/style-rules`).then(
      (data) => !cancelled && setRules(data.rules),
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [seriesId])

  const rule = rules?.find((r) => r.word === editing) ?? null
  const close = async () => {
    if (dirty && !(await confirm({ title: 'ทิ้งที่พิมพ์ไว้?', lines: ['ยังไม่ได้บันทึกสำนวนนี้'], confirmLabel: 'ทิ้ง', cancelLabel: 'กลับไปพิมพ์ต่อ', tone: 'danger' }))) return
    onClose()
  }
  const saved = async (list, name) => {
    showToast(rule ? 'บันทึกแล้ว' : `เพิ่มสำนวน “${name}” แล้ว`)
    onClose()
    await Promise.resolve(onChanged?.()).catch((err) => showToast(err.message))
  }

  return (
    <>
      <Sheet title={rule ? 'สำนวนนี้มีแล้ว' : 'เพิ่มเป็นสำนวน'} onClose={close}>
        {error ? (
          <Notice type="error">{error}</Notice>
        ) : !rules ? (
          <Spinner text="กำลังเปิดสำนวน..." />
        ) : (
          <StyleRuleForm
            key={rule?.word ?? 'new'}
            seriesId={seriesId}
            rule={rule}
            initialWord={word}
            onDirty={setDirty}
            onSaved={saved}
            onOpen={(r) => {
              setDirty(false)
              setEditing(r.word)
            }}
          />
        )}
      </Sheet>
      {dialog}
    </>
  )
}

export default QuickStyle
