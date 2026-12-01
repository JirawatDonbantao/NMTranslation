const express = require('express');
const { MODELS } = require('../config/models');
const { isRights } = require('../config/rights');
const { mergeProfile, normalizeProfile, serializeProfile, applySuggestion, normalizeSuggestion, aliasNames, MAX_ALIASES } = require('../services/characterProfile');
const repo = require('../db/glossaryRepo');
const db = require('../db/client');
const activeJobs = require('../services/activeJobs');
const queueWorker = require('../services/queueWorker');
const { listCharacters, mergeSuggestions } = require('../services/characterIndex');
const { termUsage } = require('../services/termUsage');
const { KINDS, MAX_FIELD, parseImport, normalizeAvoid } = require('../services/glossary');

const router = express.Router();

const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const MAX_STYLE = 10_000;
const MAX_NAME = 200;
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');
// ซ้ำ: SQLite = SQLITE_CONSTRAINT_UNIQUE · Postgres = 23505
const isUniqueError = (error) => error?.code === 'SQLITE_CONSTRAINT_UNIQUE' || error?.code === '23505';
// อ่าน → ตรวจ → เขียน ต้องอยู่ใน tx เดียว (สองหน้าจอแก้พร้อมกัน ไม่ทับกันเงียบๆ)
const inTx = (handler) => (req, res) => db.tx(() => handler(req, res));

// ตรวจข้อมูลศัพท์หนึ่งรายการ คืน { entry } หรือ { error }
function validateEntry(body, { partial = false } = {}) {
  const entry = {};
  for (const field of ['source', 'target', 'note']) {
    if (body?.[field] === undefined) continue;
    entry[field] = cleanText(body[field]);
    if (entry[field].length > MAX_FIELD[field]) return { error: `${{ source: 'คำต้นฉบับ', target: 'คำแปล', note: 'โน้ต' }[field]}ยาวเกิน ${MAX_FIELD[field].toLocaleString()} ตัว` };
  }
  if (body?.avoid !== undefined) {
    if (typeof body.avoid !== 'string') return { error: 'คำต้องห้าม (avoid) ต้องเป็นข้อความ' };
    entry.avoid = normalizeAvoid(body.avoid);
  }
  if (body?.kind !== undefined) {
    if (!KINDS.includes(body.kind)) return { error: `kind ต้องเป็นหนึ่งใน: ${KINDS.join(', ')}` };
    entry.kind = body.kind;
  }
  // เฟส 3.8 A: ข้อมูลตัวละคร · null/{} = ลบ · object = ตั้งค่า (ช่องที่ไม่รู้จักถูกทิ้ง)
  if (body?.profile !== undefined) {
    if (body.profile !== null && (typeof body.profile !== 'object' || Array.isArray(body.profile))) {
      return { error: 'ข้อมูลตัวละคร (profile) ต้องเป็น object' };
    }
    entry.profile = serializeProfile(normalizeProfile(body.profile));
  }
  if (!partial && (!entry.source || !entry.target)) return { error: 'ต้องมีทั้งคำต้นฉบับ (source) และคำแปล (target)' };
  if (partial && (entry.source === '' || entry.target === '')) return { error: 'คำต้นฉบับและคำแปลห้ามว่าง' };
  return { entry };
}

// แนวเรื่อง: array ของข้อความสั้นๆ ไม่เกิน 10 แนว · undefined = ไม่ได้ส่งมา
function validateGenres(value) {
  if (value === undefined) return { genres: undefined };
  if (!Array.isArray(value) || value.length > 10) return { error: 'แนวเรื่องต้องเป็นรายการไม่เกิน 10 แนว' };
  const genres = [...new Set(value.map(cleanText).filter(Boolean))];
  if (genres.some((g) => g.length > 30)) return { error: 'ชื่อแนวเรื่องยาวเกินไป' };
  return { genres };
}

