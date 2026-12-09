// ตรวจก่อน 4.8 (ต4): ข้อความ error ตอนแปลที่ผู้ใช้เห็น
// - error ที่ไม่รู้จัก (เช่น จากฐานข้อมูล) ห้ามส่งข้อความภายในให้ผู้ใช้ · error ภาษาไทยที่ระบบเราตั้งเองยังบอกได้
// - Google ไม่รับคำขอ (400/403): บนเว็บบอกเมนูบัญชี → "คีย์ Gemini" · ในเครื่องบอกไฟล์ .env เหมือนเดิม
process.env.NMT_DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert/strict');
const { toErrorResponse } = require('../src/services/translationService');

test('error ที่ไม่รู้จัก: ไม่ส่งข้อความภายใน (ฐานข้อมูล/ไลบรารี) ให้ผู้ใช้', () => {
  const dbError = Object.assign(new Error('duplicate key value violates unique constraint "chapters_series_id_source_hash_key"'), { code: '23505' });
  const response = toErrorResponse(dbError);
  assert.equal(response.status, 500);
  assert.doesNotMatch(response.error, /duplicate|constraint|chapters_/);
  assert.match(response.error, /แปลไม่สำเร็จ/);
  assert.doesNotMatch(toErrorResponse(new TypeError("Cannot read properties of undefined (reading 'text')")).error, /undefined|reading/);
});

test('error ภาษาไทยที่ระบบตั้งเอง: ยังบอกเหตุผลได้', () => {
  assert.match(toErrorResponse(new Error('ไม่พบตอนนี้แล้ว (ถูกลบระหว่างแปล)')).error, /ถูกลบระหว่างแปล/);
});

test('Google ไม่รับคำขอ: บนเว็บบอกเมนูคีย์ ไม่ใช่ไฟล์ .env · ในเครื่องบอก .env', () => {
  const rejected = Object.assign(new Error('API key not valid'), { status: 400 });
  const before = process.env.SUPABASE_URL;
  try {
    delete process.env.SUPABASE_URL;
    assert.match(toErrorResponse(rejected).error, /\.env/);
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    const web = toErrorResponse(rejected).error;
    assert.doesNotMatch(web, /\.env|GEMINI_API_KEY/);
    assert.match(web, /เมนูบัญชี → “คีย์ Gemini”/);
    assert.match(toErrorResponse(new Error('boom')).error, /แจ้งเรา/, 'บนเว็บชี้ปุ่มแจ้งเรา');
    delete process.env.SUPABASE_URL;
    assert.doesNotMatch(toErrorResponse(new Error('boom')).error, /แจ้งเรา/, 'ในเครื่องไม่มีปุ่มแจ้งเรา');
  } finally {
    if (before === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = before;
  }
});
