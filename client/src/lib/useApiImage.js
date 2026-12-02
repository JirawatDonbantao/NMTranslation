// รูปจาก server (ปก / รูปตัวละคร) เมื่อมีระบบล็อกอิน: <img src> แนบบัตรผ่านไม่ได้
// → ดึงด้วย fetch (มีบัตรผ่าน) แล้วแปลงเป็นลิงก์ในเครื่อง (blob:) · ในเครื่องไม่มี login = ใช้ลิงก์เดิมตรงๆ
// ลิงก์มีเลขรุ่นรูป (?v=) จึงจำผลไว้ได้ตลอดการเปิดหน้า
import { useEffect, useState } from 'react'
import { API_BASE, apiBlob } from '../api'
import { authEnabled } from './auth'

const cache = new Map() // ลิงก์ server → Promise<blob url | null>

function load(url) {
  if (!cache.has(url)) {
    const path = url.startsWith(API_BASE) ? url.slice(API_BASE.length) : url
    cache.set(
      url,
      apiBlob(path)
        .then(({ blob }) => URL.createObjectURL(blob))
        .catch(() => {
          cache.delete(url) // ลองใหม่ครั้งหน้า
          return null
        })
    )
  }
  return cache.get(url)
}

// url ของ server หรือ data: (รูปที่เพิ่งเลือก) หรือ null → ลิงก์ที่ใส่ <img>/background ได้
export function useApiImage(url) {
  const direct = !authEnabled || !url || !url.startsWith(API_BASE)
  const [loaded, setLoaded] = useState({ url: null, src: null })
  useEffect(() => {
    if (direct) return undefined
    let alive = true
    load(url).then((src) => {
      if (alive) setLoaded({ url, src })
    })
    return () => {
      alive = false
    }
  }, [url, direct])
  if (direct) return url
  return loaded.url === url ? loaded.src : null
}
