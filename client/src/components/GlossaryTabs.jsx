// ศัพท์ | สำนวน ในหน้าคลังศัพท์ (แทนที่ประวัติ ปุ่มย้อนกลับออกจากคลังศัพท์ได้ในครั้งเดียว)
import { navigate } from '../lib/router'
import { Segmented } from './ui'

function GlossaryTabs({ seriesId, view }) {
  return (
    <div className="max-w-sm">
      <Segmented
        label="มุมมอง"
        value={view}
        onChange={(v) => v !== view && navigate(`/s/${seriesId}/glossary${v === 'style' ? '?view=style' : ''}`, { replace: true })}
        options={[
          ['terms', 'ศัพท์'],
          ['style', 'สำนวน'],
        ]}
      />
    </div>
  )
}

export default GlossaryTabs
