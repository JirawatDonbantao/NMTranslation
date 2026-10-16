import { useState, useEffect } from 'react'

function App() {
  const [message, setMessage] = useState('กำลังโหลด...')
  const [error, setError] = useState('')
  const [inputText, setInputText] = useState('')
  const [translation, setTranslation] = useState('')
  const [loading, setLoading] = useState(false)
  const [profile, setProfile] = useState('novel')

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
    setLoading(true)
    setError('')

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
    } catch (error) {
      console.error('แปลไม่สำเร็จ:', error)
      setError('เกิดข้อผิดพลาดในการแปล')
      setTranslation('')
    } finally {
      setLoading(false)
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
      </div>

      {error && <p className="mt-4 text-red-400">{error}</p>}

      {translation && (
        <section className="mt-6">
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