// ตัวทำงานคิวแปล (Q2) — แปลตอนที่เข้าคิวไว้ทีละเรื่อง เรียงตามลำดับตอนเสมอ (ศัพท์ต้องเรียนรู้ตามลำดับ)
// - รวดละหลายตอนในคำขอเดียว (ตัวคูณโควตา) ตอนที่รวดแล้วไม่ผ่าน → แปลเดี่ยวซ้ำ ตอนที่ผ่านเก็บไว้
// - โควตาหมดทุกโมเดล = หยุดรอจนถึงเวลารีเซ็ต แล้วทำต่อเอง (สถานะคิวอยู่ใน DB ปิดเปิด server ก็ทำต่อได้)
// - Gemini ล่มชั่วคราว = รอแล้วลองใหม่ (ไม่เกิน MAX_TRANSIENT ครั้งติดกัน) · ถูกบล็อก/ล้มแบบอื่น = ข้ามตอนนั้นไปตอนถัดไป
// ทำงานในโปรเซสเดียวกับ server ทีละงาน (ไม่ขนานกัน เพื่อไม่ให้ชน RPM และลำดับศัพท์)
const chapterRepo = require('../db/chapterRepo');
const seriesRepo = require('../db/glossaryRepo');
const { translateChapter, toErrorResponse } = require('./translationService');
const batch = require('./batchTranslate');
const { runAs } = require('./owner');

// ขนาดรวด: ไม่เกิน BATCH_SIZE ตอน และต้นฉบับรวมไม่เกิน BATCH_MAX_CHARS ตัวอักษร
// (คำแปลไทยยาวกว่าต้นฉบับอังกฤษ และโมเดลตอบได้ ~65K โทเคน · บท Shadow Slave ~10–15K ตัวอักษร)
const BATCH_SIZE = Math.max(1, Number(process.env.NMT_BATCH_SIZE) || 3);
const BATCH_MAX_CHARS = Math.max(1000, Number(process.env.NMT_BATCH_MAX_CHARS) || 40_000);
const TRANSIENT_WAIT_MS = Number(process.env.NMT_QUEUE_RETRY_MS) || 60_000;
const MAX_TRANSIENT = 3;

// สถานะที่ไม่ต้องเก็บใน DB (หายตอนปิด server ได้ ไม่กระทบคิว)
const state = {
  running: false, // ลูปกำลังทำงาน
  current: null, // { seriesId, chapterIds, startedAt, mode: 'batch'|'single' }
  waiting: null, // { seriesId, until, reason } รอโควตา/รอ Gemini กลับมา
  timer: null,
  abort: null, // AbortController ของคำขอที่กำลังยิง
  singleOnly: new Set(), // ตอนที่รวดแล้วไม่ผ่าน → ต้องแปลเดี่ยว
  runs: new Map(), // seriesId → { total, done, failed, requests, lastError } ของรอบนี้ (ใช้ทำแถบความคืบหน้า)
  idleWaiters: [],
  again: false, // มีคนสั่งเริ่มระหว่างลูปกำลังจบ → วนอีกรอบ
};

const runOf = (seriesId) => {
  if (!state.runs.has(seriesId)) state.runs.set(seriesId, { total: 0, done: 0, failed: 0, requests: 0, lastError: null });
  return state.runs.get(seriesId);
};

// เลือกตอนสำหรับคำขอถัดไป: ตอนแรกในคิวเสมอ แล้วต่อด้วยตอนถัดๆ ไปจนเต็มรวด
function pickBatch(queued) {
  const first = queued[0];
  // ตอนที่มีคำแปลค้าง (เฟส 3 ก้อน C) แปลต่อแบบเดี่ยวเสมอ
  const single = (c) => state.singleOnly.has(c.id) || c.hasPartial;
  if (BATCH_SIZE === 1 || single(first)) return [first];
  const picked = [first];
  let chars = first.sourceText.length;
  for (const chapter of queued.slice(1)) {
    if (picked.length >= BATCH_SIZE || single(chapter)) break;
    if (chars + chapter.sourceText.length > BATCH_MAX_CHARS) break;
    picked.push(chapter);
    chars += chapter.sourceText.length;
  }
  return picked;
}

// จำนวนคำขอโดยประมาณสำหรับตอนที่ยังไม่แปล (ตามกติกาเดียวกับ pickBatch)
function estimateRequests(lengths) {
  let requests = 0;
  let i = 0;
  while (i < lengths.length) {
    let chars = lengths[i];
    let n = 1;
    while (n < BATCH_SIZE && i + n < lengths.length && chars + lengths[i + n] <= BATCH_MAX_CHARS) {
      chars += lengths[i + n];
      n += 1;
    }
    requests += 1;
    i += n;
  }
  return requests;
}

