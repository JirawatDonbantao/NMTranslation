// สัญลักษณ์ NMT: หนังสือเปิด + สะพานการแปล (docs/NMT-Logo) · สีตามธีม: น้ำเงินหมึกบนพื้นสว่าง ขาวบนพื้นมืด
function Logo({ className = 'size-8' }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path stroke="var(--nmt-logo)" strokeWidth="4.5" d="M8 16.5 C15 12 23 12.5 31 18.2 V49 C23.5 44.8 15 43.5 8 47.5 Z M33 18.2 C41 12.5 49 12 56 16.5 V47.5 C49 43.5 40.5 44.8 33 49 Z" />
      <path stroke="var(--nmt-logo-2)" strokeWidth="2.7" d="M13.5 27.5 H24.5 M39.5 27.5 H50.5" />
      <path stroke="var(--nmt-logo-2)" strokeWidth="3.2" d="M26.5 35 C29.3 31.7 34.7 31.7 37.5 35" />
    </svg>
  )
}

export default Logo
