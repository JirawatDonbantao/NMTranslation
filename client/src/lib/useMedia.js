import { useCallback, useSyncExternalStore } from 'react'

// จอกว้างตามเงื่อนไขไหม เช่น useMedia('(min-width: 1024px)')
export function useMedia(query) {
  const subscribe = useCallback(
    (fn) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', fn)
      return () => media.removeEventListener('change', fn)
    },
    [query]
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