function schedule(ms) {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = null;
    state.waiting = null;
    start();
  }, Math.max(0, ms));
  state.timer.unref?.(); // ไม่ค้างโปรเซสไว้ (test จบได้)
}

function finishIdle() {
  state.running = false;
  state.current = null;
  const waiters = state.idleWaiters.splice(0);
  waiters.forEach((resolve) => resolve());
}

// คำขอหนึ่งครั้ง (รวดหรือเดี่ยว) คืน 'continue' | 'wait' · ทำในนามเจ้าของเรื่อง (คิวรวมทุกบัญชี แต่แคช/โควตาเป็นของคนนั้น)
async function runOnce(seriesId) {
  const owner = await seriesRepo.ownerOfSeries(seriesId);
  if (!owner) return 'continue';
  return runAs(owner, () => runOnceAsOwner(seriesId));
}
async function runOnceAsOwner(seriesId) {
  const series = await seriesRepo.getSeries(seriesId);
  const queued = await chapterRepo.listQueued(seriesId);
  if (!series || !queued.length) return 'continue';
  const picked = [];
  // ตอนที่ถูกกดแปลเอง/ยกเลิกไประหว่างนั้น = หยุดรวดตรงนั้น (ตอนในรวดต้องต่อกัน)
  for (const c of pickBatch(queued)) {
    if (!(await chapterRepo.claimQueued(c.id))) break;
    picked.push(c);
  }
  if (!picked.length) return 'continue';
  const run = runOf(seriesId);
  state.current = { seriesId, chapterIds: picked.map((c) => c.id), startedAt: Date.now(), mode: picked.length > 1 ? 'batch' : 'single' };
  const controller = new AbortController();
  state.abort = controller;

  try {
    if (picked.length === 1) {
      const chapter = picked[0];
      // stream แม้ไม่แสดงบนจอ (กัน Node ตัดการเชื่อมต่อที่ 300 วิ เมื่อโมเดลช้าอย่าง Hydrogen)
      const result = await translateChapter(
        {
          text: chapter.sourceText,
          profile: 'novel',
          series,
          hiddenStream: true,
          previousSummary: await chapterRepo.previousSummaryFor(chapter.id),
          chapterNumber: await chapterRepo.numberAt(chapter.id),
          resume: chapter.hasPartial ? await chapterRepo.getPartial(chapter.id) : null, // แปลต่อจากที่ค้าง
          modelId: series.modelPref || null,
        },
        () => {},
        state.abort.signal
      );
      await chapterRepo.saveTranslation(chapter.id, result.translation, result.model?.id);
      await chapterRepo.saveSummary(chapter.id, result.summary);
      if (result.skipped?.length) console.log(`⚠️ ตอน ${chapter.id} ข้ามย่อหน้าที่แปลไม่ได้ ${result.skipped.length} ย่อหน้า`);
      state.singleOnly.delete(chapter.id);
      run.done += 1;
    } else {
      const { model, results } = await batch.translateBatch(picked, series, state.abort.signal);
      for (const item of results) {
        if (item.ok) {
          await chapterRepo.saveTranslation(item.id, item.result.translation, model?.id);
          await chapterRepo.saveSummary(item.id, item.result.summary);
          run.done += 1;
        } else {
          console.log(`↩️ ตอน ${item.id} รวดแล้วไม่ผ่าน (${item.reason}) → แปลเดี่ยวอีกรอบ`);
          // ผู้ใช้ยกเลิกคิวตอนที่คำตอบกำลังมาพอดี → ไม่เอากลับเข้าคิว
          if (controller.signal.aborted) await chapterRepo.markCancelled(item.id);
          else {
            state.singleOnly.add(item.id);
            await chapterRepo.requeue(item.id);
          }
        }
      }
    }
    run.requests += 1;
    run.transient = 0;
    return 'continue';
  } catch (error) {
    // แปลเดี่ยวแล้วได้คำแปลค้าง → เก็บไว้ (ครั้งหน้าแปลต่อจากตรงนั้น ไม่เสียโควตาส่วนที่แปลแล้ว)
    if (picked.length === 1 && error.partial) {
      await chapterRepo.savePartial(picked[0].id, error.partial);
      error.partialSaved = true;
    }
    const response = toErrorResponse(error);
    if (error.code === 'ABORTED' || controller.signal.aborted) {
      for (const c of picked) await chapterRepo.markCancelled(c.id);
      return 'continue';
    }
    if (error.code === 'GEMINI_DISABLED') {
      for (const c of picked) await chapterRepo.requeue(c.id);
      run.lastError = response.error;
      state.waiting = { seriesId, until: null, reason: 'disabled' };
      return 'stop';
    }
    run.requests += 1;
    // โควตาหมดทุกโมเดล → กลับเข้าคิว รอถึงเวลารีเซ็ต
    if (error.code === 'ALL_EXHAUSTED') {
      for (const c of picked) await chapterRepo.requeue(c.id);
      const until = Math.max(Date.now() + 60_000, error.resetAt ?? 0);
      state.waiting = { seriesId, until, reason: 'quota' };
      run.lastError = response.error;
      console.log(`⏳ คิว: โควตาหมด รอถึง ${new Date(until).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}`);
      return 'wait';
    }
    // เรื่องนี้ตั้งโมเดลไว้ตัวเดียว (เฟส 3 ก้อน D) แล้วตัวนั้นใช้ไม่ได้ → รอตัวนั้น ไม่สลับเอง (ยังไม่ได้ยิงคำขอ)
    if (error.code === 'MODEL_NOT_AVAILABLE') {
      run.requests -= 1;
      for (const c of picked) await chapterRepo.requeue(c.id);
      const until = Math.max(Date.now() + 60_000, error.until ?? 0);
      state.waiting = { seriesId, until, reason: error.reason === 'busy' ? 'busy' : 'quota' };
      run.lastError = response.error;
      return 'wait';
    }
    // ทุกโมเดลถูกพักเพราะเพิ่งตอบว่าคนใช้เยอะ (ยังไม่ได้ยิงคำขอ) → รอจนพ้นช่วงพัก ไม่นับเป็นครั้งที่ล้ม
    if (error.code === 'ALL_BUSY') {
      run.requests -= 1;
      for (const c of picked) await chapterRepo.requeue(c.id);
      const until = Math.max(Date.now() + 30_000, error.busyUntil ?? 0);
      state.waiting = { seriesId, until, reason: 'busy' };
      run.lastError = response.error;
      return 'wait';
    }
    // ล่มชั่วคราว/ขาดการเชื่อมต่อ → รอแล้วลองใหม่ (ติดกันเกินกำหนด = ถือว่าตอนนั้นล้ม)
    const transient =
      response.status === 503 || error.code === 'MODEL_TIMEOUT' || ([500, 502, 503, 504].includes(error.status) && !error.code) || /เชื่อมต่อ/.test(response.error);
    run.transient = (run.transient ?? 0) + 1;
    if (transient && run.transient <= MAX_TRANSIENT) {
      for (const c of picked) await chapterRepo.requeue(c.id);
      state.waiting = { seriesId, until: Date.now() + TRANSIENT_WAIT_MS, reason: 'busy' };
      run.lastError = response.error;
      return 'wait';
    }
    // รวดแล้วล้ม (เช่น ถูกบล็อก) → แยกแปลเดี่ยวทีละตอน จะได้รู้ว่าติดตอนไหน
    if (picked.length > 1) {
      for (const c of picked) {
        state.singleOnly.add(c.id);
        await chapterRepo.requeue(c.id);
      }
      run.lastError = response.error;
      return 'continue';
    }
    await chapterRepo.markFailed(picked[0].id, response.error);
    state.singleOnly.delete(picked[0].id);
    run.failed += 1;
    run.lastError = response.error;
    run.transient = 0;
    return 'continue';
  } finally {
    state.abort = null;
    state.current = null;
  }
}

