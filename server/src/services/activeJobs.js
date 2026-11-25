// งาน AI ที่กำลังทำผ่านหน้าเว็บ (ไม่รวมคิว) → ลบเรื่อง/ตอนแล้วหยุดคำขอทันที ไม่เสียโควตาต่อ
const jobs = new Set(); // { seriesId, chapterId, abort }

function track(job) {
  jobs.add(job);
  return () => jobs.delete(job);
}
function stopWhere(match) {
  for (const job of jobs) if (match(job)) job.abort();
}
const stopSeries = (seriesId) => stopWhere((job) => job.seriesId === seriesId);
const stopChapter = (chapterId) => stopWhere((job) => job.chapterId === chapterId);

module.exports = { track, stopSeries, stopChapter };
