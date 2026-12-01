// สรุปโควตาของทุกโมเดล (สำหรับป้ายโควตาในหน้าเว็บ) — อ่านจากสมุดบันทึกคำขอของเราเอง
// ตัวเลขอาจต่างจาก AI Studio เล็กน้อย ถ้ามีการเรียก Gemini จากที่อื่นด้วย key เดียวกัน (เช่น สคริปต์ทดสอบเก่า)
const usageRepo = require('../db/usageRepo');
const { MODELS, getModelChain } = require('../config/models');
const { quotaDay, nextQuotaReset } = require('../utils/quotaDay');

async function quotaSnapshot(now = Date.now()) {
  const chainIds = getModelChain().map((m) => m.id);
  const ids = [...chainIds, ...Object.keys(MODELS).filter((id) => !chainIds.includes(id))];
  const models = [];
  for (const id of ids) {
    const config = MODELS[id];
    const used = await usageRepo.countToday(id, now);
    const until = await usageRepo.exhaustedUntil(id);
    const blockedUntil = until && until > now ? until : null;
    models.push({
      id,
      label: config.label,
      tier: config.tier,
      inChain: chainIds.includes(id),
      order: chainIds.indexOf(id), // -1 = ไม่ได้อยู่ในลำดับใช้งาน
      used,
      limit: config.rpd,
      remaining: blockedUntil ? 0 : Math.max(0, config.rpd - used),
      blockedUntil,
      // เพิ่งตอบว่าคนใช้เยอะ/ไม่ตอบ → ระบบพักไว้ชั่วคราว (ไม่ใช่โควตาหมด)
      busyUntil: require('./geminiTranslate').busyUntilOf(id, now),
    });
  }
  const active = models.filter((m) => m.inChain);
  const sum = (list, key) => list.reduce((total, m) => total + m[key], 0);
  const quality = active.filter((m) => m.tier === 'quality');
  const lite = active.filter((m) => m.tier === 'lite');
  return {
    quotaDay: quotaDay(now),
    resetAt: nextQuotaReset(now),
    remainingInChain: sum(active, 'remaining'),
    limitInChain: sum(active, 'limit'),
    // แยกโมเดลแปลดี กับรุ่นเบา (โควตาเยอะแต่คุณภาพรองลงมา) ให้ป้ายแสดงแยกกัน
    remainingQuality: sum(quality, 'remaining'),
    limitQuality: sum(quality, 'limit'),
    remainingLite: sum(lite, 'remaining'),
    models,
  };
}

module.exports = { quotaSnapshot };
