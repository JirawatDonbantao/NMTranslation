// สถานะบัญชีของคนที่เปิดเว็บ (เฟส 4.4)
// loading → signedOut (ยังไม่ login) / recovery (มาจากลิงก์ลืมรหัส) / needsInvite (login แล้วแต่ยังไม่มีบัตรเชิญ)
//         / suspended (ถูกระงับ) / error (server ไม่ตอบ) / ready (ใช้งานได้)
// ในเครื่อง (ไม่มีระบบล็อกอิน) = ready ทันที ผู้ใช้ local แอดมิน
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { apiRequest } from '../api'
import { authEnabled, authMessage, rememberToken, supabase } from './auth'

const LOCAL = { status: 'ready', user: { id: 'local', role: 'admin', email: null, name: 'ในเครื่อง' }, auth: false }

// บัญชีที่ใช้อยู่ ให้ส่วนอื่นอ่านได้ (เมนูบัญชีบนแถบบน)
export const AccountContext = createContext(LOCAL)
export const useCurrentAccount = () => useContext(AccountContext)

export function useAccount() {
  const [state, setState] = useState(authEnabled ? { status: 'loading' } : LOCAL)
  const recovering = useRef(false)

  const check = useCallback(async () => {
    if (!authEnabled) return
    const client = await supabase()
    const { data } = await client.auth.getSession()
    rememberToken(data.session?.access_token)
    if (recovering.current) return setState({ status: 'recovery' })
    if (!data.session) return setState({ status: 'signedOut' })
    try {
      const me = await apiRequest('/me')
      setState(me.user ? { status: 'ready', user: me.user, auth: true } : { status: 'needsInvite', email: me.email })
    } catch (error) {
      if (error.code === 'SUSPENDED') setState({ status: 'suspended', email: data.session.user?.email })
      else if (error.status === 401) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {})
        rememberToken(null)
        setState({ status: 'signedOut', message: error.message })
      } else setState({ status: 'error', message: error.message || authMessage(error) })
    }
  }, [])

  useEffect(() => {
    if (!authEnabled) return undefined
    let unsubscribe = () => {}
    let alive = true
    supabase().then((client) => {
      if (!alive) return
      const { data } = client.auth.onAuthStateChange((event, session) => {
        rememberToken(session?.access_token)
        if (event === 'PASSWORD_RECOVERY') recovering.current = true
        // ห้ามเรียก Supabase ใน callback นี้ตรงๆ (ค้าง) → เลื่อนไปทำทีหลัง
        if (['PASSWORD_RECOVERY', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) setTimeout(check, 0)
      })
      unsubscribe = () => data.subscription.unsubscribe()
      check()
    })
    window.addEventListener('nmt:account', check)
    return () => {
      alive = false
      unsubscribe()
      window.removeEventListener('nmt:account', check)
    }
  }, [check])

  const finishRecovery = useCallback(() => {
    recovering.current = false
    return check()
  }, [check])

  return { ...state, recheck: check, finishRecovery }
}