// เรื่องย่อ: ข้อความไม่เกิน 3,000 ตัว · undefined = ไม่ได้ส่งมา
const MAX_SYNOPSIS = 3000;
function validateSynopsis(value) {
  if (value === undefined) return { synopsis: undefined };
  if (typeof value !== 'string' || value.length > MAX_SYNOPSIS) return { error: `เรื่องย่อต้องเป็นข้อความไม่เกิน ${MAX_SYNOPSIS.toLocaleString()} ตัว` };
  return { synopsis: value.trim() };
}

// รูปปก: หน้าเว็บย่อรูปแล้วส่งมาเป็น data URL (webp/jpeg/png) ไม่เกิน ~600KB
const COVER_TYPES = ['image/webp', 'image/jpeg', 'image/png'];
const MAX_COVER_BYTES = 600 * 1024;
function parseCover(dataUrl) {
  const match = typeof dataUrl === 'string' ? /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!match || !COVER_TYPES.includes(match[1])) return { error: 'รูปปกต้องเป็นไฟล์รูป webp / jpeg / png' };
  const data = Buffer.from(match[2], 'base64');
  if (!data.length || data.length > MAX_COVER_BYTES) return { error: 'รูปปกใหญ่เกินไป (ไม่เกิน 600KB หลังย่อ)' };
  return { cover: { data, type: match[1] } };
}

// โมเดลประจำเรื่อง: undefined = ไม่แก้ · '' = อัตโนมัติ · id ที่รู้จักใน config/models.js
function validateModelPref(value) {
  if (value === undefined) return {};
  if (value === '' || value === null) return { modelPref: '' };
  if (typeof value !== 'string' || !MODELS[value]) return { error: 'ไม่รู้จักโมเดลที่เลือก' };
  return { modelPref: value };
}

// สิทธิ์ของเรื่อง: undefined = ไม่แก้ · ค่าใน config/rights.js
function validateRights(value) {
  if (value === undefined) return {};
  if (!isRights(value)) return { error: 'สิทธิ์ของเรื่องไม่ถูกต้อง' };
  return { rights: value };
}

// ชื่อเรื่อง + สไตล์การเขียน: undefined = ไม่แก้
function validateTexts(body) {
  const name = body?.name !== undefined ? cleanText(body.name) : undefined;
  if (name?.length > MAX_NAME) return { error: `ชื่อเรื่องยาวเกิน ${MAX_NAME} ตัว` };
  const styleNote = body?.styleNote;
  if (styleNote !== undefined && (typeof styleNote !== 'string' || styleNote.length > MAX_STYLE)) return { error: `สไตล์การเขียนต้องเป็นข้อความไม่เกิน ${MAX_STYLE.toLocaleString()} ตัว` };
  return { name, styleNote };
}

// กฎสรรพนาม: undefined = ไม่แก้ · ต้องเป็น object (ช่องที่ไม่รู้จักถูกทิ้ง)
function validateRule(value) {
  if (value === undefined) return {};
  if (value !== null && (typeof value !== 'object' || Array.isArray(value))) return { error: 'กฎสรรพนามต้องเป็น object' };
  return { pronounRule: value ?? {} };
}

// ---------- เรื่อง ----------
router.get('/series', async (req, res) => res.json(await repo.listSeries()));

router.get('/series/:id', async (req, res) => {
  const series = await repo.getSeries(toId(req.params.id));
  if (!series) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(series);
});

router.post('/series', async (req, res) => {
  const { name, styleNote, error: textError } = validateTexts(req.body);
  if (textError) return res.status(400).json({ error: textError });
  if (!name) return res.status(400).json({ error: 'กรุณาใส่ชื่อเรื่อง' });
  const { genres, error } = validateGenres(req.body?.genres);
  if (error) return res.status(400).json({ error });
  const { synopsis, error: synopsisError } = validateSynopsis(req.body?.synopsis);
  if (synopsisError) return res.status(400).json({ error: synopsisError });
  try {
    const { modelPref, error: modelError } = validateModelPref(req.body?.modelPref);
    if (modelError) return res.status(400).json({ error: modelError });
    const { rights, error: rightsError } = validateRights(req.body?.rights);
    if (rightsError) return res.status(400).json({ error: rightsError });
    const { pronounRule, error: ruleError } = validateRule(req.body?.pronounRule);
    if (ruleError) return res.status(400).json({ error: ruleError });
    return res
      .status(201)
      .json(await repo.createSeries(name, cleanText(styleNote), genres ?? [], synopsis ?? '', modelPref ?? '', rights ?? 'private', pronounRule ?? null));
  } catch (error) {
    if (isUniqueError(error)) return res.status(409).json({ error: 'มีเรื่องชื่อนี้แล้ว' });
    throw error;
  }
});

