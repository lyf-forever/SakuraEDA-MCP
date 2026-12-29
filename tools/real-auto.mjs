// 真实 EDA 一键验收（保留在 tools/ 供用户复现）
//
// 用法：
//   node tools/real-auto.mjs               # 跑完自动清理测试工程（默认）
//   node tools/real-auto.mjs --keep        # 保留工程，方便手动打开看
//   node tools/real-auto.mjs --keep --no-clean
//   node tools/real-auto.mjs --cleanup-only # 不跑设计，只清理历史测试工程
//
// 环境变量：
//   SK_TRANSPORT=cli|sim   传输方式（默认 cli）
//   SK_DATA=...            数据目录（快照/回收站放这里）
//   SK_KEEP=1              等价于 --keep
import { loadConfig } from '../src/config.js';
import { createCtx } from '../src/server.js';
import { callTool } from '../src/tools/registry.js';
import { getJob, waitJob, publicJob } from '../src/core/jobs.js';
import fs from 'node:fs';

const argv = process.argv.slice(2);
const keep = argv.includes('--keep') || process.env.SK_KEEP === '1';
const cleanupOnly = argv.includes('--cleanup-only');
const noClean = argv.includes('--no-clean');

const ctx = createCtx(loadConfig({ transport: process.env.SK_TRANSPORT || 'cli', hub: { enabled: false }, dataDir: process.env.SK_DATA }));

/** 清理测试工程（只删 status=success 时由本脚本创建的那个） */
async function cleanupTestProject(name) {
  console.log('\n🧹 清理测试工程…');
  const r = await callTool(ctx, 'project_cleanup_execute', {
    dir: ctx.cfg.projectsDir,
    dry_run: false,
    clean_eda_records: true,
  });
  if (!r.ok) {
    console.log('⚠️ 清理未完全成功：', r.error || JSON.stringify(r.failed));
    if (r.edaRecords?.error) console.log('   EDA 记录：', r.edaRecords.error);
    return;
  }
  console.log(`✅ 已删除 ${r.deletedCount} 个测试工程，释放 ${r.freedMB} MB`);
  if (r.backup) console.log(`   回收站：${r.backup.dir}`);
  if (r.edaRecords?.removed != null) console.log(`   EDA 最近记录：删除 ${r.edaRecords.removed} 条，剩 ${r.edaRecords.remaining} 条`);
}

if (cleanupOnly) {
  await cleanupTestProject(null);
  process.exit(0);
}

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

if (keep || noClean) {
  console.log(`\n📁 已保留工程：${spec.name}（--keep 模式；要清理跑 node tools/real-auto.mjs --cleanup-only）`);
} else {
  await cleanupTestProject(spec.name);
}
