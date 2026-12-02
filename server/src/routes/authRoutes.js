// บัญชีของฉัน + บัตรเชิญ + หน้าแอดมิน (เฟส 4.4)
// แอดมินเห็นรายชื่อ สถานะ และจำนวนการใช้เท่านั้น ไม่เห็นเนื้อหาเรื่องและคีย์ของใคร
const express = require('express');
const users = require('../db/userRepo');
const { authEnabled } = require('../services/auth');
const { requireAdmin } = require('../middleware/requireUser');

const router = express.Router();
const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const sendError = (res, error) => {
  if (!(error instanceof users.UserError)) throw error;
  return res.status(error.status).json({ error: error.message, code: error.code });
};
const publicUser = (user) => user && { id: user.id, email: user.email, name: user.name, role: user.role, status: user.status };

// ฉันคือใคร · member = null แปลว่า login แล้วแต่ยังไม่ได้ใช้บัตรเชิญ
router.get('/me', (req, res) => {
  res.json({ auth: authEnabled(), user: publicUser(req.user), email: req.identity?.email ?? req.user?.email ?? null });
});

router.post('/auth/redeem', async (req, res) => {
  if (!req.identity) return res.status(400).json({ error: 'ไม่ต้องใช้บัตรเชิญในเครื่อง' });
  try {
    return res.json({ user: publicUser(await users.redeemInvite(req.identity, req.body?.code)) });
  } catch (error) {
    return sendError(res, error);
  }
});

router.use('/admin', requireAdmin);

router.get('/admin/summary', async (req, res) => res.json(await users.seats()));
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
    return res.json(publicUser(await users.setStatus(String(req.params.id), req.body?.status)));
  } catch (error) {
    return sendError(res, error);
  }
});

module.exports = router;