router.put('/series/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const { name, styleNote, error: textError } = validateTexts(req.body);
  if (textError) return res.status(400).json({ error: textError });
  if (name === '') return res.status(400).json({ error: 'ชื่อเรื่องห้ามว่าง' });
  const { genres, error } = validateGenres(req.body?.genres);
  if (error) return res.status(400).json({ error });
  const { synopsis, error: synopsisError } = validateSynopsis(req.body?.synopsis);
  if (synopsisError) return res.status(400).json({ error: synopsisError });
  const { modelPref, error: modelError } = validateModelPref(req.body?.modelPref);
  if (modelError) return res.status(400).json({ error: modelError });
  const { rights, error: rightsError } = validateRights(req.body?.rights);
  if (rightsError) return res.status(400).json({ error: rightsError });
  const { pronounRule, error: ruleError } = validateRule(req.body?.pronounRule);
  if (ruleError) return res.status(400).json({ error: ruleError });
  try {
    return res.json(await repo.updateSeries(id, { name, styleNote, genres, synopsis, modelPref, rights, pronounRule }));
  } catch (error) {
    if (isUniqueError(error)) return res.status(409).json({ error: 'มีเรื่องชื่อนี้แล้ว' });
    throw error;
  }
});

// รูปปก: GET = ไฟล์รูป (หน้าเว็บใส่ ?v=coverVersion ให้เบราว์เซอร์แคชได้นาน) · PUT { dataUrl } = ตั้งรูป · DELETE = ลบรูป
router.get('/series/:id/cover', async (req, res) => {
  const cover = await repo.getCover(toId(req.params.id));
  if (!cover) return res.status(404).json({ error: 'เรื่องนี้ไม่มีรูปปก' });
  res.setHeader('Content-Type', cover.type);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.send(cover.data);
});

router.put('/series/:id/cover', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const { cover, error } = parseCover(req.body?.dataUrl);
  if (error) return res.status(400).json({ error });
  return res.json(await repo.setCover(id, cover));
});

router.delete('/series/:id/cover', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await repo.setCover(id, null));
});

router.delete('/series/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  // หยุดงาน AI ของเรื่องนี้ก่อน ไม่ให้เสียโควตาต่อ
  activeJobs.stopSeries(id);
  await queueWorker.cancel(id);
  await repo.deleteSeries(id);
  return res.status(204).end();
});

// โน้ตสไตล์ที่ระบบเสนอ (เฟส 3): POST accept = ใช้เป็นโน้ตสไตล์ของเรื่อง · DELETE = ทิ้ง (ไม่ขอใหม่)
router.post('/series/:id/style-suggestion/accept', async (req, res) => {
  const id = toId(req.params.id);
  const series = id ? await repo.getSeries(id) : null;
  if (!series) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  if (!series.styleSuggestion) return res.status(400).json({ error: 'ไม่มีโน้ตสไตล์ที่ระบบเสนอ' });
  return res.json(await repo.acceptStyleSuggestion(id));
});

router.delete('/series/:id/style-suggestion', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await repo.dismissStyleSuggestion(id));
});

// ---------- ศัพท์ ----------
router.get('/series/:id/glossary', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await repo.listEntries(id));
});

// เฟส 3.10 B: ตัวละครของเรื่อง + เจอกี่บท/ครั้งแรกบทไหน/เป็นชื่อเรียกอื่นของใคร
router.get('/series/:id/characters', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await listCharacters(id));
});