async function loop() {
  try {
    for (;;) {
      state.again = false;
      const seriesId = await chapterRepo.nextQueuedSeries();
      if (seriesId === null) break;
      const outcome = await runOnce(seriesId);
      if (outcome === 'wait') {
        schedule(state.waiting.until - Date.now());
        break;
      }
      if (outcome === 'stop') break;
    }
  } catch (error) {
    console.error('คิวแปลสะดุด', error);
  } finally {
    // รอบของเรื่องที่คิวหมดแล้วและไม่ได้รออยู่ = จบรอบ (เก็บผลไว้ให้หน้าเว็บอ่านได้จนกว่าจะเริ่มรอบใหม่)
    finishIdle();
    if (state.again && !state.timer) {
      state.again = false;
      start();
    }
  }
}

// เริ่มทำงาน (เรียกซ้ำได้ ถ้ากำลังทำอยู่หรือรอเวลาอยู่ก็ไม่ทำอะไร)
// ลูปดูเองว่ามีคิวไหม (ไม่มี = จบทันที)
function start() {
  if (state.running) state.again = true;
  if (state.running || state.timer) return;
  state.running = true;
  state.waiting = null;
  loop(); // ไม่รอ: ลูปคิวทำงานเบื้องหลัง จบเองและดัก error ข้างในแล้ว
}

