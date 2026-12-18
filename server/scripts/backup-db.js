// สำรองฐานข้อมูลบนเว็บ (Supabase) ลงไฟล์ในเครื่อง · อ่านอย่างเดียว ไม่เขียนอะไรในฐานข้อมูล
// ใช้: node scripts/backup-db.js                 → ใช้ NMT_BACKUP_DATABASE_URL ถ้ามี ไม่งั้น NMT_READONLY_DATABASE_URL (server/.env)
//      node scripts/backup-db.js --out <โฟลเดอร์>  → ที่เก็บไฟล์ (ค่าเริ่ม: Content test/สำรองฐานข้อมูล ซึ่งไม่ขึ้น git)
// role อ่านอย่างเดียว (nmt_readonly) มองไม่เห็นตาราง user_keys → ไฟล์จะไม่มีคีย์ Gemini ของผู้ใช้ (กู้แล้วผู้ใช้ใส่คีย์ใหม่)
// เก็บแค่ 4 ไฟล์ล่าสุดในโฟลเดอร์ ไฟล์เก่ากว่านั้นลบเอง (เฉพาะไฟล์ชื่อ nmt-<วันที่-เวลา>.json.gz)
// ไฟล์สำรองมีอีเมลผู้ใช้และเนื้อหานิยาย = ข้อมูลส่วนตัว ห้ามแชร์ ห้ามขึ้น git · ไม่พิมพ์ที่อยู่ฐานข้อมูลออกจอ
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { pgConfig } = require('../src/db/pgConfig');
const { createBackup, encodeBackup, pruneBackups } = require('../src/db/backup');

const KEEP = 4; // เก็บแค่ 4 ไฟล์ล่าสุด (สำรองสัปดาห์ละครั้ง = ย้อนได้ราว 1 เดือน)

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

(async () => {
  const envName = process.env.NMT_BACKUP_DATABASE_URL ? 'NMT_BACKUP_DATABASE_URL' : 'NMT_READONLY_DATABASE_URL';
  const url = process.env[envName];
  if (!url) throw new Error('ไม่พบ NMT_BACKUP_DATABASE_URL หรือ NMT_READONLY_DATABASE_URL ใน server/.env');
  const outDir = path.resolve(arg('out') ?? path.join(__dirname, '../../Content test/สำรองฐานข้อมูล'));
  fs.mkdirSync(outDir, { recursive: true });

  const client = new Client(pgConfig(url));
  await client.connect();
  const started = Date.now();
  let backup;
  try {
    console.log(`อ่านฐานข้อมูลด้วย ${envName} (อ่านอย่างเดียว)…`);
    backup = await createBackup(client);
  } finally {
    await client.end();
  }
  const stamp = backup.createdAt.replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  const file = path.join(outDir, `nmt-${stamp}.json.gz`);
  const data = encodeBackup(backup);
  fs.writeFileSync(file, data, { flag: 'wx' });

  for (const t of backup.tables) console.log(`  ${t.name.padEnd(20)} ${String(t.rows.length).padStart(6)} แถว`);
  for (const name of backup.skipped) console.log(`  ${name.padEnd(20)}  ข้าม (สิทธิ์อ่านไม่พอ)`);
  console.log(`โครงตารางรุ่น ${backup.schemaVersion} · ${(data.length / 1e6).toFixed(1)} MB · ${((Date.now() - started) / 1000).toFixed(1)} วิ`);
  console.log(`✅ บันทึกแล้ว: ${file}`);
  const removed = pruneBackups(outDir, KEEP);
  if (removed.length) console.log(`ลบไฟล์เก่า (เก็บ ${KEEP} ไฟล์ล่าสุด): ${removed.join(', ')}`);
  console.log('ลองกู้: node scripts/restore-db.js "<ไฟล์นี้>"');
})().catch((error) => {
  console.error(`สำรองไม่สำเร็จ: ${error.message}`);
  process.exit(1);
});