// คู่ชื่อที่น่าจะเป็นคนเดียวกัน (0 คำขอ) รอผู้ใช้ตอบใช่/ไม่ใช่
router.get('/series/:id/characters/merge-suggestions', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  return res.json(await mergeSuggestions(id));
});

router.post('/series/:id/glossary', inTx(async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  const { entry, error } = validateEntry(req.body);
  if (error) return res.status(400).json({ error });
  // onlyNew = เพิ่มจากหน้าเว็บ ห้ามทับคำเดิมเงียบๆ (รายการในหน้าเว็บอาจเก่า)
  const existing = req.body?.onlyNew ? (await repo.listEntries(id)).find((e) => e.source === entry.source) : null;
  if (existing) return res.status(409).json({ error: `มี “${existing.source}” ในคลังศัพท์อยู่แล้ว แปลว่า “${existing.target}”` });
  return res.status(201).json(await repo.upsertEntry(id, entry));
}));

// วางหลายบรรทัด "source = target | ประเภท | โน้ต" ถ้ามีบรรทัดผิดรูปแบบ จะไม่บันทึกอะไรเลย และบอกว่าผิดบรรทัดไหน
router.post('/series/:id/glossary/import', async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !await repo.getSeries(id)) return res.status(404).json({ error: 'ไม่พบเรื่องนี้' });
  if (typeof req.body?.text !== 'string') return res.status(400).json({ error: 'กรุณาส่งข้อความ (text)' });

  const { entries, errors } = parseImport(req.body.text);
  if (errors.length) return res.status(400).json({ error: 'รูปแบบไม่ถูกต้องบางบรรทัด', details: errors });
  if (!entries.length) return res.status(400).json({ error: 'ไม่พบศัพท์ในข้อความ' });
  return res.json({ imported: await repo.importEntries(id, entries) });
});

// เฟส 3.10 A: ชื่อเรียกอื่นหนึ่งชื่อเป็นของตัวละครได้คนเดียว และผูกเป็นวงไม่ได้ (A เป็นชื่ออื่นของ B และ B เป็นชื่ออื่นของ A)
async function checkAliases(entry, profile) {
  const aliases = (normalizeProfile(profile)?.aliases ?? []).map((a) => a.name.toLowerCase());
  if (!aliases.length) return null;
  if (aliases.includes(entry.source.toLowerCase())) return 'ชื่อเรียกอื่นซ้ำกับชื่อหลักของตัวละครนี้';
  for (const other of await repo.listEntries(entry.seriesId)) {
    if (other.id === entry.id) continue;
    const theirs = aliasNames(other).map((a) => a.toLowerCase());
    const taken = aliases.find((a) => theirs.includes(a));
    if (taken) return `“${taken}” เป็นชื่อเรียกอื่นของ ${other.target} อยู่แล้ว`;
    if (theirs.includes(entry.source.toLowerCase())) return `${entry.target} เป็นชื่อเรียกอื่นของ ${other.target} อยู่ จึงมีชื่อเรียกอื่นของตัวเองไม่ได้`;
    if (aliases.includes(other.source.toLowerCase()) && theirs.length) return `${other.target} มีชื่อเรียกอื่นของตัวเองอยู่ ต้องเอาออกก่อนจึงผูกได้`;
  }
  return null;
}

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
// เปลี่ยนชื่อต้นฉบับ: ชื่อใหม่ต้องไม่เป็นชื่อเรียกอื่นที่มีเจ้าของอยู่แล้ว (จะกลายเป็นคนละคนชื่อเดียวกัน)
async function checkRename(entry, source) {
  if (same(entry.source, source)) return null; // แค่เปลี่ยนตัวพิมพ์
  const owner = (await repo.listEntries(entry.seriesId)).find((e) => aliasNames(e).some((a) => same(a, source)));
  return owner ? `“${source}” เป็นชื่อเรียกอื่นของ ${owner.target} อยู่แล้ว` : null;
}
// รายการอื่นที่อ้างชื่อเดิม (ชื่อเรียกอื่น / สังกัด / ไม่ใช่คนเดียวกัน / ข้อเสนอ) → ชื่อใหม่ · คืน [[id, profile]]
async function renameLinks(entry, source) {
  const old = entry.source;
  const swap = (name) => (same(name, old) ? source : name);
  const pairs = [];
  for (const other of await repo.listEntries(entry.seriesId)) {
    const p = other.profile;
    if (!p || other.id === entry.id) continue;
    const groupFrom = Object.fromEntries(Object.entries(p.groupFrom ?? {}).map(([name, from]) => [swap(name).toLowerCase(), from]));
    const next = normalizeProfile({
      ...p,
      aliases: p.aliases?.map((a) => ({ ...a, name: swap(a.name) })),
      groups: p.groups?.map(swap),
      groupFrom,
      notSame: p.notSame?.map(swap),
      suggested: p.suggested && { ...p.suggested, sameAs: swap(p.suggested.sameAs), group: swap(p.suggested.group) },
    });
    if (JSON.stringify(next) !== JSON.stringify(p)) pairs.push([other.id, next]);
  }
  return pairs;
}

