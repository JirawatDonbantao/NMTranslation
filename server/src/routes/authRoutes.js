// บัญชีของฉัน + บัตรเชิญ + หน้าแอดมิน (เฟส 4.4) · ข้อตกลง ลบบัญชี แจ้งเรา ระงับเรื่อง (เฟส 4.7)
// แอดมินเห็นรายชื่อ สถานะ จำนวนการใช้ และชื่อเรื่องเท่านั้น ไม่เห็นเนื้อหาเรื่องและคีย์ของใคร
const express = require('express');
const users = require('../db/userRepo');
const moderation = require('../db/moderationRepo');
const userKeys = require('../services/userKeys');
const activeJobs = require('../services/activeJobs');
const queueWorker = require('../services/queueWorker');
const { stopAllWork } = require('../services/accountCleanup');
const { authEnabled } = require('../services/auth');
const { TERMS_VERSION } = require('../services/terms');
const { requireAdmin } = require('../middleware/requireUser');

const { isPrivateAddress } = require('../services/linkImport');
const router = express.Router();
const { toId } = require('../utils/errors');
const sendError = (res, error) => {
  if (!(error instanceof users.UserError) && !(error instanceof moderation.ModerationError)) throw error;
  return res.status(error.status).json({ error: error.message, code: error.code });
};
const publicUser = (user) =>
  user && {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    termsVersion: user.termsVersion ?? null,
    deleteAfter: user.deleteAfter ?? null,
  };
const DELETE_CONFIRM = 'ลบบัญชี';

// ฉันคือใคร · member = null แปลว่า login แล้วแต่ยังไม่ได้ใช้บัตรเชิญ · terms = รุ่นข้อตกลงล่าสุด
router.get('/me', (req, res) => {
  res.json({ auth: authEnabled(), user: publicUser(req.user), email: req.identity?.email ?? req.user?.email ?? null, terms: TERMS_VERSION });
});

router.post('/auth/redeem', async (req, res) => {
  if (!req.identity) return res.status(400).json({ error: 'ไม่ต้องใช้บัตรเชิญในเครื่อง' });
  try {
    return res.json({ user: publicUser(await users.redeemInvite(req.identity, req.body?.code)) });
  } catch (error) {
    return sendError(res, error);
  }
});

// ยอมรับข้อตกลง: ต้องเป็นรุ่นล่าสุด (หน้าเว็บเก่าค้างไว้ = ให้โหลดใหม่) และติ๊กอายุ/ประเทศ
router.post('/me/terms', async (req, res) => {
  if (!req.identity) return res.status(400).json({ error: 'ในเครื่องไม่ต้องยอมรับข้อตกลง' });
  const { version, adult, inThailand } = req.body ?? {};
  if (version !== TERMS_VERSION) return res.status(409).json({ error: 'ข้อตกลงมีรุ่นใหม่กว่าที่เปิดอยู่ โหลดหน้าใหม่แล้วอ่านอีกครั้ง', code: 'TERMS_OUTDATED' });
  if (adult !== true || inThailand !== true) return res.status(400).json({ error: 'ต้องยืนยันว่าอายุ 18 ปีขึ้นไปและอยู่ในประเทศไทย', code: 'TERMS_CONFIRM' });
  return res.json({ user: publicUser(await users.acceptTerms(req.user.id, TERMS_VERSION)) });
});

// ชื่อเล่นที่โชว์แทนอีเมล (4.9) · ในเครื่องไม่มีบัญชีให้ตั้ง
router.put('/me/name', async (req, res) => {
  if (!req.identity) return res.status(400).json({ error: 'ในเครื่องไม่ต้องตั้งชื่อเล่น' });
  try {
    return res.json({ user: publicUser(await users.setName(req.user.id, req.body?.name)) });
  } catch (error) {
    return sendError(res, error);
  }
});

