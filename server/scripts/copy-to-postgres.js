// ย้ายข้อมูลจาก SQLite ในเครื่องขึ้น Postgres (Supabase) · เฟส 4.3e
// ใช้: node scripts/copy-to-postgres.js                      → ดูก่อน (ไม่เขียนอะไร)
//      node scripts/copy-to-postgres.js --apply --owner <id ผู้ใช้ Supabase> --email <อีเมล>
// ที่อยู่ปลายทาง: SUPABASE_DATABASE_URL ใน server/.env (อย่าใช้ชื่อ DATABASE_URL ไม่งั้น server ในเครื่องจะสลับไปใช้ Supabase)
// ต้นทาง: translation_memory.db (หรือ --source <ไฟล์>) เปิดแบบอ่านอย่างเดียว ไม่แตะ
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const path = require('node:path');
const Database = require('better-sqlite3');
const { Client } = require('pg');
const { pgConfig } = require('../src/db/pgConfig');
const { copyToPostgres } = require('../src/db/copyToPostgres');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const apply = process.argv.includes('--apply');

(async () => {
  const url = arg('target') ?? process.env.SUPABASE_DATABASE_URL;
  if (!url) throw new Error('ไม่พบ SUPABASE_DATABASE_URL ใน server/.env');
  const owner = arg('owner') ?? 'local';
  if (apply && owner === 'local') throw new Error('ย้ายจริงต้องระบุ --owner <id ผู้ใช้ของเจ้าของข้อมูลใน Supabase> (ดูได้หลังสมัครใน 4.4)');
  const sourcePath = arg('source') ?? path.join(__dirname, '../translation_memory.db');
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const client = new Client(pgConfig(url));
  await client.connect();
  try {
    console.log(`ต้นทาง: ${sourcePath} (อ่านอย่างเดียว)`);
    console.log(apply ? `ย้ายจริง เจ้าของ = ${owner}` : 'ดูก่อน (ยังไม่เขียนอะไร) · ย้ายจริงใส่ --apply --owner <id>');
    const result = await copyToPostgres({ source, target: client, owner, ownerEmail: arg('email') ?? null, dryRun: !apply, log: (m) => console.log(`  ${m}`) });
    for (const t of result.tables) console.log(`  ${t.name.padEnd(20)} ${String(t.rows).padStart(6)} แถว  ${(t.bytes / 1e6).toFixed(2)} MB`);
    const total = result.tables.reduce((n, t) => n + t.bytes, 0);
    console.log(`รวมประมาณ ${(total / 1e6).toFixed(1)} MB (แผนฟรี Supabase 500 MB)`);
    if (!apply) return;
    if (result.verified) console.log('✅ ย้ายแล้ว อ่านกลับมาเทียบตรงทุกแถวทุกตาราง');
    else {
      console.log('❌ เทียบแล้วไม่ตรง:');
      for (const p of result.problems) console.log(`  - ${p}`);
      process.exitCode = 1;
    }
  } finally {
    await client.end();
    source.close();
  }
})().catch((error) => {
  console.error(`ย้ายไม่สำเร็จ: ${error.message}`);
  process.exit(1);
});
