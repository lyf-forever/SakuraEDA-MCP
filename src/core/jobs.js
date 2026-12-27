// ⚡ 电小樱 · 后台任务：长流程（auto_design）超过工具调用等待时间后继续在后台跑，用 job_status / SSE 跟进
import { uid, nowIso } from './util.js';

const jobs = new Map(); // id -> job

/**
 * 创建并启动任务。fn(job) 为任务体；job.step(name, ok, summary) 记录步骤，job.progress(p, label) 更新进度。
 * 返回 job：{ id, name, status: running|done|error|cancelled, progress, steps[], result, error, createdAt, endedAt, promise }
 */
export function createJob(name, fn, { hub } = {}) {
  const job = { id: uid(8), name, status: 'running', p: 0, label: '', steps: [], result: null, error: null, createdAt: nowIso(), endedAt: null, cancelRequested: false };
  job.progress = (p, label) => { job.p = Math.max(0, Math.min(1, p)); if (label) job.label = label; if (hub) hub.emit('job', publicJob(job)); };
  job.step = (step, ok, summary, extra = {}) => { const s = { step, ok, summary, ms: 0, t: nowIso(), ...extra }; job.steps.push(s); if (hub) hub.log('job.step', `${ok === false ? '❌' : '✅'} ${step}${summary ? '：' + summary : ''}`, { jobId: job.id }); return s; };
  job.cancel = () => { job.cancelRequested = true; };
  job.throwIfCancelled = () => { if (job.cancelRequested) { const e = new Error('任务已取消'); e.code = 'JOB_CANCELLED'; throw e; } };
  jobs.set(job.id, job);
  if (jobs.size > 30) jobs.delete(jobs.keys().next().value);
  const t0 = Date.now();
  job.promise = Promise.resolve().then(() => fn(job)).then((result) => { job.result = result ?? null; job.status = job.cancelRequested ? 'cancelled' : 'done'; }).catch((e) => { job.error = e.message; job.stack = e.stack; job.status = e.code === 'JOB_CANCELLED' ? 'cancelled' : 'error'; if (hub) hub.log('job', `💥 任务失败：${e.message}`, { jobId: job.id }); }).finally(() => { job.endedAt = nowIso(); job.durationMs = Date.now() - t0; job.p = 1; if (hub) hub.emit('job', publicJob(job)); });
  return job;
}

export function publicJob(job, { withResult = true } = {}) {
  if (!job) return null;
  const { id, name, status, label, steps, error, createdAt, endedAt, durationMs } = job;
  return { id, name, status, progress: job.p, label, steps, error, createdAt, endedAt, durationMs, result: withResult && job.status !== 'running' ? job.result : undefined };
}
export const getJob = (id) => jobs.get(id) || null;
export const listJobs = () => [...jobs.values()].map((j) => publicJob(j, { withResult: false })).reverse();
/** 最多等待 ms；超时返回 null（任务继续后台运行） */
export function waitJob(job, ms) {
  if (job.status !== 'running') return Promise.resolve(job);
  return new Promise((resolve) => { let done = false; const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, ms); job.promise.finally(() => { clearTimeout(timer); if (!done) { done = true; resolve(job); } }); });
}
