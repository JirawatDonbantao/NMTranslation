// ตอบแบบทยอยส่งเป็น NDJSON (หนึ่งบรรทัด = หนึ่ง JSON) ใช้ร่วมทุก endpoint ที่ stream คำแปล
//   {"type":"chunk","text":"..."}  คำแปลที่มาเพิ่ม (ยังไม่ผ่าน postprocess)
//   {"type":"restart"}  โมเดลก่อนหน้าถูกบล็อกกลางทาง กำลังเริ่มใหม่กับโมเดลถัดไป → ล้างข้อความที่ขึ้นจอแล้ว
//   {"type":"attempt","model":{id,label},"previous":{label,reason}|null}  เริ่มลองโมเดลนี้ (previous = ตัวก่อนหน้าไม่สำเร็จเพราะ quota/unavailable/blocked/timeout)
//   {"type":"done", ...ผลลัพธ์เต็ม}  จบ ใช้คำแปลในนี้แทนที่ข้อความที่ทยอยมา
//   {"type":"error","status":502,"error":"..."}  ล้มกลางทาง
// run(send, signal) คืนผลลัพธ์ที่จะส่งเป็น event "done" · signal ถูก abort เมื่อผู้ใช้ปิดการเชื่อมต่อ
const activeJobs = require('../services/activeJobs');
const { toErrorResponse } = require('../services/translationService');

// scope = { seriesId, chapterId } ของงานนี้ (ลบเรื่อง/ตอน = หยุดงาน)
async function streamNdjson(res, run, scope = {}) {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();
  const send = (event) => {
    if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };

  // ผู้ใช้กดยกเลิก/ปิดหน้า → การเชื่อมต่อปิดก่อนแปลเสร็จ → หยุดคำขอที่ส่งไป Gemini ด้วย (ไม่ปล่อยให้ทำงานต่อเปล่าๆ)
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  const untrack = activeJobs.track({ ...scope, abort: () => controller.abort() });

  try {
    const result = await run(send, controller.signal);
    send({ type: 'done', ...result });
  } catch (err) {
    if (err.code === 'ABORTED') console.log('⏹️ ผู้ใช้ยกเลิกการแปล');
    else console.error(err);
    send({ type: 'error', ...toErrorResponse(err) });
  } finally {
    untrack();
  }
  return res.end();
}

module.exports = { streamNdjson };