// เพิ่มเข้าคิว ids = null → ทุกตอนที่ยังไม่แปล · คืนจำนวนที่เพิ่ม
async function enqueue(seriesId, ids = null) {
  const added = await chapterRepo.enqueue(seriesId, ids);
  if (added) {
    const run = runOf(seriesId);
    const { queued, translating } = await chapterRepo.queueCounts(seriesId);
    // เริ่มรอบใหม่ถ้าคิวของเรื่องนี้ว่างอยู่ก่อนหน้า
    if (queued + translating === added) Object.assign(run, { total: 0, done: 0, failed: 0, requests: 0, lastError: null, transient: 0 });
    run.total += added;
    // กดเพิ่มคิวระหว่างรอ Gemini ที่ปิดไว้/ล่ม → ลองใหม่เลย (ระหว่างรอโควตาไม่ต้อง เดี๋ยวก็ชนอีก)
    if (state.waiting && state.waiting.reason !== 'quota') {
      clearTimeout(state.timer);
      state.timer = null;
      state.waiting = null;
    }
  }
  start();
  return added;
}

// ยกเลิกคิวของเรื่อง: เอาตอนที่รอออก + หยุดคำขอที่กำลังยิงอยู่ (ถ้าเป็นของเรื่องนี้)
async function cancel(seriesId) {
  const removed = await chapterRepo.dequeueAll(seriesId);
  if (state.current?.seriesId === seriesId) state.abort?.abort();
  if (state.waiting?.seriesId === seriesId) {
    clearTimeout(state.timer);
    state.timer = null;
    state.waiting = null;
    start(); // เรื่องอื่นอาจมีคิวรออยู่
  }
  state.runs.delete(seriesId);
  return removed;
}

// สถานะคิวของเรื่อง สำหรับหน้าเว็บ
async function status(seriesId) {
  const { queued, translating } = await chapterRepo.queueCounts(seriesId);
  const run = state.runs.get(seriesId) ?? { total: 0, done: 0, failed: 0, requests: 0, lastError: null };
  const untranslated = await chapterRepo.listUntranslated(seriesId);
  const mine = (s) => s?.seriesId === seriesId;
  let phase = 'idle';
  if (mine(state.current)) phase = 'translating';
  else if (mine(state.waiting)) phase = state.waiting.reason === 'quota' ? 'waiting_quota' : state.waiting.reason === 'disabled' ? 'stopped' : 'waiting_retry';
  else if (queued) phase = state.current || state.waiting ? 'waiting_other' : 'queued';
  const queuedLengths = (await chapterRepo.listQueued(seriesId)).map((c) => c.sourceText.length);
  return {
    phase,
    queued,
    translating,
    current: mine(state.current) ? { chapterIds: state.current.chapterIds, mode: state.current.mode, startedAt: state.current.startedAt } : null,
    resumeAt: mine(state.waiting) ? state.waiting.until : null,
    run: { total: Math.max(run.total, run.done + run.failed + queued + translating), done: run.done, failed: run.failed, requests: run.requests, lastError: run.lastError },
    // บอกล่วงหน้า: ตอนในคิวต้องใช้อีกกี่คำขอ / ถ้ากดแปลทุกตอนที่ยังไม่แปลต้องใช้กี่คำขอ
    estimate: {
      queuedRequests: estimateRequests(queuedLengths),
      untranslated: untranslated.length,
      untranslatedRequests: estimateRequests(untranslated.map((c) => c.sourceLength)),
    },
    batchSize: BATCH_SIZE,
  };
}

// สำหรับ test: รอจนคิวว่าง/หยุดรอ
function whenIdle() {
  if (!state.running) return Promise.resolve();
  return new Promise((resolve) => state.idleWaiters.push(resolve));
}

// สำหรับ test: ล้างสถานะในหน่วยความจำ
function reset() {
  clearTimeout(state.timer);
  state.timer = null;
  state.waiting = null;
  state.singleOnly.clear();
  state.runs.clear();
}

// กำลังแปลตอนนี้อยู่ในคิวไหม (ลบตอน/เรื่อง → หยุด)
function stopChapter(chapterId) {
  if (state.current?.chapterIds.includes(chapterId)) state.abort?.abort();
}

module.exports = { stopChapter, start, enqueue, cancel, status, whenIdle, reset, estimateRequests, pickBatch, BATCH_SIZE, BATCH_MAX_CHARS };
