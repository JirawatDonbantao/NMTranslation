// router เล็กๆ ใช้ hash (#/s/3) — ปุ่มย้อนกลับบนมือถือใช้ได้ ไม่ต้องตั้งค่า server
import { useSyncExternalStore } from 'react'

const ROUTES = [
  ['library', /^\/?$/],
  ['newSeries', /^\/new$/],
  ['series', /^\/s\/(\d+)$/],
  ['addChapters', /^\/s\/(\d+)\/add$/],
  ['glossary', /^\/s\/(\d+)\/glossary$/],
  ['desk', /^\/s\/(\d+)\/desk$/],
  ['reader', /^\/read\/(\d+)$/],
  ['translate', /^\/translate$/],
]

const subscribe = (callback) => {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}
const getHash = () => window.location.hash

export function parseRoute(hash) {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  for (const [name, pattern] of ROUTES) {
    const match = path.match(pattern)
    if (match) return { name, id: match[1] ? Number(match[1]) : null, query: new URLSearchParams(query) }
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
