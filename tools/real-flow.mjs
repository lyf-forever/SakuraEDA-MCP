// 真实 EDA 分步验证（不含 auto_design，便于排查）：建工程→放件→连线→DRC→板框→导入→板信息
import { loadConfig } from '../src/config.js';
import { createCtx } from '../src/server.js';
import { callTool } from '../src/tools/registry.js';
import fs from 'node:fs';
const ctx = createCtx(loadConfig({ transport: process.env.SK_TRANSPORT || 'cli', hub: { enabled: false }, dataDir: process.env.SK_DATA }));
const spec = JSON.parse(fs.readFileSync(new URL('../examples/esp32c3-mini.json', import.meta.url), 'utf8'));
const step = async (name, args) => { const t0 = Date.now(); const r = await callTool(ctx, name, args); console.log(`\n== ${name} (${Date.now() - t0}ms) ok=${r.ok !== false}`); console.log(JSON.stringify(r).slice(0, 700)); return r; };
const name = 'sakura-flow-' + Date.now().toString(36).slice(-4);
await step('project_create', { name, friendly_name: '流程验证-' + name.slice(-4) });
await step('sch_place_components', { items: spec.components.map((c) => ({ designator: c.designator, lcsc: c.lcsc, name: c.name, value: c.value })), cols: 4 });
for (const n of spec.nets) await step('sch_connect_net', { net: n.name, pins: n.pins.map((p) => ({ designator: p.designator, pin: p.pin })) });
await step('sch_no_connect', { all_unused: true });
await step('sch_run_drc', {});
await step('pcb_set_board_outline', { width_mm: 55, height_mm: 32 });
await step('pcb_import_changes', {});
await step('pcb_board_info', {});
