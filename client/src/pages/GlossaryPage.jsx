import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { apiRequest } from '../api'
import GlossaryPanel from '../GlossaryPanel'
import { Notice, Spinner } from '../components/ui'
import { navigate } from '../lib/router'

// 09 ตารางศัพท์ของเรื่อง (ใช้แผง Glossary เดิมจากเฟส 1 · ค้น-แทนที่ทุกตอนอยู่ในเฟส 2b)
function GlossaryPage({ seriesId }) {
  const [seriesList, setSeriesList] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(
    () => apiRequest('/series').then(setSeriesList, (err) => setError(err.message)),
    []
  )

  useEffect(() => {
    let cancelled = false
    apiRequest('/series').then(
      (list) => !cancelled && setSeriesList(list),
      (err) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <Notice type="error">{error}</Notice>
  if (!seriesList) return <Spinner />
  const series = seriesList.find((s) => s.id === seriesId) ?? null

  return (
    <div className="space-y-4">
      <a href={`#/s/${seriesId}`} className="inline-flex min-h-11 items-center gap-1 text-text-muted hover:text-text">
        <ArrowLeft size={18} aria-hidden="true" /> {series?.name ?? 'กลับ'}
      </a>
      <h1 className="text-xl font-semibold">ศัพท์ของเรื่อง</h1>
      <GlossaryPanel
        seriesList={seriesList}
        series={series}
        onChanged={load}
        onSelectSeries={(id) => navigate(`/s/${id}/glossary`)}
      />
    </div>
  )
}

export default GlossaryPage
