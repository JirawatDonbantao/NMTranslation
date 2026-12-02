// จับคู่บรรทัดของฉบับแก้กับฉบับ AI (ภาษาไทยทั้งคู่) หลังแทรก/ลบบรรทัด (2 ธ.ค. 2026)
// เดิมเทียบตามลำดับบรรทัด: แทรกหนึ่งบรรทัดแล้วทุกบรรทัดหลังจากนั้นถูกนับว่า "แก้แล้ว" และปุ่มย้อนดึงบรรทัดผิดมา
// วิธี: บรรทัดที่เหมือนกันทุกตัวอักษรเป็นหมุด (ลำดับร่วมที่ยาวที่สุด) · ช่วงระหว่างหมุดที่จำนวนเท่ากันจับคู่ตามลำดับ (คือบรรทัดที่ถูกแก้)
// คืน [{ ai: เลขบรรทัดในฉบับ AI | null, same: เหมือนเดิมทุกตัวอักษร }] ยาวเท่าฉบับแก้
function mapLines(aiLines, editedLines) {
  const n = aiLines.length;
  const m = editedLines.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = aiLines[i] === editedLines[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const anchors = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (aiLines[i] === editedLines[j]) {
      anchors.push([i, j]);
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i += 1;
    else j += 1;
  }
  const out = editedLines.map(() => ({ ai: null, same: false }));
  let prevA = -1;
  let prevE = -1;
  for (const [a, e] of [...anchors, [n, m]]) {
    // ช่วงที่ไม่เหมือนระหว่างหมุด: จำนวนเท่ากัน = บรรทัดที่ถูกแก้ จับคู่ตามลำดับ · ไม่เท่า = มีแทรก/ลบ ไม่เดา
    const gapA = a - prevA - 1;
    const gapE = e - prevE - 1;
    if (gapA === gapE) for (let k = 1; k <= gapE; k++) out[prevE + k] = { ai: prevA + k, same: false };
    if (e < m) out[e] = { ai: a, same: true };
    prevA = a;
    prevE = e;
  }
  return out;
}

module.exports = { mapLines };
