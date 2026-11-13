import { useState, useEffect } from 'react'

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
  // เวลาเริ่มแปล (null = ไม่ได้แปลอยู่) กับเวลาปัจจุบัน ใช้ทำนาฬิกานับขึ้นระหว่างรอ
  const [startedAt, setStartedAt] = useState(null)
  const [now, setNow] = useState(0)

  // ระหว่างแปล อัปเดต now ทุก 0.1 วินาที แล้วหยุดเมื่อแปลเสร็จ (cleanup)
  useEffect(() => {
    if (startedAt === null) return
    const timerId = setInterval(() => setNow(performance.now()), 100)
    return () => clearInterval(timerId)
  }, [startedAt])

  useEffect(() => {
    fetch('http://localhost:5000/api/hello')
      .then((response) => response.json())
      .then((data) => setMessage(data.message))
      .catch((error) => {
        console.error('เชื่อมต่อ server ไม่ได้:', error)
        setMessage('เชื่อมต่อ server ไม่ได้')
      })
  }, [])

  const handleTranslate = async () => {
    const start = performance.now()
    setLoading(true)
    setError('')
    // ล้างผลรอบก่อนทันที ไม่ให้คำแปลเก่าและปุ่ม Export ค้างระหว่างรอ
    setTranslation('')
    setElapsedMs(null)
    setFromCache(false)
    setLeftovers([])
    setStartedAt(start)
    setNow(start)

    try {
      const response = await fetch('http://localhost:5000/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: inputText, profile }),
      })
      const data = await response.json()

      if (!response.ok) {
        setError(data.error || 'เกิดข้อผิดพลาดในการแปล')
        setTranslation('')
        return
      }

      setTranslation(data.translation)
      setFromCache(data.fromCache === true)
      setLeftovers(Array.isArray(data.leftovers) ? data.leftovers : [])
      setElapsedMs(performance.now() - start)
    } catch (error) {
      console.error('แปลไม่สำเร็จ:', error)
      setError('เกิดข้อผิดพลาดในการแปล')
      setTranslation('')
    } finally {
      setLoading(false)
      setStartedAt(null)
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
      </div>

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
          <span className="ml-3 text-sm text-neutral-400">
            ผ่านไป {((now - startedAt) / 1000).toFixed(1)} วินาที
          </span>
        )}
      </div>

      {error && <p className="mt-4 text-red-400">{error}</p>}

      {translation && (
        <section className="mt-6">
          {elapsedMs !== null && (
            <p className="mb-2 text-sm text-neutral-400">
              แปลเสร็จใน {(elapsedMs / 1000).toFixed(1)} วินาที
              {fromCache && <span className="ml-1 text-emerald-400">(จากแคช)</span>}
            </p>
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
          <p className="whitespace-pre-line rounded-lg border border-neutral-700 bg-[#1e1e26] p-4 leading-relaxed">
            {translation}
          </p>
          <button
            onClick={handleExport}
            className="mt-3 cursor-pointer rounded-md border border-indigo-400 px-4 py-2 text-indigo-300 hover:bg-indigo-500/10"
          >
            ดาวน์โหลดคำแปล (.txt)
          </button>
        </section>
      )}
    </div>
  )
}

export default App