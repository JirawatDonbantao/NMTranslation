// คีย์ Gemini ของฉัน (เฟส 4.5b · #/keys) · แต่ละบัญชีใช้คีย์และโควตาของตัวเอง
// server ตรวจกับ Google ก่อนบันทึก · เก็บแบบเข้ารหัส · หน้าเว็บเห็นแค่ 4 ตัวท้าย ไม่เคยได้คีย์เต็มกลับมา
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, ExternalLink, KeyRound, ShieldAlert, Trash2 } from 'lucide-react'
import { apiRequest } from '../api'
import { Button, LoadError, Notice, PageSkeleton } from '../components/ui'
import { inputClass } from '../lib/styles'
import { useConfirm } from '../lib/useConfirm'

const STUDIO = 'https://aistudio.google.com/apikey'
const dateOf = (ms) => (ms ? new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')

function KeySettings() {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [dialog, confirm] = useConfirm()

  const load = useCallback(async () => {
    try {
      setInfo(await apiRequest('/keys/gemini'))
    } catch (err) {
      setError(err.message)
    }
  }, [])
  useEffect(() => {
    load() // eslint-disable-line react-hooks/set-state-in-effect -- โหลดข้อมูลตอนเปิดหน้า
  }, [load])

  const run = async (work, done) => {
    setBusy(true)
    setNotice(null)
    try {
      const result = await work()
      // checked = false: server ปิด Gemini ไว้ (ทดสอบ) ยังไม่ได้ถาม Google
      setNotice(result?.checked === false ? { type: 'warn', text: 'ยังไม่ได้ตรวจกับ Google (server ปิด Gemini ไว้)' } : { type: 'ok', text: done })
      return result
    } catch (err) {
      setNotice({ type: 'error', text: err.message })
      return null
    } finally {
      setBusy(false)
    }
  }
  const save = async (e) => {
    e.preventDefault()
    const result = await run(() => apiRequest('/keys/gemini', { method: 'PUT', body: { key } }), 'บันทึกคีย์แล้ว Google ตอบรับคีย์นี้ ใช้แปลได้เลย')
    if (result) {
      setInfo(result)
      setKey('')
    }
  }
  const test = () => run(() => apiRequest('/keys/gemini/test', { method: 'POST' }), 'คีย์ใช้ได้ Google ตอบรับ')
  const remove = async () => {
    const ok = await confirm({ title: 'ลบคีย์ Gemini?', lines: ['ลบแล้วใช้ AI แปล/เกลาไม่ได้จนกว่าจะใส่คีย์ใหม่', 'เรื่องและคำแปลที่มีอยู่ไม่หาย'], confirmLabel: 'ลบคีย์', tone: 'danger' })
    if (!ok) return
    const result = await run(() => apiRequest('/keys/gemini', { method: 'DELETE' }), 'ลบคีย์แล้ว')
    if (result) setInfo(result)
  }

  if (error) return <LoadError message={error} />
  if (!info) return <PageSkeleton />

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <title>คีย์ Gemini · NMT</title>
      {dialog}
      <div>
        <a href="#/settings" className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
          <ArrowLeft size={18} aria-hidden="true" /> ตั้งค่า
        </a>
        <h1 className="font-reading text-2xl font-semibold">คีย์ Gemini</h1>
        <p className="text-text-muted">AI ที่ใช้แปลคือ Gemini ของ Google แต่ละบัญชีใช้คีย์และโควตาฟรีของตัวเอง</p>
      </div>

      {info.source === 'server' ? (
        <Notice type="info">ในเครื่องนี้ใช้คีย์จาก server/.env (GEMINI_API_KEY) ไม่ต้องใส่ที่นี่</Notice>
      ) : (
        <>
          <section className="space-y-3 rounded-lg border border-border bg-surface p-4">
            {info.has ? (
              <p className="flex flex-wrap items-center gap-2">
                <CheckCircle2 size={18} className="text-success" aria-hidden="true" />
                <span>
                  ใส่คีย์แล้ว ลงท้ายด้วย <span className="font-mono font-medium">…{info.last4}</span>
                </span>
                <span className="text-sm text-text-muted">· บันทึกเมื่อ {dateOf(info.updatedAt)}</span>
              </p>
            ) : (
              <p className="text-text-muted">ยังไม่มีคีย์ · ระหว่างนี้อ่าน แก้คำแปล และแปลเองได้ แต่ใช้ AI ไม่ได้</p>
            )}
            {notice && <Notice type={notice.type}>{notice.text}</Notice>}
            <form onSubmit={save} className="space-y-3">
              <label className="block">
                <span className="mb-1 block font-medium">{info.has ? 'เปลี่ยนเป็นคีย์ใหม่' : 'วางคีย์'}</span>
                <input
                  className={`${inputClass} font-mono`}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="AIza…"
                  required
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="brand" icon={KeyRound} disabled={busy || !key.trim()}>
                  ตรวจแล้วบันทึก
                </Button>
                {info.has && (
                  <>
                    <Button icon={CheckCircle2} onClick={test} disabled={busy}>
                      ทดสอบคีย์
                    </Button>
                    <Button variant="ghostDanger" icon={Trash2} onClick={remove} disabled={busy}>
                      ลบคีย์
                    </Button>
                  </>
                )}
              </div>
            </form>
            <p className="text-sm text-text-muted">เก็บแบบเข้ารหัส เห็นแค่ 4 ตัวท้าย · ทดสอบคีย์ไม่ใช้โควตาการแปล</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">ขอคีย์ (ฟรี ใช้เวลาราว 2 นาที)</h2>
            <ol className="list-decimal space-y-1 pl-6">
              <li>
                เปิด{' '}
                <a href={STUDIO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand underline">
                  Google AI Studio <ExternalLink size={14} aria-hidden="true" />
                </a>{' '}
                แล้วเข้าสู่ระบบด้วยบัญชี Google
              </li>
              <li>กด “Create API key” (ถ้าถามโปรเจค ให้สร้างโปรเจคใหม่)</li>
              <li>กดคัดลอกคีย์ (ขึ้นต้นด้วย AIza) แล้ววางในช่องด้านบน</li>
            </ol>
          </section>

          <Notice type="warn">
            <p className="flex items-center gap-1 font-medium">
              <ShieldAlert size={16} aria-hidden="true" /> ก่อนใช้คีย์ฟรี
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>ข้อความที่ส่งไปแปลด้วยคีย์ฟรี Google อาจนำไปใช้พัฒนาบริการ และมีคนตรวจอ่านได้ อย่าส่งเนื้อหาส่วนตัวหรือความลับ</li>
              <li>คีย์คือรหัสใช้งานของคุณ อย่าส่งให้ใคร ถ้าหลุด ลบคีย์ใน AI Studio แล้วสร้างใหม่</li>
              <li>คีย์ฟรีมีโควตารายวัน หมดแล้วคิวจะรอแล้วแปลต่อเองหลังโควตารีเซ็ต</li>
            </ul>
          </Notice>
        </>
      )}
    </div>
  )
}

export default KeySettings
