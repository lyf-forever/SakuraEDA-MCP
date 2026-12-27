// 真实 EDA 当前板状态速查：tracks / unrouted / DRC / 健康分
import { loadConfig } from '../src/config.js';
import { createCtx } from '../src/server.js';
import { callTool } from '../src/tools/registry.js';
const ctx = createCtx(loadConfig({ transport: process.env.SK_TRANSPORT || 'cli', hub: { enabled: false }, dataDir: process.env.SK_DATA }));
const info = await callTool(ctx, 'project_info', {});
console.log('工程:', info.project?.name);
const b = await callTool(ctx, 'pcb_board_info', {});
console.log('板子:', JSON.stringify(b.outlineMm), '器件', b.components);
const t = await callTool(ctx, 'pcb_get_tracks', {}); console.log('走线', JSON.stringify(t.counts || {}));
const u = await callTool(ctx, 'pcb_unrouted', {}); console.log('未布线', u.total);
const d = await callTool(ctx, 'pcb_run_drc', {}); console.log('DRC passed=' + d.passed, 'count=' + d.count, 'noConnection=' + d.noConnection, JSON.stringify(d.byRule));
const h = await callTool(ctx, 'design_health', {}); console.log('健康分', h.score, h.grade);
