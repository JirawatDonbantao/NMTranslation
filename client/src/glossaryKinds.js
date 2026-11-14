// ประเภทศัพท์ใน Glossary (ค่าที่เก็บในฐานข้อมูล, ชื่อที่แสดง) ใช้ร่วมกันหลายคอมโพเนนต์
export const KIND_OPTIONS = [
  ['term', 'ศัพท์'],
  ['character', 'ตัวละคร'],
  ['place', 'สถานที่'],
  ['skill', 'ทักษะ'],
  ['item', 'ไอเทม'],
  ['other', 'อื่นๆ'],
]

export const KIND_LABEL = Object.fromEntries(KIND_OPTIONS)
