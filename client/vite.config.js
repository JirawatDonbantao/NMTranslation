import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import process from 'node:process'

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
})
