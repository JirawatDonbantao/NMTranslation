// สถานะบัญชีของคนที่เปิดเว็บ (เฟส 4.4)
// loading → signedOut (ยังไม่ login) / recovery (มาจากลิงก์ลืมรหัส) / needsInvite (login แล้วแต่ยังไม่มีบัตรเชิญ)
//         / suspended (ถูกระงับ) / terms (ยังไม่ยอมรับข้อตกลงรุ่นล่าสุด · 4.7) / error (server ไม่ตอบ) / ready (ใช้งานได้)
// ในเครื่อง (ไม่มีระบบล็อกอิน) = ready ทันที ผู้ใช้ local แอดมิน
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { apiRequest, forgetCache } from '../api'
import { authEnabled, authMessage, rememberToken, supabase, takeUrlError } from './auth'

const LOCAL = { status: 'ready', user: { id: 'local', role: 'admin', email: null, name: 'ในเครื่อง' }, auth: false }

// ลิงก์ในอีเมลหมดอายุ/ใช้แล้ว ฯลฯ: อ่านครั้งเดียวตอนเปิดเว็บ (ก่อน router อ่าน #error=…)
const URL_ERROR = authEnabled ? takeUrlError() : null

// บัญชีที่ใช้อยู่ ให้ส่วนอื่นอ่านได้ (เมนูบัญชีบนแถบบน)
export const AccountContext = createContext(LOCAL)
export const useCurrentAccount = () => useContext(AccountContext)

export function useAccount() {
  const [state, setState] = useState(authEnabled ? { status: 'loading' } : LOCAL)
  const recovering = useRef(false)
  const urlError = useRef(URL_ERROR)
  const latest = useRef(0) // ตรวจหลายรอบพร้อมกัน → ใช้ผลรอบล่าสุดเท่านั้น

  const check = useCallback(async () => {
    if (!authEnabled) return
    const round = ++latest.current
    const apply = (next) => round === latest.current && setState(next)
    const client = await supabase()
    const { data } = await client.auth.getSession()
    rememberToken(data.session?.access_token)
    if (recovering.current) return apply({ status: 'recovery' })
    if (!data.session) return apply({ status: 'signedOut', message: urlError.current })
    urlError.current = null
    try {
      const me = await apiRequest('/me')
      if (!me.user) apply({ status: 'needsInvite', email: me.email })
      else if (me.user.termsVersion !== me.terms) apply({ status: 'terms', email: me.email, updated: Boolean(me.user.termsVersion) })
      else apply({ status: 'ready', user: me.user, auth: true })
    } catch (error) {
      if (error.code === 'SUSPENDED') apply({ status: 'suspended', email: data.session.user?.email })
      else if (error.status === 401) {
        // server ไม่รับบัตรนี้ (หมดอายุ/ปลอม) → ออกเฉพาะเครื่องนี้แล้วให้ login ใหม่
        await client.auth.signOut({ scope: 'local' }).catch(() => {})
        rememberToken(null)
        apply({ status: 'signedOut', message: error.message })
      } else apply({ status: 'error', message: error.message || authMessage(error) })
    }
  }, [])

  useEffect(() => {
    if (!authEnabled) return undefined
    let unsubscribe = () => {}
    let alive = true
    let userId // บัญชีที่เห็นล่าสุด (undefined = ยังไม่รู้)
    supabase().then((client) => {
      if (!alive) return
      const { data } = client.auth.onAuthStateChange((event, session) => {
        rememberToken(session?.access_token)
        // 4.9: เปลี่ยนบัญชี (เช่น เข้าบัญชีอื่นจากอีกแท็บ) → ล้างหน้าที่จำไว้ ไม่ให้เห็นข้อมูลของบัญชีเดิมแวบหนึ่ง
        const now = session?.user?.id ?? null
        if (userId !== undefined && now !== userId) forgetCache()
        userId = now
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
