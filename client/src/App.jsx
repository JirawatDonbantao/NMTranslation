import { useState, useEffect, useCallback, useRef } from 'react'
import { apiRequest, streamTranslate } from './api'
import GlossaryPanel from './GlossaryPanel'
import QuotaBadge from './QuotaBadge'

function App() {
  const [message, setMessage] = useState('กำลังโหลด...')
  const [error, setError] = useState('')
  const [inputText, setInputText] = useState('')
  const [translation, setTranslation] = useState('')
  const [loading, setLoading] = useState(false)
  const [profile, setProfile] = useState('novel')
  const [elapsedMs, setElapsedMs] = useState(null)
  const [fromCache, setFromCache] = useState(false)
  // คำ/อักษรต้นฉบับที่หลุดมาในคำแปล (server ตรวจให้) [{ type, text, line, count }]
  const [leftovers, setLeftovers] = useState([])
  // Glossary: รายชื่อเรื่อง, เรื่องที่เลือก (null = ไม่ใช้ Glossary), ผลการใช้ศัพท์ของรอบล่าสุด
  const [seriesList, setSeriesList] = useState([])
  const [seriesId, setSeriesId] = useState(null)
  const [showGlossary, setShowGlossary] = useState(false)
  const [glossaryUsed, setGlossaryUsed] = useState(0)
  const [glossaryMissing, setGlossaryMissing] = useState([])
  // ศัพท์ที่ระบบจดให้อัตโนมัติจากการแปลรอบล่าสุด
  const [newTerms, setNewTerms] = useState([])
  const [termsConfirmed, setTermsConfirmed] = useState(0)
  // โมเดลที่แปลรอบล่าสุด { id, label, fallback } และตัวนับไว้สั่งให้ป้ายโควตาโหลดใหม่
  const [usedModel, setUsedModel] = useState(null)
  const [quotaRefresh, setQuotaRefresh] = useState(0)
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
      .then((data) => {
        setMessage(data.message)
        return loadSeries()
      })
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
    setGlossaryUsed(0)
    setGlossaryMissing([])
    setNewTerms([])
    setTermsConfirmed(0)
    setUsedModel(null)
    setStartedAt(start)
    setNow(start)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      // คำแปลทยอยขึ้นจอระหว่างรอ แล้วแทนด้วยฉบับสุดท้าย (ผ่านการจัดเครื่องหมายแล้ว) ตอนจบ
      const data = await streamTranslate({ text: inputText, profile, seriesId }, (piece) =>
        setTranslation((previous) => previous + piece),
        controller.signal
      )

      setTranslation(data.translation)
      setFromCache(data.fromCache === true)
      setLeftovers(Array.isArray(data.leftovers) ? data.leftovers : [])
      setGlossaryUsed(data.glossaryUsed ?? 0)
      setGlossaryMissing(Array.isArray(data.glossaryMissing) ? data.glossaryMissing : [])
      setNewTerms(Array.isArray(data.newTerms) ? data.newTerms : [])
      setTermsConfirmed(data.termsConfirmed ?? 0)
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
      setQuotaRefresh((n) => n + 1) // ใช้โควตาไปแล้ว (หรือไม่) → อัปเดตป้าย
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
    <div className="mx-auto max-w-3xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-indigo-400">NMT</h1>
        <p className="text-neutral-400">นิยาย มังงะ แปลภาษา</p>
        <p className="mt-1 text-xs text-neutral-500">{message}</p>
        <QuotaBadge refreshKey={quotaRefresh} />
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".txt"
          onChange={handleFileUpload}
          className="text-sm text-neutral-400 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-neutral-700 file:px-3 file:py-1.5 file:text-neutral-200 hover:file:bg-neutral-600"
        />

        <select
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
          className="rounded-md border border-neutral-700 bg-[#1e1e26] px-3 py-1.5 text-neutral-200"
        >
          <option value="novel">นิยาย</option>
          <option value="manga">มังงะ</option>
          <option value="manhwa">มังฮวา</option>
        </select>

        <label className="flex items-center gap-2 text-sm text-neutral-400">
          เรื่อง
          <select
            value={seriesId ?? ''}
            onChange={(e) => setSeriesId(e.target.value ? Number(e.target.value) : null)}
            className="rounded-md border border-neutral-700 bg-[#1e1e26] px-3 py-1.5 text-base text-neutral-200"
          >
            <option value="">ไม่ระบุ (ไม่ใช้ Glossary)</option>
            {seriesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.entryCount} คำ)
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => setShowGlossary(!showGlossary)}
          className="cursor-pointer rounded-md border border-neutral-600 px-3 py-1.5 text-sm text-neutral-300 hover:bg-neutral-700/40"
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
        className="h-56 w-full rounded-lg border border-neutral-700 bg-[#1e1e26] p-3 text-neutral-200 placeholder:text-neutral-500 focus:border-indigo-400 focus:outline-none"
      />

      <div className="mt-4">
        <button
          onClick={handleTranslate}
          disabled={loading || !inputText.trim()}
          className="cursor-pointer rounded-md bg-indigo-500 px-5 py-2 font-medium text-white hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? 'กำลังแปล...' : 'แปล'}
        </button>
        {startedAt !== null && (
          <>
            <span className="ml-3 text-sm text-neutral-400">
              ผ่านไป {((now - startedAt) / 1000).toFixed(1)} วินาที
            </span>
            <button
              type="button"
              onClick={handleCancel}
              className="ml-3 cursor-pointer rounded-md border border-neutral-600 px-3 py-1.5 text-sm text-neutral-300 hover:bg-neutral-700/40"
            >
              ยกเลิก
            </button>
          </>
        )}
      </div>

      {error && <p className="mt-4 text-red-400">{error}</p>}

      {translation && (
        <section className="mt-6">
          {elapsedMs !== null && (
            <p className="mb-2 text-sm text-neutral-400">
              แปลเสร็จใน {(elapsedMs / 1000).toFixed(1)} วินาที
              {fromCache && <span className="ml-1 text-emerald-400">(จากแคช)</span>}
              {usedModel && (
                <span className={`ml-2 ${usedModel.fallback ? 'text-amber-300' : 'text-neutral-500'}`}>
                  · {usedModel.label}
                  {usedModel.fallback && ' (โมเดลสำรอง: ตัวหลักโควตาหมดหรือไม่ว่าง)'}
                </span>
              )}
              {glossaryUsed > 0 && (
                <span className="ml-2 text-indigo-300">
                  · ใช้ Glossary {glossaryUsed} คำ
                  {glossaryMissing.length === 0 && ' ครบทุกคำ'}
                </span>
              )}
              {termsConfirmed > 0 && (
                <span className="ml-2 text-emerald-300">· ยืนยันศัพท์ทดลองอัตโนมัติ {termsConfirmed} คำ</span>
              )}
            </p>
          )}
          {glossaryMissing.length > 0 && (
            <div className="mb-3 rounded-lg border border-orange-500/40 bg-orange-500/10 p-3 text-sm text-orange-200">
              <p className="font-medium">Gemini ไม่ได้ใช้ศัพท์ตาม Glossary {glossaryMissing.length} คำ</p>
              <ul className="mt-1 list-inside list-disc text-orange-100/90">
                {glossaryMissing.map((item) => (
                  <li key={item.source}>
                    <span className="font-mono">{item.source}</span> → ควรเป็น “{item.target}”
                  </li>
                ))}
              </ul>
            </div>
          )}
          {leftovers.length > 0 && (
            <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
              <p className="font-medium">พบคำที่อาจยังไม่ได้แปล {leftovers.length} คำ (ตรวจดูก่อนอ่านต่อ)</p>
              <ul className="mt-1 list-inside list-disc text-amber-100/90">
                {leftovers.map((item) => (
                  <li key={`${item.type}-${item.text}`}>
                    <span className="font-mono">{item.text}</span>
                    <span className="text-amber-200/70">
                      {' '}({item.type}, บรรทัด {item.line}
                      {item.count > 1 && `, ${item.count} ครั้ง`})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {newTerms.length > 0 && (
            <div className="mb-3 rounded-lg border border-indigo-500/40 bg-indigo-500/10 p-3 text-sm text-indigo-100">
              <p className="font-medium">
                จดศัพท์ใหม่ให้ {newTerms.length} คำ ตอนต่อไปของเรื่องนี้จะใช้คำเหล่านี้เสมอ
              </p>
              <ul className="mt-1 space-y-0.5">
                {newTerms.map((term) => (
                  <li key={term.id} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-mono text-indigo-200">{term.source}</span>→
                    <span className="text-white">{term.target}</span>
                    {term.note && <span className="text-xs text-indigo-200/70">({term.note})</span>}
                    <button
                      type="button"
                      onClick={() => handleRemoveNewTerm(term)}
                      className="cursor-pointer text-xs text-red-300 hover:underline"
                    >
                      ไม่เอาคำนี้
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-indigo-200/70">อยากเปลี่ยนคำแปล แก้ได้ที่ "จัดการ Glossary"</p>
            </div>
          )}
          {!loading && seriesId === null && (
            <p className="mb-3 text-xs text-neutral-500">
              เคล็ดลับ: เลือกหรือสร้าง "เรื่อง" ก่อนแปล ระบบจะจำชื่อตัวละครและศัพท์ให้ตรงกันทุกตอนโดยอัตโนมัติ
            </p>
          )}
          <p className="whitespace-pre-line rounded-lg border border-neutral-700 bg-[#1e1e26] p-4 leading-relaxed">
            {translation}
          </p>
          {!loading && (
            <button
              onClick={handleExport}
              className="mt-3 cursor-pointer rounded-md border border-indigo-400 px-4 py-2 text-indigo-300 hover:bg-indigo-500/10"
            >
              ดาวน์โหลดคำแปล (.txt)
            </button>
          )}
        </section>
      )}
    </div>
  )
}

export default App