// โควตารายวันของ Gemini รีเซ็ตตอนเที่ยงคืน "เวลาแปซิฟิก" (ไม่ใช่เที่ยงคืนไทย)
// เวลาไทยจึงรีเซ็ตราว 14:00 (ช่วงเวลาออมแสงของสหรัฐฯ) หรือ 15:00 (ช่วงปกติ)
const QUOTA_TIME_ZONE = 'America/Los_Angeles';

const dateParts = (ms) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: QUOTA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  return Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
};

// "วันโควตา" ของเวลานั้น เช่น '2026-11-14'
function quotaDay(ms = Date.now()) {
  const { year, month, day } = dateParts(ms);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// เวลาที่โควตารอบถัดไปจะรีเซ็ต (ms) — หาเที่ยงคืนแปซิฟิกของวันถัดไป (UTC-7 หรือ UTC-8 แล้วแต่ฤดู)
function nextQuotaReset(ms = Date.now()) {
  const { year, month, day } = dateParts(ms);
  for (const offsetHours of [7, 8]) {
    const candidate = Date.UTC(year, month - 1, day + 1, offsetHours);
    const p = dateParts(candidate);
    if (p.hour === 0 && p.minute === 0) return candidate;
  }
  return Date.UTC(year, month - 1, day + 1, 8); // ไม่ควรมาถึงตรงนี้
}

module.exports = { QUOTA_TIME_ZONE, quotaDay, nextQuotaReset };