// เจอคำนี้ในบทที่แปลแล้วกี่บท + ประโยคตัวอย่าง (0 คำขอ)
router.get('/glossary/:entryId/usage', async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry) return res.status(404).json({ error: 'ไม่พบศัพท์นี้' });
  return res.json(await termUsage(entry));
});

// รูปตัวละคร: GET = ไฟล์รูป (?v=imageVersion แคชได้นาน) · PUT { dataUrl } · DELETE · ไม่เปลี่ยนสถานะ/ที่มาของชื่อ
router.get('/glossary/:entryId/image', async (req, res) => {
  const image = await repo.getImage(toId(req.params.entryId));
  if (!image) return res.status(404).json({ error: 'ตัวละครนี้ไม่มีรูป' });
  res.setHeader('Content-Type', image.type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.send(image.data);
});
router.put('/glossary/:entryId/image', async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry || entry.kind !== 'character') return res.status(404).json({ error: 'ไม่พบตัวละครนี้' });
  const { cover, error } = parseCover(req.body?.dataUrl);
  if (error) return res.status(400).json({ error: error.replace('รูปปก', 'รูปตัวละคร') });
  return res.json(await repo.setImage(entry.id, cover));
});
router.delete('/glossary/:entryId/image', async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry) return res.status(404).json({ error: 'ไม่พบตัวละครนี้' });
  return res.json(await repo.setImage(entry.id, null));
});

router.put('/glossary/:entryId', inTx(async (req, res) => {
  const entryId = toId(req.params.entryId);
  const before = entryId ? await repo.getEntry(entryId) : null;
  if (!before) return res.status(404).json({ error: 'ไม่พบศัพท์นี้' });
  // profileBase = ข้อมูลตัวละครตอนเปิดฟอร์ม → แก้เฉพาะช่องที่เปลี่ยน (ไม่ส่ง = แทนทั้งก้อนแบบเดิม)
  const body = { ...req.body };
  const base = req.body?.profileBase;
  const mergeable = (value) => value === null || (value && typeof value === 'object' && !Array.isArray(value));
  if (base !== undefined && !mergeable(base)) return res.status(400).json({ error: 'profileBase ต้องเป็น object' });
  if (base !== undefined && mergeable(body.profile) && body.profile) body.profile = mergeProfile(base, body.profile, before.profile);
  const { entry, error } = validateEntry(body, { partial: true });
  if (error) return res.status(400).json({ error });
  const aliasError = await checkAliases(before, body.profile);
  if (aliasError) return res.status(400).json({ error: aliasError });
  const renamed = entry.source !== undefined && entry.source !== before.source;
  if (renamed) {
    const error = await checkRename(before, entry.source);
    if (error) return res.status(409).json({ error });
  }
  try {
    if (renamed) return res.json(await repo.renameEntry(entryId, entry, await renameLinks(before, entry.source)));
    return res.json(await repo.updateEntry(entryId, entry));
  } catch (err) {
    if (isUniqueError(err)) return res.status(409).json({ error: 'มีคำต้นฉบับนี้ในเรื่องนี้แล้ว' });
    throw err;
  }
}));

