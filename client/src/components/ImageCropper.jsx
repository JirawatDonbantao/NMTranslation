// จัดตำแหน่งรูปตัวละคร: ลากเลื่อน + แถบซูม (แป้นลูกศรเลื่อนได้เมื่อโฟกัสที่รูป) แล้วบันทึกเป็นวงกลม
import { useEffect, useId, useRef, useState } from 'react'
import { ZoomIn } from 'lucide-react'
import { cropImage } from '../lib/characterImage'
import { Button, Notice } from './ui'

const BOX = 256
const MAX_ZOOM = 5
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

function ImageCropper({ image, name, onSave, onClose }) {
  const ref = useRef(null)
  const drag = useRef(null)
  const titleId = useId()
  const [zoom, setZoom] = useState(1)
  const [center, setCenter] = useState({ x: image.naturalWidth / 2, y: image.naturalHeight / 2 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog.open) dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus?.({ preventScroll: true })
    }
  }, [])

  const size = Math.min(image.naturalWidth, image.naturalHeight) / zoom // ด้านของกรอบในพิกัดรูปจริง
  const ratio = BOX / size
  const keep = (c) => ({ x: clamp(c.x, size / 2, image.naturalWidth - size / 2), y: clamp(c.y, size / 2, image.naturalHeight - size / 2) })
  const at = keep(center)
  const move = (dx, dy) => setCenter(keep({ x: at.x - dx / ratio, y: at.y - dy / ratio }))

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await onSave(cropImage(image, { x: at.x - size / 2, y: at.y - size / 2, size }))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface p-5 font-ui text-text shadow-lg backdrop:bg-black/60"
    >
      <h2 id={titleId} className="mb-4 text-center text-lg font-semibold">
        จัดรูป {name}
      </h2>
      <div
        role="group"
        aria-label="รูป ลากเพื่อเลื่อน หรือใช้แป้นลูกศร"
        tabIndex={0}
        className="mx-auto cursor-grab touch-none overflow-hidden rounded-full border border-control bg-surface-2 active:cursor-grabbing"
        style={{ width: BOX, height: BOX }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          move(e.clientX - drag.current.x, e.clientY - drag.current.y)
          drag.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]
          if (!step) return
          e.preventDefault()
          move(...step)
        }}
      >
        <img
          src={image.src}
          alt=""
          draggable={false}
          className="max-w-none select-none"
          style={{
            width: image.naturalWidth * ratio,
            height: image.naturalHeight * ratio,
            transform: `translate(${BOX / 2 - at.x * ratio}px, ${BOX / 2 - at.y * ratio}px)`,
          }}
        />
      </div>
      <label className="mt-4 flex min-h-11 items-center gap-3">
        <ZoomIn size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
        <span className="sr-only">ซูม</span>
        <input type="range" min="1" max={MAX_ZOOM} step="0.05" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="min-h-11 w-full accent-[var(--color-brand)]" />
      </label>
      {error && <Notice type="error">{error}</Notice>}
      <div className="mt-4 flex gap-2">
        <Button className="flex-1" disabled={busy} onClick={onClose}>
          ยกเลิก
        </Button>
        <Button variant="brand" className="flex-1" disabled={busy} onClick={save}>
          {busy ? 'กำลังบันทึก…' : 'ใช้รูปนี้'}
        </Button>
      </div>
    </dialog>
  )
}

export default ImageCropper
