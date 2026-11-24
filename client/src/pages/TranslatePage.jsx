import { useState, useEffect, useCallback, useRef } from 'react'
import { ArrowLeft, BookA, Check, Copy, Download, Languages, Square, Upload } from 'lucide-react'
import { apiRequest, streamTranslate } from '../api'
import { refreshQuota } from '../lib/quota'
import { attemptText } from '../lib/attempt'
import { Button, Notice } from '../components/ui'
import { inputClass } from '../lib/styles'
import ModelSelect from '../components/ModelSelect'
import { goBack } from '../lib/router'

let keptText = '' // ออกไปหน้าอื่นแล้วกลับมา ข้อความที่พิมพ์ยังอยู่

// หน้าแปลด่วน (โหมดนักแปล): วางข้อความ → แปล · ถ้าเลือกเรื่องไว้ คำแปลจะถูกเก็บเป็นตอนของเรื่องนั้นด้วย
function TranslatePage() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [inputText, setInputText] = useState(keptText)
  const [copied, setCopied] = useState(false)
  const [translation, setTranslation] = useState('')
  const [loading, setLoading] = useState(false)
  const [profile, setProfile] = useState('novel')
  const [elapsedMs, setElapsedMs] = useState(null)
  const [fromCache, setFromCache] = useState(false)
  // คำ/อักษรต้นฉบับที่หลุดมาในคำแปล (server ตรวจให้) [{ type, text, line, count }]
  const [leftovers, setLeftovers] = useState([])
  const [avoidHits, setAvoidHits] = useState([])
  // จำนวนย่อหน้าที่หายจากคำแปล (AI ตกย่อหน้าได้โดยไม่มี error)
  const [missingParagraphs, setMissingParagraphs] = useState(null)
  const [attempt, setAttempt] = useState(null) // กำลังแปลด้วยโมเดลไหน / เปลี่ยนโมเดลเพราะอะไร (event จาก server)
  // Glossary: รายชื่อเรื่อง, เรื่องที่เลือก (null = ไม่ใช้ Glossary), ผลการใช้ศัพท์ของรอบล่าสุด
  const [seriesList, setSeriesList] = useState([])
  const [seriesId, setSeriesId] = useState(null)
  // โมเดล ('' = ตามเรื่อง/อัตโนมัติ) · เฟส 3 ก้อน D
  const [model, setModel] = useState('')
  const [glossaryUsed, setGlossaryUsed] = useState(0)
  const [glossaryMissing, setGlossaryMissing] = useState([])
  // ศัพท์ที่ระบบจดให้อัตโนมัติจากการแปลรอบล่าสุด
  const [newTerms, setNewTerms] = useState([])
  // โมเดลที่แปลรอบล่าสุด { id, label, fallback } และตัวนับไว้สั่งให้ป้ายโควตาโหลดใหม่
  const [usedModel, setUsedModel] = useState(null)
  // ตัวยกเลิกของการแปลที่กำลังทำอยู่
  const abortRef = useRef(null)
  // เวลาเริ่มแปล (null = ไม่ได้แปลอยู่) กับเวลาปัจจุบัน ใช้ทำนาฬิกานับขึ้นระหว่างรอ
  const [startedAt, setStartedAt] = useState(null)
  const [now, setNow] = useState(0)

  // ระหว่างแปล อัปเดต now ทุก 0.1 วินาที แล้วหยุดเมื่อแปลเสร็จ (cleanup)
  useEffect(() => {
    if (startedAt === null) return
    const timerId = setInterval(() => setNow(performance.now()), 100)
    return () => clearInterval(timerId)
  }, [startedAt])

  const loadSeries = useCallback(async () => {
    setSeriesList(await apiRequest('/series'))
  }, [])

  // ตอนเปิดหน้า: เช็ก server และโหลดรายชื่อเรื่อง
  useEffect(() => {
    apiRequest('/hello')
      .then(() => loadSeries())
      .catch((error) => {
        console.error('เชื่อมต่อ server ไม่ได้:', error)
        setMessage('เชื่อมต่อ server ไม่ได้ (เปิด server แล้วกด refresh)')
      })
  }, [loadSeries])

  useEffect(() => {
    keptText = inputText
  }, [inputText])

  // กลับมาจากแท็บคลังศัพท์/เพิ่มเรื่อง → รายชื่อเรื่องเป็นปัจจุบัน
  useEffect(() => {
    const onFocus = () => loadSeries().catch(() => {})
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [loadSeries])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(translation)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('คัดลอกเองไม่ได้ (เบราว์เซอร์ไม่อนุญาต) เลือกข้อความแล้วคัดลอก หรือดาวน์โหลดแทน')
    }
  }

  const handleTranslate = async () => {
    const start = performance.now()
    setLoading(true)
    setError('')
    // ล้างผลรอบก่อนทันที ไม่ให้คำแปลเก่าและปุ่ม Export ค้างระหว่างรอ
    setTranslation('')
    setElapsedMs(null)
    setFromCache(false)
    setLeftovers([])
    setAvoidHits([])
    setMissingParagraphs(null)
    setGlossaryUsed(0)
    setGlossaryMissing([])
    setNewTerms([])
    setUsedModel(null)
    setAttempt(null)
    setStartedAt(start)
    setNow(start)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      // คำแปลทยอยขึ้นจอระหว่างรอ แล้วแทนด้วยฉบับสุดท้าย (ผ่านการจัดเครื่องหมายแล้ว) ตอนจบ
      const data = await streamTranslate(
        { text: inputText, profile, seriesId, ...(model ? { model } : {}) },
        // null = server ล้างคำแปลครึ่งทางทิ้ง แล้วเริ่มใหม่กับโมเดลถัดไป
        (piece) => setTranslation((previous) => (piece === null ? '' : previous + piece)),
        controller.signal,
        (event) => event.type === 'attempt' && setAttempt(event)
      )

      setTranslation(data.translation)
      setFromCache(data.fromCache === true)
      setLeftovers(Array.isArray(data.leftovers) ? data.leftovers : [])
      setAvoidHits(Array.isArray(data.avoidHits) ? data.avoidHits : [])
      setMissingParagraphs(data.paragraphs?.missing > 0 ? data.paragraphs : null)
      setGlossaryUsed(data.glossaryUsed ?? 0)
      setGlossaryMissing(Array.isArray(data.glossaryMissing) ? data.glossaryMissing : [])
      setNewTerms(Array.isArray(data.newTerms) ? data.newTerms : [])
      setUsedModel(data.model ?? null)
      setElapsedMs(performance.now() - start)
      if (data.newTerms?.length) loadSeries() // จำนวนคำในเมนูเรื่องเปลี่ยน
    } catch (error) {
      setTranslation('')
      if (error.name === 'AbortError') {
        setError('ยกเลิกการแปลแล้ว')
      } else {
        console.error('แปลไม่สำเร็จ:', error)
        setError(error.message || 'เกิดข้อผิดพลาดในการแปล')
      }
    } finally {
      abortRef.current = null
      setLoading(false)
      setStartedAt(null)
      refreshQuota() // ใช้โควตาไปแล้ว (หรือไม่) → อัปเดตป้าย
    }
  }

  const handleCancel = () => abortRef.current?.abort()

  // ไม่เอาศัพท์ที่ระบบจดให้ → ลบออกจาก Glossary ของเรื่อง
  const handleRemoveNewTerm = async (term) => {
    try {
      await apiRequest(`/glossary/${term.id}`, { method: 'DELETE' })
      setNewTerms((terms) => terms.filter((t) => t.id !== term.id))
      loadSeries()
    } catch (error) {
      setError(error.message)
    }
  }

  const handleFileUpload = (e) => {
    const file = e.target.files[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      setInputText(event.target.result)
    }
    reader.readAsText(file)
    e.target.value = '' // เลือกไฟล์เดิมซ้ำได้ (ไม่งั้นเบราว์เซอร์ไม่ส่ง onChange)
  }

  const handleExport = () => {
    const blob = new Blob([translation], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)

    const link = document.createElement('a')
    link.href = url
    link.download = 'translation.txt'
    link.click()

    URL.revokeObjectURL(url)
  }

  return (
    <div className="mx-auto max-w-3xl">
      <button
        type="button"
        onClick={() => goBack('/')}
        className="mb-2 inline-flex min-h-11 cursor-pointer items-center gap-1 text-text-muted hover:text-text"
      >
        <ArrowLeft size={18} aria-hidden="true" /> ย้อนกลับ
      </button>
      <header className="mb-5">
        <title>แปลด่วน · NMT</title>
        <h1 className="font-reading text-2xl font-semibold">แปลด่วน</h1>
        <p className="text-text-muted">วางข้อความแล้วแปลทันที เลือกเรื่องไว้จะใช้ศัพท์ของเรื่อง และเก็บเป็นตอนให้</p>
      </header>
      {message && (
        <div className="mb-4">
          <Notice type="error">{message}</Notice>
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="col-span-2 block text-sm sm:col-span-1">
          <span className="mb-1 block text-text-muted">เรื่อง</span>
          <select value={seriesId ?? ''} onChange={(e) => setSeriesId(e.target.value ? Number(e.target.value) : null)} className={`${inputClass} text-base`}>
            <option value="">ไม่ระบุ (ไม่ใช้ศัพท์)</option>
            {seriesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.entryCount} คำ)
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-text-muted">ประเภท</span>
          <select value={profile} onChange={(e) => setProfile(e.target.value)} className={`${inputClass} text-base`}>
            <option value="novel">นิยาย</option>
            <option value="manga">มังงะ</option>
            <option value="manhwa">มังฮวา</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-text-muted">โมเดล</span>
          <ModelSelect className="text-base" value={model} onChange={setModel} firstLabel={seriesId !== null ? 'ตามที่ตั้งไว้ในเรื่อง' : 'อัตโนมัติ (แนะนำ)'} withAuto={seriesId !== null} />
        </label>
      </div>

      <textarea
        value={inputText}
        onChange={(e) => setInputText(e.target.value)}
        aria-label="ข้อความที่จะแปล"
        placeholder="วางหรือพิมพ์ข้อความภาษาอังกฤษ"
        className={`${inputClass} h-64 leading-relaxed`}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 text-sm hover:bg-surface-2 focus-within:outline-2">
          <Upload size={16} aria-hidden="true" />
          เปิดไฟล์ .txt
          <input type="file" accept=".txt" onChange={handleFileUpload} className="sr-only" />
        </label>
        {seriesId !== null && (
          <a href={`#/s/${seriesId}/glossary`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm hover:bg-surface-2">
            <BookA size={16} aria-hidden="true" /> คลังศัพท์ (แท็บใหม่)
          </a>
        )}
        {inputText && (
          <Button variant="ghost" className="text-sm" disabled={loading} onClick={() => setInputText('')}>
            ล้าง
          </Button>
        )}
        {inputText && <span className="ml-auto text-sm text-text-muted tabular-nums">{inputText.length.toLocaleString('th-TH')} ตัวอักษร</span>}
      </div>

      <div className="mt-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="translator" size="lg" icon={Languages} className="w-full sm:w-auto" onClick={handleTranslate} disabled={loading || !inputText.trim()}>
            {loading ? 'กำลังแปล…' : 'แปล'}
          </Button>
          {startedAt !== null && (
            <>
              <span className="text-sm text-text-muted tabular-nums">{((now - startedAt) / 1000).toFixed(0)} วินาที</span>
              <Button icon={Square} onClick={handleCancel}>
                หยุด
              </Button>
            </>
          )}
        </div>
        {startedAt !== null && attempt && (
          <p className="mt-2 text-sm" role="status">
            {attemptText(attempt)}
            <span className="block text-xs text-text-muted">ปิดหรือออกจากหน้านี้ = หยุดแปล</span>
          </p>
        )}
      </div>

      {error && (
        <div className="mt-4">
          <Notice type="error" onClose={() => setError('')}>
            {error}
          </Notice>
        </div>
      )}

      {translation && (
        <section className="mt-6">
          {elapsedMs !== null && (
            <p className="mb-2 text-sm text-text-muted">
              แปลเสร็จใน {(elapsedMs / 1000).toFixed(1)} วินาที
              {fromCache && <span className="ml-1 text-brand">(จากแคช)</span>}
              {usedModel && (
                <span className={`ml-2 ${usedModel.fallback ? 'text-text' : 'text-text-muted'}`}>
                  · {usedModel.label}
                  {usedModel.fallback && ' (โมเดลสำรอง: ตัวหลักโควตาหมดหรือไม่ว่าง)'}
                </span>
              )}
              {glossaryUsed > 0 && (
                <span className="ml-2 text-translator">
                  · ใช้ศัพท์ในคลัง {glossaryUsed} คำ
                  {glossaryMissing.length === 0 && ' ครบทุกคำ'}
                </span>
              )}
            </p>
          )}
          {glossaryMissing.length > 0 && (
            <div className="mb-3 rounded-lg border border-accent/60 bg-accent-soft p-3 text-sm text-text">
              <p className="font-medium">คำแปลไม่ได้ใช้ศัพท์ในคลัง {glossaryMissing.length} คำ</p>
              <ul className="mt-1 list-inside list-disc text-text-muted">
                {glossaryMissing.map((item) => (
                  <li key={item.source}>
                    <span className="font-mono">{item.source}</span> → ควรเป็น “{item.target}”
                  </li>
                ))}
              </ul>
            </div>
          )}
          {missingParagraphs && (
            <div className="mb-3 rounded-lg border border-danger/60 bg-danger-soft p-3 text-sm text-text">
              <p className="font-medium">
                ย่อหน้าหาย {missingParagraphs.missing} ย่อหน้า (ต้นฉบับ {missingParagraphs.sourceCount} → คำแปล{' '}
                {missingParagraphs.translationCount}) กดแปลอีกครั้งได้ ระบบไม่ได้เก็บฉบับนี้ลงแคช
              </p>
            </div>
          )}
          {avoidHits.length > 0 && (
            <div className="mb-3 rounded-lg border border-accent/60 bg-accent-soft p-3 text-sm text-text">
              <p className="font-medium">คำแปลใช้คำต้องห้ามในคลังศัพท์ {avoidHits.length} คำ</p>
              <ul className="mt-1 list-inside list-disc text-text-muted">
                {avoidHits.map((h) => (
                  <li key={h.word}>
                    “{h.word}”{h.count > 1 && ` ×${h.count}`} → ควรเป็น “{h.target}” ({h.source})
                  </li>
                ))}
              </ul>
            </div>
          )}
          {leftovers.length > 0 && (
            <div className="mb-3 rounded-lg border border-accent/60 bg-accent-soft p-3 text-sm text-text">
              <p className="font-medium">พบคำที่อาจยังไม่ได้แปล {leftovers.length} คำ (ตรวจดูก่อนอ่านต่อ)</p>
              <ul className="mt-1 list-inside list-disc text-text-muted">
                {leftovers.map((item) => (
                  <li key={`${item.type}-${item.text}`}>
                    <span className="font-mono">{item.text}</span>
                    <span className="text-text-muted">
                      {' '}({item.type}, บรรทัด {item.line}
                      {item.count > 1 && `, ${item.count} ครั้ง`})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {newTerms.length > 0 && (
            <div className="mb-3 rounded-lg border border-translator/40 bg-translator-soft p-3 text-sm text-text">
              <p className="font-medium">
                จดศัพท์ใหม่ให้ {newTerms.length} คำ ตอนต่อไปของเรื่องนี้จะใช้คำเหล่านี้เสมอ
              </p>
              <ul className="mt-1 space-y-0.5">
                {newTerms.map((term) => (
                  <li key={term.id} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-mono text-text">{term.source}</span>→
                    <span className="font-medium text-text">{term.target}</span>
                    {term.note && <span className="text-xs text-text-muted">({term.note})</span>}
                    <button
                      type="button"
                      onClick={() => handleRemoveNewTerm(term)}
                      className="min-h-11 cursor-pointer text-sm text-danger underline sm:min-h-8"
                    >
                      ไม่เอาคำนี้
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-text-muted">อยากเปลี่ยนคำแปล แก้ได้ในคลังศัพท์</p>
            </div>
          )}
          {!loading && seriesId === null && (
            <p className="mb-3 text-xs text-text-muted">
              เลือกเรื่องก่อนแปล ระบบจะจำชื่อตัวละครและศัพท์ให้ตรงกันทุกตอน
            </p>
          )}
          <p className="whitespace-pre-line rounded-lg border border-border bg-surface p-5 font-reading text-lg leading-loose">
            {translation}
          </p>
          {!loading && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button icon={copied ? Check : Copy} onClick={copy}>
                {copied ? 'คัดลอกแล้ว' : 'คัดลอกคำแปล'}
              </Button>
              <Button icon={Download} onClick={handleExport}>
                ดาวน์โหลด .txt
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default TranslatePage