// เฟส 3.10 E: ข้อมูลตัวละครที่ AI เสนอ · POST accept = เติมเฉพาะช่องว่าง · DELETE = ทิ้ง (ไม่เสนอตัวนี้อีก)
router.post('/glossary/:entryId/profile-suggestion/accept', inTx(async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry?.profile?.suggested) return res.status(404).json({ error: 'ไม่มีข้อเสนอของตัวละครนี้' });
  const { sameAs, nameType } = entry.profile.suggested;
  if (!sameAs) return res.json(await repo.setProfile(entry.id, applySuggestion(entry.profile)));
  // ผูกเป็นชื่อเรียกอื่นของตัวหลัก (ตรวจซ้ำ เพราะข้อมูลอาจเปลี่ยนหลัง AI เสนอ)
  const main = (await repo.listEntries(entry.seriesId)).find((e) => e.kind === 'character' && e.source.toLowerCase() === sameAs.toLowerCase());
  if (!main) return res.status(409).json({ error: `ไม่พบตัวละคร “${sameAs}” แล้ว` });
  const profile = { ...main.profile, aliases: [...(main.profile?.aliases ?? []), { name: entry.source, type: nameType }] };
  const aliasError = await checkAliases(main, profile);
  if (aliasError) return res.status(409).json({ error: aliasError });
  const [updated] = await repo.setProfiles([
    [entry.id, normalizeProfile({ ...entry.profile, suggested: null })],
    [main.id, normalizeProfile(profile)],
  ]);
  return res.json(updated);
}));

router.delete('/glossary/:entryId/profile-suggestion', inTx(async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry?.profile?.suggested) return res.status(404).json({ error: 'ไม่มีข้อเสนอของตัวละครนี้' });
  return res.json(await repo.setProfile(entry.id, normalizeProfile({ ...entry.profile, suggested: null, noSuggest: true })));
}));

// เฟส 3.10: รวมตัวละคร body: { otherId, type } = other กลายเป็นชื่อหนึ่งของตัวนี้ (ชื่อที่ผูกกับ other อยู่ย้ายตามมาด้วย)
// เติมเฉพาะช่องที่ตัวหลักยังว่าง · ไม่แตะคำแปล/สถานะ · ข้อมูลของ other ยังเก็บไว้ (แยกออกแล้วกลับมาใช้)
router.post('/glossary/:entryId/merge', inTx(async (req, res) => {
  const main = await repo.getEntry(toId(req.params.entryId));
  const other = await repo.getEntry(toId(req.body?.otherId));
  if (!main || !other || main.id === other.id || main.seriesId !== other.seriesId || main.kind !== 'character' || other.kind !== 'character') {
    return res.status(400).json({ error: 'เลือกตัวละครสองตัวในเรื่องเดียวกัน' });
  }
  const { aliases: moved = [], nameType, ...rest } = other.profile ?? {};
  const owner = (await repo.listEntries(main.seriesId)).find((e) => e.id !== other.id && e.id !== main.id && [main, other].some((x) => aliasNames(e).some((a) => a.toLowerCase() === x.source.toLowerCase())));
  if (owner) return res.status(409).json({ error: `หนึ่งในสองชื่อนี้ผูกกับ ${owner.target} อยู่แล้ว แยกออกก่อน` });
  if (aliasNames(main).some((a) => a.toLowerCase() === other.source.toLowerCase())) return res.status(409).json({ error: 'ผูกกันอยู่แล้ว' });
  const mainProfile = main.profile ?? {};
  const aliases = [...(mainProfile.aliases ?? []), { name: other.source, type: req.body?.type || nameType || '' }, ...moved];
  if (aliases.length > MAX_ALIASES) return res.status(400).json({ error: `หนึ่งคนมีได้ไม่เกิน ${MAX_ALIASES} ชื่อ` });
  const filled = applySuggestion({ ...mainProfile, suggested: normalizeSuggestion(rest) }) ?? {};
  const groups = [...(mainProfile.groups ?? []), ...(rest.groups ?? [])];
  const groupFrom = { ...rest.groupFrom, ...mainProfile.groupFrom };
  const drop = (list, name) => (list ?? []).filter((n) => n.toLowerCase() !== name.toLowerCase());
  const [updated] = await repo.setProfiles([
    [main.id, normalizeProfile({ ...filled, suggested: mainProfile.suggested, aliases, groups, groupFrom, notSame: drop(mainProfile.notSame, other.source) })],
    [other.id, normalizeProfile({ ...rest, nameType, notSame: drop(rest.notSame, main.source) })],
  ], () => repo.copyImageIfMissing(other.id, main.id));
  return res.json(updated);
}));

