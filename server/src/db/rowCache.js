// จำแถวที่เคยอ่านจาก Postgres ไว้ในหน่วยความจำของ server · อ่านซ้ำ = ถามแค่ "มีอะไรเปลี่ยนไหม" แล้วดึงเฉพาะแถวที่เปลี่ยน
// เหตุผล: ฐานข้อมูลบนเว็บจำกัดปริมาณข้อมูลที่ส่งออกต่อเดือน (แผนฟรี 5 GB) เนื้อเรื่องทั้งเรื่องหลาย MB ต่อการเปิดหนึ่งหน้า
// ไม่มีของเก่าค้าง: ทุกครั้งถามรุ่นจากฐานข้อมูลก่อนเสมอ (ไม่ใช่จำตามเวลา) แก้จากที่ไหนก็เห็น
// SQLite (ในเครื่อง) อ่านไฟล์ตรง ไม่มีค่าส่งข้อมูล → ผู้เรียกข้ามตัวนี้ไป (ดู enabled)
const db = require('./client');

const MAX_BYTES = Math.max(1, Number(process.env.NMT_ROW_CACHE_MB) || 96) * 1024 * 1024;
const store = new Map(); // key → { stamp, rows: Map(id → row), order: [id], bytes } · เรียงตามที่ใช้ล่าสุด (เก่าสุดอยู่หน้า)
const waiting = new Map(); // key → Promise ของคนก่อนหน้า (สองหน้าถามพร้อมกัน = คนหลังรอใช้ผลของคนแรก ไม่ดึงซ้ำสองรอบ)
let total = 0;

const enabled = () => db.dialect === 'postgres';

// รุ่นของแถว: Postgres เปลี่ยนสองค่านี้ทุกครั้งที่แถวถูกแก้ (รวมที่แก้ในธุรกรรมที่ยังไม่จบ)
const rowVersion = (table) => `${table}.xmin::text || '.' || ${table}.ctid::text`;

const sizeOf = (row) => Object.values(row).reduce((sum, v) => sum + (typeof v === 'string' ? v.length * 2 : v?.byteLength ?? 8), 64);

function drop(key) {
  const old = store.get(key);
  if (!old) return;
  total -= old.bytes;
  store.delete(key);
}
function keep(key, value) {
  drop(key);
  if (value.bytes > MAX_BYTES) return; // ใหญ่เกินที่จำได้ = ดึงใหม่ทุกครั้งเหมือนเดิม
  store.set(key, value);
  total += value.bytes;
  while (total > MAX_BYTES) drop(store.keys().next().value);
}

// นอกธุรกรรม: คำขอเดียวกันเรียงคิว · ในธุรกรรม: ไม่รอใคร (คนที่รออยู่อาจกำลังรอธุรกรรมนี้จบ)
async function inTurn(key, fn) {
  if (db.insideTx()) return fn();
  const before = waiting.get(key);
  const mine = (async () => {
    await before?.catch(() => {});
    return fn();
  })();
  waiting.set(key, mine);
  try {
    return await mine;
  } finally {
    if (waiting.get(key) === mine) waiting.delete(key);
  }
}

// แถวทั้งชุด เรียงตาม versions
// versions: SQL คืน (id, v, n) · n = ลำดับ · v = รุ่นของแถว
// rows: ส่วน SELECT … FROM … ที่คืน id, v และคอลัมน์ที่ต้องการ (เติม WHERE id = ANY(…) ให้เอง) · idColumn = ชื่อคอลัมน์ id ใน rows
// ห้ามแก้แถวที่ได้ (ใช้ร่วมกัน) → ผู้เรียกคัดลอกก่อน
function many({ key, versions, params, rows, idColumn = 'id' }) {
  return inTurn(key, async () => {
    const saved = store.get(key);
    const { stamp } = await db.get(`SELECT md5(string_agg(id::text || ':' || v, ',' ORDER BY n)) AS stamp FROM (${versions}) t`, params);
    if (!stamp) {
      drop(key);
      return [];
    }
    if (saved?.stamp === stamp) {
      store.delete(key); // ย้ายไปท้าย = เพิ่งใช้
      store.set(key, saved);
      return saved.order.map((id) => saved.rows.get(id));
    }
    const list = await db.all(`SELECT id, v FROM (${versions}) t ORDER BY n`, params);
    const kept = new Map();
    const wanted = [];
    for (const { id, v } of list) {
      const old = saved?.rows.get(id);
      if (old?.v === v) kept.set(id, old);
      else wanted.push(id);
    }
    if (wanted.length) for (const row of await db.all(`${rows} WHERE ${idColumn} = ANY(?::bigint[])`, [wanted])) kept.set(row.id, row);
    const order = list.map((r) => r.id).filter((id) => kept.has(id)); // ถูกลบระหว่างสองคำสั่ง = ข้าม
    let bytes = 0;
    for (const row of kept.values()) bytes += sizeOf(row);
    keep(key, { stamp, rows: kept, order, bytes });
    return order.map((id) => kept.get(id));
  });
}

// แถวเดียว (รูป) · version: SQL คืน v (ไม่มีแถว/ไม่มีรูป = ไม่คืนแถว) · row: SQL คืน v และข้อมูล
function one({ key, version, row, params }) {
  return inTurn(key, async () => {
    const now = await db.get(version, params);
    if (!now?.v) {
      drop(key);
      return null;
    }
    const saved = store.get(key);
    if (saved?.stamp === now.v) {
      store.delete(key);
      store.set(key, saved);
      return saved.row;
    }
    const fresh = await db.get(row, params);
    if (!fresh?.v) return null;
    keep(key, { stamp: fresh.v, row: fresh, bytes: sizeOf(fresh) });
    return fresh;
  });
}

// ลบเรื่อง/ลบบัญชี: ไม่เก็บเนื้อหาที่ลบแล้วไว้ในหน่วยความจำ
function clear() {
  store.clear();
  total = 0;
}

module.exports = { enabled, rowVersion, many, one, clear, usedBytes: () => total };
