import { useState, useEffect } from 'react'
import './App.css'

function App() {
  const [message, setMessage] = useState('กำลังโหลด...')

  useEffect(() => {
    fetch('http://localhost:5000/api/hello')
      .then((response) => response.json())
      .then((data) => setMessage(data.message))
      .catch((error) => {
        console.error('เชื่อมต่อ server ไม่ได้:', error)
        setMessage('เชื่อมต่อ server ไม่ได้')
      })
  }, [])

  return (
    <div>
      <h1>{message}</h1>
    </div>
  )
}

export default App