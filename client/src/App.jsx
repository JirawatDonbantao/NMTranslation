import { useEffect } from 'react'
import { Languages } from 'lucide-react'
import TopBar from './components/TopBar'
import { Button } from './components/ui'
import { useRoute } from './lib/router'
import { useAppTheme, useMode, useReaderSettings } from './lib/prefs'
import Library from './pages/Library'
import SeriesPage from './pages/SeriesPage'
import NewSeries from './pages/NewSeries'
import AddChapters from './pages/AddChapters'
import Reader, { ReaderByNumber } from './pages/Reader'
import GlossaryPage from './pages/GlossaryPage'
import StylePage from './pages/StylePage'
import TranslatePage from './pages/TranslatePage'
import Desk from './pages/Desk'
import Characters from './pages/Characters'

// หน้าที่มีเฉพาะในโหมดนักแปล
const TRANSLATOR_ONLY = new Set(['newSeries', 'addChapters', 'glossary', 'characters', 'translate', 'desk'])

function App() {
  const route = useRoute()
  const [mode, setMode] = useMode()
  const [appTheme] = useAppTheme()
  const [reader] = useReaderSettings()

  // ห้องอ่านใช้ธีมการอ่าน (มีกระดาษ) หน้าอื่นใช้ธีมแอป (สว่าง/กลางคืน)
  const inReader = route.name === 'reader' || route.name === 'readerByNumber'
  const theme = inReader ? reader.theme : appTheme
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    // แถบบนของมือถือสีเดียวกับพื้นเว็บ
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--nmt-bg').trim()
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  }, [theme])

  // เปลี่ยนหน้า → เลื่อนขึ้นบนสุด (ห้องอ่านจัดการตำแหน่งเอง)
  useEffect(() => {
    if (!inReader) window.scrollTo(0, 0)
  }, [inReader, route.name, route.id])

  if (route.name === 'reader') return <Reader key={route.id} chapterId={route.id} mode={mode} />
  if (route.name === 'readerByNumber') {
    return <ReaderByNumber key={`${route.id}/${route.sub}`} seriesId={route.id} number={route.sub} mode={mode} />
  }

  let page
  if (TRANSLATOR_ONLY.has(route.name) && mode !== 'translator') {
    page = (
      <div className="mx-auto max-w-md py-16 text-center">
        <p className="mb-4 text-text-muted">หน้านี้ใช้ในโหมดนักแปล</p>
        <Button variant="translator" icon={Languages} onClick={() => setMode('translator')}>
          สลับเป็นโหมดนักแปล
        </Button>
      </div>
    )
  } else if (route.name === 'library') page = <Library mode={mode} />
  else if (route.name === 'series') page = <SeriesPage key={route.id} seriesId={route.id} mode={mode} route={route} />
  else if (route.name === 'newSeries') page = <NewSeries />
  else if (route.name === 'addChapters') page = <AddChapters key={route.id} seriesId={route.id} />
  else if (route.name === 'glossary' && route.query.get('view') === 'style') page = <StylePage key={route.id} seriesId={route.id} />
  else if (route.name === 'glossary') page = <GlossaryPage key={`${route.id}/${route.query.get('status')}/${route.query.get('q')}`} seriesId={route.id} route={route} />
  else if (route.name === 'characters') page = <Characters key={`${route.id}/${route.query.get('q')}`} seriesId={route.id} route={route} />
  else if (route.name === 'translate') page = <TranslatePage />
  else if (route.name === 'desk') {
    // โต๊ะนักแปลใช้เต็มความกว้างจอ (3 คอลัมน์) ไม่จำกัด max-w เหมือนหน้าอื่น
    return (
      <>
        <TopBar />
        <main>
          <Desk key={route.id} seriesId={route.id} route={route} />
        </main>
      </>
    )
  }
  else
    page = (
      <p className="py-16 text-center text-text-muted">
        ไม่พบหน้านี้ · <a className="inline-flex min-h-11 items-center text-brand underline" href="#/">กลับห้องสมุด</a>
      </p>
    )

  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-6xl px-4 pt-4 pb-20">{page}</main>
    </>
  )
}

export default App
