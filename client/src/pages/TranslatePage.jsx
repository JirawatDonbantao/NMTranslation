import { useState, useEffect, useCallback, useRef } from 'react'
import { ArrowLeft, Upload } from 'lucide-react'
import { apiRequest, streamTranslate } from '../api'
import GlossaryPanel from '../GlossaryPanel'
import { refreshQuota } from '../lib/quota'
import { attemptText } from '../lib/attempt'
import ModelSelect from '../components/ModelSelect'
import { goBack } from '../lib/router'

// หน้าแปลด่วน (โหมดนักแปล): วางข้อความ → แปล · ถ้าเลือกเรื่องไว้ คำแปลจะถูกเก็บเป็นตอนของเรื่องนั้นด้วย
function TranslatePage() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [inputText, setInputText] = useState('')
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
  const [showGlossary, setShowGlossary] = useState(false)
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

  const selectedSeries = seriesList.find((s) => s.id === seriesId) ?? null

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
      <header className="mb-6">
        <h1 className="text-xl font-semibold">แปลด่วน</h1>
        <p className="text-sm text-text-muted">
          วางข้อความแล้วแปลทันที · เลือกเรื่องไว้ = ใช้ศัพท์ของเรื่องนั้น และเก็บคำแปลเป็นตอนของเรื่องให้ด้วย
        </p>
        {message && <p className="mt-1 text-sm text-danger">{message}</p>}
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* ปุ่มเลือกไฟล์ของเบราว์เซอร์เป็นภาษาอังกฤษ ("Choose File") → ซ่อนไว้ใน label ภาษาไทย */}
        <label className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1.5 rounded-md bg-surface-2 px-3 text-sm text-text hover:bg-border focus-within:ring-2 focus-within:ring-translator">
          <Upload size={16} strokeWidth={1.75} aria-hidden="true" />
          เลือกไฟล์ .txt
          <input type="file" accept=".txt" onChange={handleFileUpload} className="sr-only" />
        </label>

        <select
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
          className="min-h-11 rounded-md border border-control bg-surface px-3 py-1.5 text-text"
        >
          <option value="novel">นิยาย</option>
          <option value="manga">มังงะ</option>
          <option value="manhwa">มังฮวา</option>
        </select>

        <label className="flex items-center gap-2 text-sm text-text-muted">
          เรื่อง
          <select
            value={seriesId ?? ''}
            onChange={(e) => setSeriesId(e.target.value ? Number(e.target.value) : null)}
            className="min-h-11 rounded-md border border-control bg-surface px-3 py-1.5 text-base text-text"
          >
            <option value="">ไม่ระบุ (ไม่ใช้ Glossary)</option>
            {seriesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.entryCount} คำ)
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm text-text-muted">
          โมเดล
          <ModelSelect
            className="min-h-11 w-auto max-w-full py-1.5 text-base"
            value={model}
            onChange={setModel}
            firstLabel={seriesId !== null ? 'ตามที่ตั้งไว้ในเรื่อง' : 'อัตโนมัติ (แนะนำ)'}
            withAuto={seriesId !== null}
          />
        </label>

        <button
          type="button"
          onClick={() => setShowGlossary(!showGlossary)}
          className="min-h-11 cursor-pointer rounded-md border border-control px-3 py-1.5 text-sm text-text hover:bg-surface-2"
        >
          {showGlossary ? 'ซ่อน Glossary' : 'จัดการ Glossary'}
        </button>
      </div>

      {showGlossary && (
        <GlossaryPanel
          seriesList={seriesList}
          series={selectedSeries}
          onChanged={loadSeries}
          onSelectSeries={setSeriesId}
        />
      )}

      <textarea
        value={inputText}
        onChange={(e) => setInputText(e.target.value)}
        placeholder="พิมพ์ข้อความที่จะแปล..."
        className="h-56 w-full rounded-lg border border-control bg-surface p-3 text-text placeholder:text-text-muted focus:border-translator"
      />

      <div className="mt-4">
        <button
          onClick={handleTranslate}
          disabled={loading || !inputText.trim()}
          className="min-h-11 cursor-pointer rounded-md bg-translator px-5 py-2 font-medium text-bg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? 'กำลังแปล...' : 'แปล'}
        </button>
        {startedAt !== null && (
          <>
            <span className="ml-3 text-sm text-text-muted">
              ผ่านไป {((now - startedAt) / 1000).toFixed(1)} วินาที
            </span>
            <button
              type="button"
              onClick={handleCancel}
              className="ml-3 min-h-11 cursor-pointer rounded-md border border-control px-3 py-1.5 text-sm text-text hover:bg-surface-2"
            >
              ยกเลิก
            </button>
          </>
        )}
        {startedAt !== null && attempt && (
          <p className="mt-2 text-sm" role="status">
            {attemptText(attempt)}
            <span className="block text-xs text-text-muted">ปิดหรือออกจากหน้านี้ = หยุดแปล</span>
          </p>
        )}
      </div>

      {error && <p className="mt-4 text-danger">{error}</p>}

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
                  · ใช้ Glossary {glossaryUsed} คำ
                  {glossaryMissing.length === 0 && ' ครบทุกคำ'}
                </span>
              )}
            </p>
          )}
          {glossaryMissing.length > 0 && (
            <div className="mb-3 rounded-lg border border-accent/60 bg-accent-soft p-3 text-sm text-text">
              <p className="font-medium">Gemini ไม่ได้ใช้ศัพท์ตาม Glossary {glossaryMissing.length} คำ</p>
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
              <p className="font-medium">คำแปลใช้คำต้องห้ามใน Glossary {avoidHits.length} คำ</p>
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
                      className="cursor-pointer text-xs text-danger hover:underline"
                    >
                      ไม่เอาคำนี้
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-text-muted">อยากเปลี่ยนคำแปล แก้ได้ที่ "จัดการ Glossary"</p>
            </div>
          )}
          {!loading && seriesId === null && (
            <p className="mb-3 text-xs text-text-muted">
              เคล็ดลับ: เลือกหรือสร้าง "เรื่อง" ก่อนแปล ระบบจะจำชื่อตัวละครและศัพท์ให้ตรงกันทุกตอนโดยอัตโนมัติ
            </p>
          )}
          <p className="whitespace-pre-line rounded-lg border border-border bg-surface p-4 leading-relaxed">
            {translation}
          </p>
          {!loading && (
            <button
              onClick={handleExport}
              className="mt-3 cursor-pointer rounded-md border border-translator px-4 py-2 text-translator hover:bg-translator-soft"
            >
              ดาวน์โหลดคำแปล (.txt)
            </button>
          )}
        </section>
      )}
    </div>
  )
}

export default TranslatePage