// ตอบว่า "ไม่ใช่คนเดียวกัน" body: { otherId } → ไม่เสนอคู่นี้อีก
router.post('/glossary/:entryId/not-same', inTx(async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  const other = await repo.getEntry(toId(req.body?.otherId));
  if (!entry || !other || entry.seriesId !== other.seriesId) return res.status(400).json({ error: 'ไม่พบตัวละคร' });
  return res.json(await repo.setProfile(entry.id, normalizeProfile({ ...entry.profile, notSame: [...(entry.profile?.notSame ?? []), other.source] })));
}));

// ยืนยันบทที่ปรากฏตัวครั้งแรก body: { number } (null = ล้าง) · ไม่เปลี่ยนสถานะชื่อ
router.put('/glossary/:entryId/first-chapter', inTx(async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry || entry.kind !== 'character') return res.status(404).json({ error: 'ไม่พบตัวละครนี้' });
  const number = req.body?.number ?? null;
  if (number !== null && (!Number.isInteger(number) || number < 0)) return res.status(400).json({ error: 'เลขบทต้องเป็นจำนวนเต็ม 0 ขึ้นไป' });
  return res.json(await repo.setProfile(entry.id, normalizeProfile({ ...entry.profile, firstChapter: number })));
}));

// เฟส 3.10: เปลี่ยนชื่อหลักของตัวละคร body: { name } = ชื่อเรียกอื่นที่จะเป็นชื่อหลักแทน (ต้องอยู่ในคลังศัพท์)
// ข้อมูลตัวละครย้ายไปที่ชื่อใหม่ ชื่อเดิมกลายเป็นชื่อเรียกอื่น · คำแปลของแต่ละชื่อไม่เปลี่ยน
router.post('/glossary/:entryId/make-main', inTx(async (req, res) => {
  const entry = await repo.getEntry(toId(req.params.entryId));
  if (!entry) return res.status(404).json({ error: 'ไม่พบศัพท์นี้' });
  const name = cleanText(req.body?.name).toLowerCase();
  const alias = (entry.profile?.aliases ?? []).find((a) => a.name.toLowerCase() === name);
  if (!alias) return res.status(400).json({ error: 'ชื่อนี้ไม่ได้ผูกกับตัวละครนี้' });
  const next = (await repo.listEntries(entry.seriesId)).find((e) => e.kind === 'character' && e.source.toLowerCase() === name);
  if (!next) return res.status(400).json({ error: `“${alias.name}” ยังไม่มีคำแปลในคลังศัพท์ เพิ่มก่อนจึงใช้เป็นชื่อหลักได้` });
  const aliases = [{ name: entry.source, type: entry.profile.nameType ?? '' }, ...entry.profile.aliases.filter((a) => a !== alias)];
  const [, updated] = await repo.setProfiles([
    [entry.id, null],
    [next.id, normalizeProfile({ ...entry.profile, aliases, nameType: alias.type })],
  ], () => repo.moveImage(entry.id, next.id));
  return res.json(updated);
}));

router.delete('/glossary/:entryId', async (req, res) => {
  const entryId = toId(req.params.entryId);
  if (!entryId || !await repo.deleteEntry(entryId)) return res.status(404).json({ error: 'ไม่พบศัพท์นี้' });
  return res.status(204).end();
});

module.exports = router;
