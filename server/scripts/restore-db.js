// กู้ไฟล์สำรอง (จาก backup-db.js) แล้วเทียบทุกแถวทุกช่อง
// ใช้: node scripts/restore-db.js <ไฟล์.json.gz>                      → ลองกู้ลง Postgres จำลองในหน่วยความจำ (PGlite) ไม่แตะฐานจริง
//      node scripts/restore-db.js <ไฟล์> --into <โฟลเดอร์>             → กู้ลง PGlite แบบเก็บเป็นไฟล์ (เปิด server ดูด้วย NMT_DB=pglite NMT_PGLITE_DIR=<โฟลเดอร์>)
//      node scripts/restore-db.js <ไฟล์> --target-env <ชื่อตัวแปร> --apply  → กู้ลง Postgres จริง (ใช้ตอนกู้ภัยเท่านั้น)
//        ปลายทางต้องเป็นฐานใหม่ที่ว่าง: มีข้อมูลอยู่แล้ว = ไม่ทำ (กันทับของจริง) · ไม่พิมพ์ที่อยู่ฐานข้อมูลออกจอ
// ต้องใช้โค้ดรุ่นเดียวกับตอนสำรอง (รุ่นโครงตารางต้องตรง) · PGlite เป็น devDependency = ใช้ในเครื่องเท่านั้น
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const fs = require('node:fs');
const { decodeBackup, restoreBackup } = require('../src/db/backup');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

async function openTarget() {
  const envName = arg('target-env');
  if (envName) {
    if (!process.argv.includes('--apply')) throw new Error('กู้ลงฐานจริงต้องใส่ --apply ด้วย (กันพิมพ์ผิด)');
    const url = process.env[envName];
    if (!url) throw new Error(`ไม่พบ ${envName} ใน server/.env`);
    const { Client } = require('pg');
    const { pgConfig } = require('../src/db/pgConfig');
    const client = new Client(pgConfig(url));
    await client.connect();
    return { db: client, label: `Postgres จริง (${envName})`, close: () => client.end() };
  }
  const { PGlite } = require('@electric-sql/pglite');
  const dir = arg('into');
  const pg = new PGlite(dir || undefined);
  return { db: { query: (sql, params) => pg.query(sql, params) }, label: dir ? `PGlite ไฟล์ ${dir}` : 'PGlite ในหน่วยความจำ (ลองกู้)', close: () => pg.close() };
}

(async () => {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) throw new Error('ใส่ไฟล์สำรอง: node scripts/restore-db.js <ไฟล์.json.gz>');
  const backup = decodeBackup(fs.readFileSync(file));
  console.log(`ไฟล์: ${file}`);
  console.log(`สำรองเมื่อ ${backup.createdAt} · โครงตารางรุ่น ${backup.schemaVersion}`);
  const target = await openTarget();
  const started = Date.now();
  try {
    console.log(`กู้ลง: ${target.label}`);
    const result = await restoreBackup(backup, target.db, { log: (m) => console.log(`  ${m}`) });
    for (const name of result.skipped) console.log(`  ${name}: ไม่มีในไฟล์สำรอง (ผู้ใช้ต้องใส่คีย์ใหม่)`);
    console.log(`ใช้เวลา ${((Date.now() - started) / 1000).toFixed(1)} วิ`);
    if (result.verified) console.log('✅ กู้แล้ว อ่านกลับมาเทียบตรงทุกแถวทุกช่องทุกตาราง');
    else {
      console.log('❌ เทียบแล้วไม่ตรง:');
      for (const p of result.problems) console.log(`  - ${p}`);
      process.exitCode = 1;
    }
  } finally {
    await target.close();
  }
})().catch((error) => {
  console.error(`กู้ไม่สำเร็จ: ${error.message}`);
  process.exit(1);
});
