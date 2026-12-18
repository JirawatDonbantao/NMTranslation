import { Library, Settings as SettingsIcon, Zap } from 'lucide-react'
import { useAdminInbox } from './useAdminInbox'
import { useMode } from './prefs'
import { useCurrentAccount } from './useAccount'
import { useRoute } from './router'

// เมนูหลัก (4.9 แบบ ค): ห้องสมุด · แปลด่วน (นักแปล) · ตั้งค่า
// คอม = ลิงก์บนแถบบน · มือถือ = แถบล่าง (BottomNav) · ธีม/บัญชี/คีย์/แจ้งเรา ย้ายไปหน้าตั้งค่า
export function useMainLinks() {
  const [mode] = useMode()
  const route = useRoute()
  const account = useCurrentAccount()
  const inbox = useAdminInbox(account.auth && account.user?.role === 'admin')
  return [
    { href: '#/', label: 'ห้องสมุด', icon: Library, on: route.name === 'library' },
    mode === 'translator' && { href: '#/translate', label: 'แปลด่วน', icon: Zap, on: route.name === 'translate' },
    { href: '#/settings', label: 'ตั้งค่า', icon: SettingsIcon, on: ['settings', 'account', 'keys', 'password', 'admin'].includes(route.name), dot: inbox > 0 },
  ].filter(Boolean)
}
