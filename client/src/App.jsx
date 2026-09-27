import { useState, useEffect } from 'react'
import './App.css'

function App() {
  const [message, setMessage] = useState('กำลังโหลด...')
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

    try {
      const response = await fetch('http://localhost:5000/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: inputText, profile }),
        
      })
      const data = await response.json()

      if (!response.ok) {
        setTranslation(data.error || 'เกิดข้อผิดพลาดในการแปล')
        return
      }

      setTranslation(data.translation)
    } catch (error) {
      console.error('แปลไม่สำเร็จ:', error)
      setTranslation('เกิดข้อผิดพลาดในการแปล')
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
    return (
      
    <div>
      <h1>{message}</h1>

      <input type="file" accept=".txt" onChange={handleFileUpload} />

          <select value={profile} onChange={(e) => setProfile(e.target.value)}>
          <option value="novel">นิยาย</option>
          <option value="manga">มังงะ</option>
          <option value="manhwa">มังฮวา</option>
</select>
      <textarea
        value={inputText}
        onChange={(e) => setInputText(e.target.value)}
        placeholder="พิมพ์ข้อความที่จะแปล..."
      />
      <button onClick={handleTranslate} disabled={loading || !inputText.trim()}>
        {loading ? 'กำลังแปล...' : 'แปล'}
      </button>

      {translation && <p style={{ whiteSpace: 'pre-line' }}>{translation}</p>}
    </div>
  )
}

  
export default App
