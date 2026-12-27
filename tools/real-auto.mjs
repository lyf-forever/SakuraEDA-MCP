// 真实 EDA 一键验收（保留在 tools/ 供用户复现）
import { loadConfig } from '../src/config.js';
import { createCtx } from '../src/server.js';
import { callTool } from '../src/tools/registry.js';
import { getJob, waitJob, publicJob } from '../src/core/jobs.js';
import fs from 'node:fs';

const ctx = createCtx(loadConfig({ transport: process.env.SK_TRANSPORT || 'cli', hub: { enabled: false }, dataDir: process.env.SK_DATA }));
const spec = JSON.parse(fs.readFileSync(new URL('../examples/esp32c3-mini.json', import.meta.url), 'utf8'));
spec.name = 'sakura-auto-' + Date.now().toString(36).slice(-4);
spec.title = 'ESP32-C3 迷你开发板（实测）';
spec.firmware = { effects: spec.firmware.effects };
spec.no_connect_unused = true;

const t0 = Date.now();
const r = await callTool(ctx, 'auto_design', { spec, wait_ms: 2000 });
console.log('kick', r.ok, r.running, r.job?.id);
const job = getJob(r.job?.id);
if (!job) { console.log('no job'); process.exit(1); }
await waitJob(job, 900000);
const pj = publicJob(job);
console.log('=== status', pj.status, 'err', pj.error, 'dur', Math.round((Date.now() - t0) / 1000), 's');
for (const s of pj.steps || []) console.log(`  ${s.skipped ? '⏭' : s.ok !== false ? '✅' : '❌'} ${String(s.step).padEnd(11)} ${String(s.summary || '').slice(0, 100)}`);
const res = pj.result || {};
console.log('health', res.health?.score, res.health?.grade);
console.log('warnings', JSON.stringify(res.warnings));
console.log('exports', JSON.stringify(res.exports));
