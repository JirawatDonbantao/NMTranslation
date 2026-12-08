import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import process from 'node:process'
import fs from 'node:fs'

// หัวความปลอดภัยชุดเดียวกับ Cloudflare (public/_headers บล็อก /*) → ใช้กับ vite preview ด้วย ให้ test เบราว์เซอร์เจอ CSP เหมือนของจริง
// (vite dev ไม่ใส่: ตัวโหลดใหม่อัตโนมัติของ Vite ต้องใช้สคริปต์ฝัง)
function siteHeaders() {
  const headers = {}
  let inAll = false
  for (const line of fs.readFileSync(new URL('./public/_headers', import.meta.url), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      inAll = line.trim() === '/*'
      continue
    }
    const at = line.indexOf(':')
    if (inAll && at > 0) headers[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return headers
}

// host: true = มือถือในวง Wi-Fi เดียวกันเปิดได้ (http://<IP คอม>:5173)
// /api ส่งต่อไป server ที่เครื่องนี้ หน้าเว็บจึงเรียก /api ได้ทั้งจากคอมและมือถือ (API_PORT = ใช้ server ทดสอบพอร์ตอื่น)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.API_PORT || 5000}`, changeOrigin: true },
    },
  },
  preview: {
    headers: siteHeaders(),
  },
})
