// ค่าที่จำไว้ในเครื่อง (ต่อเครื่อง ไม่ขึ้น server): โหมด, ธีม, ตั้งค่าการอ่าน
import { useCallback, useSyncExternalStore } from 'react'

const listeners = new Set()
const cache = new Map()

function read(key, fallback) {
  if (cache.has(key)) return cache.get(key)
  let value = fallback
  try {
    const raw = localStorage.getItem(`nmt.${key}`)
    if (raw !== null) value = JSON.parse(raw)
  } catch {
    // โหมดส่วนตัว/ปิด storage → ใช้ค่าเริ่มต้น
  }
  cache.set(key, value)
  return value
}

function write(key, value) {
  cache.set(key, value)
  try {
    localStorage.setItem(`nmt.${key}`, JSON.stringify(value))
  } catch {
    // เก็บไม่ได้ก็ใช้ได้ต่อจนปิดหน้า
  }
  listeners.forEach((listener) => listener())
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePref(key, fallback) {
  const value = useSyncExternalStore(subscribe, () => read(key, fallback))
  const set = useCallback(
    (next) => write(key, typeof next === 'function' ? next(read(key, fallback)) : next),
    [key, fallback]
  )
  return [value, set]
}

export const DEFAULT_READER = {
  theme: 'paper', // light | paper | dark
  weight: 'light', // light (300) | normal (400) ความหนาตัวอักษร
  font: 'sarabun', // id ใน lib/readingFonts.js
  size: 19, // 15–26
  lineHeight: 1.8, // 1.4–3.0 ทีละ 0.1 (ค่าเก่าที่ผู้ใช้เก็บไว้ เช่น 1.85 ยังใช้ได้) · ไทยมีสระ/วรรณยุกต์ซ้อน ต้องห่างกว่าอังกฤษ
  paragraph: 'web', // web = เว้นบรรทัด · book = ย่อหน้าเข้า ชิดกัน
  width: 'medium', // narrow | medium | wide (คอมเท่านั้น)
  showSource: false,
  autoHide: true, // เลื่อนลง = ซ่อนแถบบน (เลื่อนขึ้นหรือกด Tab = กลับมา)
}

export const useMode = () => usePref('mode', 'reader') // reader | translator
export const useAppTheme = () => usePref('appTheme', 'light') // light | dark
// โต๊ะนักแปล: กาง/พับแผงซ้าย-ขวา (null = ตามความกว้างจอ: ขวากางเมื่อจอ ≥ 1280px)
const DEFAULT_DESK = { left: true, right: null }
export const useDeskPanels = () => usePref('deskPanels', DEFAULT_DESK)
export function useReaderSettings() {
  const [stored, set] = usePref('reader', DEFAULT_READER)
  return [{ ...DEFAULT_READER, ...stored }, set]
}
