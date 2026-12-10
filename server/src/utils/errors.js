// ตัวช่วยเล็กๆ ที่เคยเขียนซ้ำหลายไฟล์ (รวมไว้ที่เดียว ตรวจก่อน 4.8 ขั้น 3)

// error ที่มีรหัส (code) ให้ toErrorResponse แปลงเป็นข้อความไทย · extra = ค่าเพิ่ม เช่น partial, status
const makeError = (message, code, extra = {}) => Object.assign(new Error(message), { code }, extra);

// เลข id จากที่อยู่หรือข้อมูลที่ส่งมา · ไม่ใช่เลขจำนวนเต็มบวกที่ปลอดภัย = null
const toId = (value) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

module.exports = { makeError, toId };
