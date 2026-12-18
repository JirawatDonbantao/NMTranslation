// router เล็กๆ ใช้ hash (#/s/3) — ปุ่มย้อนกลับบนมือถือใช้ได้ ไม่ต้องตั้งค่า server
import { useSyncExternalStore } from 'react'

const ROUTES = [
  ['library', /^\/?$/],
  ['newSeries', /^\/new$/],
  ['series', /^\/s\/(\d+)$/],
  ['addChapters', /^\/s\/(\d+)\/add$/],
  ['glossary', /^\/s\/(\d+)\/glossary$/],
  ['characters', /^\/s\/(\d+)\/characters$/],
  ['desk', /^\/s\/(\d+)\/desk$/],
  ['reader', /^\/read\/(\d+)$/],
  ['readerByNumber', /^\/s\/(\d+)\/ch\/(\d+)$/],
  ['translate', /^\/translate$/],
  ['join', /^\/join$/],
  ['admin', /^\/admin$/],
  ['password', /^\/password$/],
  ['keys', /^\/keys$/],
  ['terms', /^\/terms$/],
  ['account', /^\/account$/],
  ['settings', /^\/settings$/],
]

// ลิงก์ห้องอ่านใช้เลขบท (#/s/2/ch/19) ให้ตรงกับชื่อบท · ตอนไม่มีเลขบทใช้ id แบบเดิม (#/read/21)
export function readPath(chapter) {
  if (chapter?.seriesId && chapter.number != null) return `/s/${chapter.seriesId}/ch/${chapter.number}`
  return `/read/${chapter?.id ?? chapter?.chapterId}`
}

const subscribe = (callback) => {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}
const getHash = () => window.location.hash

export function parseRoute(hash) {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  for (const [name, pattern] of ROUTES) {
    const match = path.match(pattern)
    if (match) {
      return {
        name,
        id: match[1] ? Number(match[1]) : null,
        sub: match[2] ? Number(match[2]) : null,
        query: new URLSearchParams(query),
      }
    }
  }
  return { name: 'notFound', id: null, query: new URLSearchParams() }
}

export function useRoute() {
  return parseRoute(useSyncExternalStore(subscribe, getHash))
}

export function navigate(to, { replace = false } = {}) {
  if (replace) window.location.replace(`#${to}`)
  else window.location.hash = to
}

// ย้อนกลับไปหน้าก่อนหน้าในเว็บนี้ ถ้าเปิดหน้านี้ตรงๆ (ไม่มีหน้าก่อนในเว็บ) ไปที่ fallback แทน
let inAppSteps = 0
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => inAppSteps++)
export function goBack(fallback = '/') {
  if (inAppSteps > 0 && window.history.length > 1) window.history.back()
  else navigate(fallback, { replace: true })
}