// ขอลบบัญชี: คีย์ลบทันที + หยุดงานแปลทั้งหมด · ข้อมูลอื่นลบจริงเมื่อครบ 7 วัน (ยกเลิกได้)
router.post('/me/delete', async (req, res) => {
  if (!req.identity) return res.status(400).json({ error: 'ในเครื่องลบบัญชีไม่ได้' });
  if (req.body?.confirm !== DELETE_CONFIRM) return res.status(400).json({ error: `พิมพ์คำว่า “${DELETE_CONFIRM}” เพื่อยืนยัน`, code: 'CONFIRM_REQUIRED' });
  try {
    const user = await users.requestDeletion(req.user.id);
    await userKeys.remove(req.user.id);
    await stopAllWork(req.user.id);
    return res.json({ user: publicUser(user) });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/me/delete/cancel', async (req, res) => {
  if (!req.identity) return res.status(400).json({ error: 'ในเครื่องลบบัญชีไม่ได้' });
  return res.json({ user: publicUser(await users.cancelDeletion(req.user.id)) });
});

// แจ้งเรา (ปัญหา / ละเมิด / ติดต่อ / ขอทบทวน) · บัญชีที่ถูกระงับก็ส่งได้
router.post('/feedback', async (req, res) => {
  try {
    return res.status(201).json(await moderation.addFeedback(req.user.id, moderation.cleanFeedback(req.body)));
  } catch (error) {
    return sendError(res, error);
  }
});

router.use('/admin', requireAdmin);

// 4.9 ค1: IP ที่ server เห็น (ใช้นับบัตรไม่ผ่านต่อ IP) · แอดมินเทียบกับ IP จริงของตัวเอง ถ้าไม่ตรง = ตั้ง NMT_TRUST_PROXY ผิด
function networkInfo(req) {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const ip = String(req.ip ?? '').replace(/^::ffff:/, '');
  return { ip, internal: isPrivateAddress(ip), forwardedHops: forwarded.length, trustProxy: req.app.get('trust proxy') };
}
router.get('/admin/summary', async (req, res) => res.json({ ...(await users.seats()), openFeedback: await moderation.openFeedbackCount(), network: networkInfo(req) }));
router.get('/admin/invites', async (req, res) => res.json(await users.listInvites()));
router.post('/admin/invites', async (req, res) => {
  try {
    return res.status(201).json(await users.createInvite(req.user.id, req.body?.label ?? ''));
  } catch (error) {
    return sendError(res, error);
  }
});
router.delete('/admin/invites/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !(await users.revokeInvite(id))) return res.status(404).json({ error: 'ไม่พบบัตรที่ยกเลิกได้ (ใช้แล้ว/ยกเลิกแล้ว)' });
  return res.json({ ok: true });
});
router.get('/admin/users', async (req, res) => res.json(await users.listUsers()));
router.post('/admin/users/:id/status', async (req, res) => {
  try {
    const user = await users.setStatus(String(req.params.id), req.body?.status);
    if (user.status === 'suspended') await stopAllWork(user.id); // ระงับแล้วคิวไม่แปลต่อด้วยคีย์ของเขา
    return res.json(publicUser(user));
  } catch (error) {
    return sendError(res, error);
  }
});

// ข้อความถึงผู้ดูแล
router.get('/admin/feedback', async (req, res) => res.json(await moderation.listFeedback(req.query.state === 'done' ? 'done' : 'open')));
router.post('/admin/feedback/:id/resolve', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !(await moderation.setFeedbackResolved(id, req.body?.resolved !== false))) return res.status(404).json({ error: 'ไม่พบข้อความนี้' });
  return res.json({ ok: true });
});

// ระงับ / ปลดเรื่อง (เห็นแค่ชื่อ เจ้าของ จำนวนตอน)
router.get('/admin/series', async (req, res) => res.json(await moderation.listAllSeries()));
router.post('/admin/series/:id/suspend', async (req, res) => {
  const id = toId(req.params.id);
  try {
    if (!id || !(await moderation.suspendSeries(id, req.body?.reason))) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  } catch (error) {
    return sendError(res, error);
  }
  activeJobs.stopSeries(id);
  await queueWorker.cancel(id);
  return res.json({ ok: true });
});
router.post('/admin/series/:id/unsuspend', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !(await moderation.unsuspendSeries(id))) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json({ ok: true });
});

module.exports = router;
