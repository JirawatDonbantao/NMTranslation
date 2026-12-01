// ข้อตกลงของตัวกลางฐานข้อมูล (db/client.js) ใช้ร่วมกันทั้ง SQLite และ Postgres (PGlite)
// ไฟล์นี้ไม่ใช่ *.test.js จึงไม่รันเอง: dbSqlite.test.js / dbPglite.test.js เรียก
const test = require('node:test');
const assert = require('node:assert/strict');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = function contract(db) {
  test.before(async () => {
    const pk = db.dialect === 'postgres' ? 'id SERIAL PRIMARY KEY' : 'id INTEGER PRIMARY KEY AUTOINCREMENT';
    const blob = db.dialect === 'postgres' ? 'BYTEA' : 'BLOB';
    await db.run(`CREATE TABLE contract_items (${pk}, name TEXT NOT NULL UNIQUE, n INTEGER NOT NULL DEFAULT 0, data ${blob})`);
  });

  test('เพิ่มแล้วได้ id · ชื่อคอลัมน์ตัวพิมพ์ผสมคงเดิม · นับเป็นตัวเลข · ? ในข้อความไม่ใช่ช่องค่า', async () => {
    const { id } = await db.get('INSERT INTO contract_items (name, n) VALUES (?, ?) RETURNING id', ['a', 1]);
    assert.equal(typeof id, 'number');
    const row = await db.get("SELECT name AS itemName, n AS itemCount, '?' AS mark FROM contract_items WHERE id = ?", [id]);
    assert.deepEqual(row, { itemName: 'a', itemCount: 1, mark: '?' });
    assert.deepEqual(await db.get('SELECT COUNT(*) AS total FROM contract_items'), { total: 1 });
    assert.equal(await db.get('SELECT id FROM contract_items WHERE id = ?', [-1]), undefined);
  });

  test('ซ้ำแล้วข้าม (ON CONFLICT DO NOTHING) คืนไม่มีแถว · run บอกจำนวนแถวที่เปลี่ยน · ข้อมูลไบนารีกลับมาตรงทุกไบต์', async () => {
    assert.equal(await db.get('INSERT INTO contract_items (name) VALUES (?) ON CONFLICT DO NOTHING RETURNING id', ['a']), undefined);
    assert.deepEqual(await db.run('UPDATE contract_items SET n = n + 1 WHERE name = ?', ['a']), { changes: 1 });
    assert.deepEqual(await db.run('UPDATE contract_items SET n = 0 WHERE name = ?', ['ไม่มี']), { changes: 0 });
    const bytes = Buffer.from([0, 1, 2, 250, 255]);
    await db.run('INSERT INTO contract_items (name, data) VALUES (?, ?)', ['bin', bytes]);
    const { data } = await db.get('SELECT data FROM contract_items WHERE name = ?', ['bin']);
    assert.ok(Buffer.from(data).equals(bytes));
  });

  test('tx: error ข้างใน = ย้อนทุกอย่าง · สำเร็จ = เก็บทุกอย่าง · tx ซ้อนใช้ tx เดิม', async () => {
    await assert.rejects(
      db.tx(async () => {
        await db.run('INSERT INTO contract_items (name) VALUES (?)', ['rollback-1']);
        await db.tx(() => db.run('INSERT INTO contract_items (name) VALUES (?)', ['rollback-2']));
        throw new Error('พัง');
      }),
      /พัง/
    );
    assert.equal(await db.get("SELECT id FROM contract_items WHERE name LIKE 'rollback%'"), undefined);
    await db.tx(async () => {
      await db.run('INSERT INTO contract_items (name) VALUES (?)', ['kept']);
      assert.equal(db.insideTx(), true);
    });
    assert.equal(db.insideTx(), false);
    assert.ok(await db.get('SELECT id FROM contract_items WHERE name = ?', ['kept']));
  });

  test('tx พร้อมกันหลายอัน: อ่าน-รอ-เขียน ไม่ทับกัน (ไม่มีงานหาย)', async () => {
    await db.run('INSERT INTO contract_items (name, n) VALUES (?, 0)', ['counter']);
    const bump = () =>
      db.tx(async () => {
        const { n } = await db.get('SELECT n FROM contract_items WHERE name = ?', ['counter']);
        await wait(5);
        await db.run('UPDATE contract_items SET n = ? WHERE name = ?', [n + 1, 'counter']);
      });
    await Promise.all(Array.from({ length: 8 }, bump));
    assert.equal((await db.get('SELECT n FROM contract_items WHERE name = ?', ['counter'])).n, 8);
  });

  test('คำสั่งนอก tx ระหว่างที่ tx ค้างอยู่: ไม่ถูกย้อนไปด้วยเมื่อ tx ล้ม', async () => {
    let inside;
    const started = new Promise((resolve) => (inside = resolve));
    const failing = db.tx(async () => {
      await db.run('INSERT INTO contract_items (name) VALUES (?)', ['tx-only']);
      inside();
      await wait(30);
      throw new Error('ล้มทีหลัง');
    });
    await started;
    const outside = db.run('INSERT INTO contract_items (name) VALUES (?)', ['outside']);
    await assert.rejects(failing, /ล้มทีหลัง/);
    await outside;
    assert.equal(await db.get('SELECT id FROM contract_items WHERE name = ?', ['tx-only']), undefined);
    assert.ok(await db.get('SELECT id FROM contract_items WHERE name = ?', ['outside']));
  });

  test('งานที่แตกออกจาก tx แล้วทำต่อหลัง tx จบ ไม่ถูกนับว่าอยู่ใน tx (ไม่ถูกย้อนไปกับ tx อื่น)', async () => {
    let late;
    await db.tx(async () => {
      late = new Promise((resolve) => setTimeout(() => resolve(db.run('INSERT INTO contract_items (name) VALUES (?)', ['late'])), 15));
    });
    const other = db.tx(async () => {
      await db.run('INSERT INTO contract_items (name) VALUES (?)', ['other-tx']);
      await wait(40);
      throw new Error('ล้ม');
    });
    const otherFailed = assert.rejects(other, /ล้ม/); // ผูกไว้ก่อน ไม่ให้ error หลุดเป็น unhandled ระหว่างรอ late
    await late;
    await otherFailed;
    assert.ok(await db.get('SELECT id FROM contract_items WHERE name = ?', ['late']), 'งานที่แตกออกมาต้องอยู่');
    assert.equal(await db.get('SELECT id FROM contract_items WHERE name = ?', ['other-tx']), undefined);
  });

  test('ชนค่าซ้ำ (UNIQUE) ได้ error ที่ระบบรู้จัก', async () => {
    const error = await db.run('INSERT INTO contract_items (name) VALUES (?)', ['a']).catch((e) => e);
    assert.ok(['SQLITE_CONSTRAINT_UNIQUE', '23505'].includes(error.code), String(error.code));
  });
};
