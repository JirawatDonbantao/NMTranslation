// หัวหน้าในเรื่อง: ปกเล็ก + ลิงก์กลับหน้าเรื่อง + ชื่อหน้า + ปุ่มหลักของหน้า (ชื่อแท็บเบราว์เซอร์ตามหน้า)
import { ArrowLeft } from 'lucide-react'
import { Cover } from './ui'

function PageHead({ series, title, children }) {
  return (
    <header className="flex flex-wrap items-end gap-x-2 gap-y-2 sm:gap-x-3">
      <title>{`${title} · ${series.name} · NMT`}</title>
      <Cover series={series} className="w-11 text-sm" />
      <div className="min-w-0 flex-1 basis-24">
        <a href={`#/s/${series.id}`} className="inline-flex min-h-11 max-w-full items-center gap-1 text-sm text-text-muted hover:text-text sm:min-h-8">
          <ArrowLeft size={16} className="shrink-0" aria-hidden="true" /> <span className="truncate">{series.name}</span>
        </a>
        <h1 className="font-reading text-2xl leading-tight font-semibold">{title}</h1>
      </div>
      {children && <div className="flex items-center gap-1 sm:gap-2">{children}</div>}
    </header>
  )
}

export default PageHead
