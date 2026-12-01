// รัน test ทั้งชุดบน Postgres จำลอง (PGlite) ในเครื่อง ไม่ต้องลง Postgres · npm run test:pglite
const { spawnSync } = require('node:child_process');
const result = spawnSync(process.execPath, ['--test', 'test/*.test.js'], { stdio: 'inherit', env: { ...process.env, NMT_DB: 'pglite' }, cwd: require('node:path').join(__dirname, '..') });
process.exit(result.status ?? 1);
