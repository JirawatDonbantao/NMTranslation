// เจ้าของข้อมูลของงานที่กำลังทำ (เฟส 4.3c) · ในเครื่อง = 'local'
// 4.4 จะตั้งค่าจากบัตรผ่านของคำขอ (runAs ใน middleware) · งานเบื้องหลัง (คิวแปล) ต้อง runAs เจ้าของเรื่องเอง
const { AsyncLocalStorage } = require('node:async_hooks');

const LOCAL = 'local';
const store = new AsyncLocalStorage();

const currentOwner = () => store.getStore() ?? LOCAL;
const runAs = (owner, fn) => store.run(owner, fn);

module.exports = { LOCAL, currentOwner, runAs };
