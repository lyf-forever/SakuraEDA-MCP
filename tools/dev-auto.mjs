// 开发用：模拟器里跑 auto_design 全流程
import { makePair, call } from './smoke.mjs';
const { client } = await makePair({ dataDir: process.env.SK_DATA || undefined });
const t0 = Date.now();
const r = await call(client, 'auto_design', { spec_file: 'examples/esp32c3-mini.json', firmware_file: undefined });
const j = r.json;
console.log('isError', r.isError, 'ms', Date.now() - t0, 'ok', j?.ok, 'running', j?.running);
for (const s of j?.steps || j?.job?.steps || []) console.log(`  ${s.skipped ? '⏭' : s.ok ? '✅' : '❌'} ${s.step.padEnd(10)} ${s.ms}ms  ${s.summary || ''}${s.extra ? '' : ''}`);
if (j?.error) console.log('ERROR', j.error, j.failedStep);
console.log('warnings', j?.warnings); console.log('health', j?.health?.score, j?.health?.grade); console.log('fixes', (j?.fixes || []).slice(0, 6).map((f) => `${f.level}:${f.id} ${f.text?.slice(0, 50)}`));
console.log('artifacts', j?.artifacts); console.log('exports', j?.exports); console.log('next', j?.next);
if (j?.job && j.running) { const st = await call(client, 'job_status', { id: j.job.id, wait_ms: 40000 }); const jj = st.json?.job; console.log('job', jj?.status, jj?.error); for (const s of jj?.steps || []) console.log(`  ${s.skipped ? '⏭' : s.ok ? '✅' : '❌'} ${s.step.padEnd(10)} ${s.summary || ''}`); console.log(JSON.stringify(jj?.result?.warnings), jj?.result?.health?.score); }
if (j?.failedStep) { const { getJob } = await import('../src/core/jobs.js'); const jb = getJob(j.job?.id || j.failedStep?.jobId || ''); }
