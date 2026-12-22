export const MAX_PASTE = 40
export const BATCH = 5

export function parseLinks(text) {
  const urls = [...new Set(String(text ?? '').split(/\s+/).map((u) => u.trim()).filter(Boolean))]
  return { urls, tooMany: urls.length > MAX_PASTE }
}

// fetchBatch(urls) → [{ url, text } | { url, error }] · previous = ผลรอบก่อน (ลิงก์ที่ได้ข้อความแล้วไม่ดึงซ้ำ)
// คืน { results (เรียงตามที่วาง), error ('' = ครบ) } · onProgress(จำนวนที่ดึงเสร็จ, ทั้งหมด)
export async function fetchInBatches(urls, { fetchBatch, previous = [], onProgress = () => {} }) {
  const byUrl = new Map(previous.filter((r) => r.text && urls.includes(r.url)).map((r) => [r.url, r]))
  const todo = urls.filter((u) => !byUrl.has(u))
  let error = ''
  for (let i = 0; i < todo.length; i += BATCH) {
    try {
      for (const r of await fetchBatch(todo.slice(i, i + BATCH))) byUrl.set(r.url, r)
    } catch (err) {
      error = err?.message || 'ดึงจากลิงก์ไม่สำเร็จ'
      break
    }
    onProgress(Math.min(i + BATCH, todo.length), todo.length)
  }
  return { results: urls.filter((u) => byUrl.has(u)).map((u) => byUrl.get(u)), error }
}
