// ระบบล็อกอิน (เฟส 4.4) ผ่าน Supabase Auth
// - เปิดเมื่อตั้ง VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY (ค่าสาธารณะ ใส่ในหน้าเว็บได้)
// - ไม่ตั้ง (ในเครื่อง) = ไม่มี login ใช้งานเหมือนเดิม และไม่โหลดโค้ด Supabase เลย
// - ใช้แบบ PKCE: ลิงก์ในอีเมล/Google กลับมาเป็น ?code= ไม่ชนกับ router ที่ใช้ # ของเรา
//   ข้อจำกัด: ลิงก์ยืนยันอีเมล/ลืมรหัส ต้องเปิดในเบราว์เซอร์เดียวกับที่กดส่ง
const URL_ = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY

export const authEnabled = Boolean(URL_ && KEY)

let clientPromise = null
export function supabase() {
  if (!authEnabled) return Promise.resolve(null)
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL_, KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  )
  return clientPromise
}

// บัตรผ่านล่าสุด (อ่านแบบไม่รอ ใช้ตอนปิดหน้า เช่นบันทึกตำแหน่งที่อ่าน)
let token = null
export const currentToken = () => token
export const rememberToken = (value) => {
  token = value ?? null
}

// บัตรผ่านที่ยังไม่หมดอายุ (Supabase ต่ออายุให้เองถ้าใกล้หมด)
export async function accessToken() {
  const client = await supabase()
  if (!client) return null
  const { data } = await client.auth.getSession()
  rememberToken(data.session?.access_token)
  return token
}

// ที่อยู่ให้ลิงก์ในอีเมล/Google ส่งกลับมา (ต้องอยู่ใน Redirect URLs ของ Supabase)
export const siteUrl = () => `${window.location.origin}${window.location.pathname}`

// บัตรเชิญที่เปิดลิงก์มาแต่ยังไม่ได้ใช้ (รอสมัคร/ยืนยันอีเมลก่อน)
const PENDING = 'nmt.pendingInvite'
export function pendingInvite() {
  try {
    return localStorage.getItem(PENDING)
  } catch {
    return null
  }
}
export function setPendingInvite(code) {
  try {
    if (code) localStorage.setItem(PENDING, code)
    else localStorage.removeItem(PENDING)
  } catch {
    // เก็บไม่ได้ (โหมดส่วนตัว) ก็กรอกรหัสเองได้
  }
}

// รหัสบัตรจากสิ่งที่วาง (ทั้งลิงก์หรือแค่รหัส)
export function inviteCodeOf(text) {
  const value = String(text || '').trim()
  const match = /[?&]invite=([A-Za-z0-9_-]+)/.exec(value)
  return match ? match[1] : value
}

// ลิงก์จากอีเมล/Google ที่ล้มเหลว (หมดอายุ ใช้ไปแล้ว ถูกปฏิเสธ) Supabase ส่ง error กลับมาใน ?… หรือ #…
// → ข้อความไทย แล้วล้างออกจากที่อยู่ (กัน router ของเราอ่าน #error=… เป็นหน้าที่ไม่มี)
export function takeUrlError() {
  const search = new URLSearchParams(window.location.search)
  const hash = window.location.hash.replace(/^#\/?/, '')
  const fromHash = /(^|&)(error|error_description|error_code)=/.test(hash) ? new URLSearchParams(hash) : null
  const params = search.has('error') || search.has('error_description') ? search : fromHash
  if (!params) return null
  const code = params.get('error_code') || params.get('error') || ''
  const description = params.get('error_description') || ''
  window.history.replaceState(window.history.state, '', `${window.location.pathname}#/`)
  if (/otp_expired|expired/i.test(code + description)) return 'ลิงก์ในอีเมลหมดอายุหรือถูกใช้ไปแล้ว ขอลิงก์ใหม่อีกครั้ง'
  if (/access_denied/i.test(code)) return 'ยกเลิกหรือไม่อนุญาตการเข้าสู่ระบบ ลองใหม่อีกครั้ง'
  return authMessage(description || code)
}

// ข้อความ error ของ Supabase → ภาษาไทย
export function authMessage(error) {
  const text = String(error?.message || error || '')
  if (/invalid login credentials/i.test(text)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
  if (/email not confirmed/i.test(text)) return 'ยังไม่ได้ยืนยันอีเมล เปิดลิงก์ในอีเมลก่อน (ดูในจดหมายขยะด้วย)'
  if (/password should be at least|weak password/i.test(text)) return 'รหัสผ่านสั้นหรือเดาง่ายเกินไป ใช้อย่างน้อย 8 ตัว ผสมตัวอักษรและตัวเลข'
  if (/rate limit|too many|security purposes/i.test(text) || error?.status === 429) return 'ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่'
  if (/same.*password|different from the old/i.test(text)) return 'รหัสใหม่ต้องไม่ซ้ำรหัสเดิม'
  if (/unable to validate email|invalid.*email/i.test(text)) return 'รูปแบบอีเมลไม่ถูกต้อง'
  if (/fetch|network/i.test(text)) return 'เชื่อมต่อระบบล็อกอินไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'
  return text || 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง'
}

// ออกจากระบบ: ล้างค่าที่จำในเครื่องนี้ (เหลือแค่ธีมและการตั้งค่าการอ่าน) แล้วโหลดหน้าใหม่ (ล้างร่างในหน้า)
const KEEP = new Set(['nmt.appTheme', 'nmt.reader', PENDING]) // บัตรเชิญที่ยังไม่ได้ใช้: กด "ใช้บัญชีอื่น" แล้วยังใช้ต่อได้
export async function signOut() {
  const client = await supabase()
  // ออกเฉพาะเครื่องนี้ (ค่าเริ่มต้นของ Supabase ออกทุกเครื่อง: ออกในคอมแล้วมือถือหลุดด้วย)
  await client?.auth.signOut({ scope: 'local' }).catch(() => {})
  rememberToken(null)
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('nmt.') && !KEEP.has(key)) localStorage.removeItem(key)
    sessionStorage.clear()
  } catch {
    // ล้างไม่ได้ก็ยังออกจากระบบแล้ว
  }
  window.location.replace(`${siteUrl()}#/`)
  window.location.reload()
}
