import { lazy, Suspense, useEffect } from 'react'
import { Languages } from 'lucide-react'
import TopBar, { BottomNav } from './components/TopBar'
import { Button, Spinner } from './components/ui'
import { useRoute } from './lib/router'
import { useAppTheme, useMode, useReaderSettings } from './lib/prefs'
import Library from './pages/Library'
import SeriesPage from './pages/SeriesPage'
import Reader, { ReaderByNumber } from './pages/Reader'
import WakeBanner from './components/WakeBanner'
import RefineNotice from './components/RefineNotice'
import { AccountError, AccountLoading, ChangePassword, NeedsInvite, SetPassword, SignIn, Suspended } from './pages/Account'
import { TermsGate, TermsPage } from './pages/Terms'
import MyAccount, { DeletingBanner } from './pages/MyAccount'
import { AccountContext, useAccount } from './lib/useAccount'
import { inviteCodeOf, setPendingInvite } from './lib/auth'
import { navigate } from './lib/router'

// หน้าโหมดนักแปลและหน้าที่ใช้น้อย โหลดตอนเปิดหน้านั้น (ก้อน JS แรกเล็กลง นักอ่านเปิดเร็วขึ้น · ตรวจก่อน 4.8)
// ห้องสมุด / หน้าเรื่อง / ห้องอ่าน อยู่ก้อนแรกตามเดิม
const NewSeries = lazy(() => import('./pages/NewSeries'))
const AddChapters = lazy(() => import('./pages/AddChapters'))
const GlossaryPage = lazy(() => import('./pages/GlossaryPage'))
const StylePage = lazy(() => import('./pages/StylePage'))
const TranslatePage = lazy(() => import('./pages/TranslatePage'))
const Desk = lazy(() => import('./pages/Desk'))
const Characters = lazy(() => import('./pages/Characters'))
const Admin = lazy(() => import('./pages/Admin'))
const KeySettings = lazy(() => import('./pages/KeySettings'))
const Settings = lazy(() => import('./pages/Settings'))

// หน้าที่มีเฉพาะในโหมดนักแปล
const TRANSLATOR_ONLY = new Set(['newSeries', 'addChapters', 'glossary', 'characters', 'translate', 'desk'])

function App({ account }) {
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

  // ลิงก์บัตรเชิญ (#/join?invite=…): จำบัตรไว้ แล้วกลับหน้าแรก (ใช้บัตรหลัง login)
  const joining = route.name === 'join'
  if (joining) setPendingInvite(inviteCodeOf(`?invite=${route.query.get('invite') ?? ''}`) || null)
  useEffect(() => {
    if (joining) {
      navigate('/', { replace: true })
      account.recheck?.()
    }
  }, [joining, account])

  // ข้อตกลงอ่านได้ทุกคน ไม่ต้องล็อกอิน (ลิงก์จากหน้าเข้าสู่ระบบ / หน้าติ๊กยืนยัน)
  if (route.name === 'terms') return <TermsPage />
  // ยังเข้าใช้ไม่ได้ → หน้าก่อนเข้าใช้ (เว็บที่มีระบบล็อกอินเท่านั้น)
  if (account.status === 'loading' || joining) return <AccountLoading />
  if (account.status === 'signedOut') return <SignIn message={account.message} />
  if (account.status === 'recovery') return <SetPassword onDone={account.finishRecovery} />
  if (account.status === 'needsInvite') return <NeedsInvite email={account.email} onJoined={account.recheck} />
  if (account.status === 'suspended') return <Suspended email={account.email} />
  if (account.status === 'terms') return <TermsGate email={account.email} updated={account.updated} onAccepted={account.recheck} />
  if (account.status === 'error') return <AccountError message={account.message} onRetry={account.recheck} />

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
  else if (route.name === 'admin' && account.user?.role === 'admin') page = <Admin />
  else if (route.name === 'password' && account.auth) page = <ChangePassword />
  else if (route.name === 'keys') page = <KeySettings />
  else if (route.name === 'account') page = <MyAccount />
  else if (route.name === 'settings') page = <Settings />
  else if (route.name === 'desk') {
    // โต๊ะนักแปลใช้เต็มความกว้างจอ (3 คอลัมน์) ไม่จำกัด max-w เหมือนหน้าอื่น
    return (
      <>
        <TopBar />
        <DeletingBanner />
        <main>
          <Suspense fallback={<Spinner />}>
            <Desk key={route.id} seriesId={route.id} route={route} />
          </Suspense>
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
      <DeletingBanner />
      <main className="mx-auto max-w-6xl px-4 pt-4 pb-28 sm:pb-20">
        <Suspense fallback={<Spinner />}>{page}</Suspense>
      </main>
      <BottomNav />
    </>
  )
}

// ตรวจบัญชีครั้งเดียวที่ราก ส่งให้ทุกหน้าผ่าน context · แถบ "กำลังปลุก server" อยู่ทุกหน้า
function Root() {
  const account = useAccount()
  return (
    <AccountContext.Provider value={account}>
      <App account={account} />
      <WakeBanner />
      <RefineNotice />
    </AccountContext.Provider>
  )
}

export default Root
