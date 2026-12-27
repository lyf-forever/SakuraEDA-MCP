// ⚡ 电小樱 · PCB 工具（布局规划/效果图/审批/执行、布线、覆铜、DRC 自修复、导出）。工具层用 mm，内部换算成 mil。
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { tool, zz, TOOLS } from './registry.js';
import * as T from '../eda/pcb.js';
import { mmToMil, milToMm, artifactsDir } from '../core/util.js';
import { planLayout, fromPcbComponents } from '../core/layout/planner.js';
import { renderPlanPng, renderPlanSvg } from '../core/layout/preview.js';
import { publish } from '../core/publish.js';
import { analyzePcbLayout, withSizes } from '../core/health.js';
import { classifyNet } from '../core/knowledge/rules.js';

const mm = z.number().describe('mm');
const MIL = mmToMil(1);
import { sharedState as state } from './registry.js';

async function pcbComps(ctx, { withPads = true, designators } = {}) { const r = await ctx.transport.invoke(T.T_pcbGetComponents, { withPads, designators }); return r.components || []; }
async function boardInfo(ctx) { const r = await ctx.transport.invoke(T.T_pcbBoardInfo); return r; }
async function nets(ctx) { const r = await ctx.transport.invoke(T.T_pcbGetNets); return r.nets || []; }
function buildNets(comps) { const m = new Map(); for (const c of comps) for (const p of c.pads || []) if (p.net) { if (!m.has(p.net)) m.set(p.net, []); m.get(p.net).push({ designator: c.designator, number: p.number }); } return [...m].map(([name, pins]) => ({ name, pins })); }
/** 收集规划器输入 */
async function gather(ctx) {
  const comps = await pcbComps(ctx, { withPads: true }); const bi = await boardInfo(ctx); const ns = buildNets(comps);
  const o = bi.outline; const board = o ? { wMm: o.widthMil / MIL, hMm: o.heightMil / MIL, marginMm: 2 } : { wMm: 60, hMm: 40, marginMm: 2 };
  const input = fromPcbComponents(comps, { wMm: board.wMm, hMm: board.hMm, marginMm: 2 });
  input.nets = ns; input.board = board;
  return { comps, bi, nets: ns, outline: o, board, input };
}

tool('pcb_open', { title: '打开 PCB', group: 'pcb', description: '打开并激活板子的 PCB 文档（后续 PCB 操作都需要）', schema: { board: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_pcbGetComponents, { withPads: false, limit: 1 }); ctx.hub.current.pcbUuid = r.pcb; return { ok: true, pcb: r.pcb, components: r.total }; } });
tool('pcb_board_info', { title: 'PCB 板子信息', group: 'pcb', readOnly: true, description: '返回板框尺寸、层数/铜层、器件数（顶层/底层）', schema: {}, async run(ctx) { const r = await boardInfo(ctx); ctx.hub.current.pcb = { outline: r.outline ? { wMm: +(r.outline.widthMil / MIL).toFixed(2), hMm: +(r.outline.heightMil / MIL).toFixed(2) } : null, layers: r.copperLayers?.length, components: r.components }; return { ...r, outlineMm: r.outline ? { wMm: +(r.outline.widthMil / MIL).toFixed(2), hMm: +(r.outline.heightMil / MIL).toFixed(2) } : null }; } });
tool('pcb_set_board_outline', { title: '设置板框', group: 'pcb', description: '画矩形板框（mm）或自定义多边形（points_mm，自动闭合）。会清除旧板框', schema: { width_mm: mm.optional(), height_mm: mm.optional(), origin_mm: z.tuple([z.number(), z.number()]).optional().describe('左下角(mil→mm 坐标)，默认 (0,0)'), points_mm: z.array(z.tuple([z.number(), z.number()])).optional(), clear: z.boolean().optional().describe('是否清除旧板框（默认 true）') }, async run(ctx, a) { let args; if (a.points_mm) args = { points: a.points_mm.flatMap(([x, y]) => [mmToMil(x), mmToMil(y)]), clear: a.clear !== false }; else args = { width: mmToMil(a.width_mm || 60), height: mmToMil(a.height_mm || 40), x: mmToMil((a.origin_mm || [0, 0])[0]), y: mmToMil((a.origin_mm || [0, 0])[1]), clear: a.clear !== false }; const r = await ctx.transport.invoke(T.T_pcbSetOutline, args); ctx.hub.log('pcb', `▭ 板框 ${a.points_mm ? '多边形' : `${a.width_mm}×${a.height_mm}mm`}`); return { ...r, tip: 'pcb_import_changes 把原理图器件同步过来' }; } });
tool('pcb_import_changes', { title: '从原理图导入变更', group: 'pcb', description: '把原理图的器件/网络同步到 PCB（新增器件会在板外排成一列，之后用 pcb_layout_plan 摆放）', schema: {}, async run(ctx) { const r = await ctx.transport.invoke(T.T_pcbImport); ctx.hub.log('pcb', `⇒ 导入变更：${r.components} 器件`); return { ...r, tip: '下一步 pcb_layout_plan + pcb_layout_preview 先看效果图' }; } });
tool('pcb_get_components', { title: '读取 PCB 器件', group: 'pcb', readOnly: true, description: '返回 PCB 器件位置/层/旋转/封装与焊盘（含焊盘网络、坐标）', schema: { designators: z.array(z.string()).optional(), with_pads: z.boolean().optional() }, async run(ctx, a) { const list = await pcbComps(ctx, { withPads: a.with_pads !== false, designators: a.designators }); return { ok: true, count: list.length, components: list.map((c) => ({ ...c, x_mm: +(c.x / MIL).toFixed(3), y_mm: +(c.y / MIL).toFixed(3), pads: c.pads?.map((p) => ({ number: p.number, net: p.net, x_mm: +(p.x / MIL).toFixed(3), y_mm: +(p.y / MIL).toFixed(3), hole_mm: p.hole ? +(p.hole / MIL).toFixed(3) : 0 })) })) }; } });
tool('pcb_get_nets', { title: '读取 PCB 网络', group: 'pcb', readOnly: true, description: '返回 PCB 网络列表与焊盘数', schema: {}, async run(ctx) { const r = await ctx.transport.invoke(T.T_pcbGetNets); ctx.hub.current.nets = r.total; return r; } });
tool('pcb_get_tracks', { title: '读取走线/过孔', group: 'pcb', readOnly: true, description: '返回走线（按层）、过孔、板框段，以及最小线宽统计', schema: { net: z.string().optional(), layer: z.number().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_pcbGetTracks, { net: a.net, layer: a.layer }); const widths = r.lines.map((l) => l.width).filter((x) => x > 0); return { ok: true, counts: r.counts, byLayer: r.byLayer, minTraceMil: widths.length ? Math.min(...widths) : undefined, minViaMm: r.vias.length ? +Math.min(...r.vias.map((v) => v.hole / MIL)).toFixed(3) : undefined, lines: r.lines.slice(0, 500).map((l) => ({ ...l, width_mm: +(l.width / MIL).toFixed(3) })), vias: r.vias.slice(0, 300).map((v) => ({ ...v, hole_mm: +(v.hole / MIL).toFixed(3), diameter_mm: +(v.diameter / MIL).toFixed(3) })), outlineSegments: r.boardOutline?.length }; } });
tool('pcb_unrouted', { title: '未布线统计', group: 'pcb', readOnly: true, description: '飞线（未连接）数量，按网络分组', schema: {}, async run(ctx) { const r = await ctx.transport.invoke(T.T_pcbRatlines); ctx.hub.current.unrouted = r.supported === false ? undefined : r.total; return r; } });
tool('pcb_move_components', { title: '移动/旋转/翻层器件', group: 'pcb', description: '批量移动器件（mm 坐标，坐标系同 EDA）、旋转、切到底层、锁定', schema: { moves: z.array(z.object({ designator: z.string(), x_mm: mm.optional(), y_mm: mm.optional(), rotation: z.number().optional(), layer: z.number().optional().describe('1=顶层 2=底层'), lock: z.boolean().optional() })) }, async run(ctx, a) { const moves = a.moves.map((m) => { const o = { ...m }; if (m.x_mm !== undefined) o.x = mmToMil(m.x_mm); if (m.y_mm !== undefined) o.y = mmToMil(m.y_mm); delete o.x_mm; delete o.y_mm; return o; }); const r = await ctx.transport.invoke(T.T_pcbMove, { moves }); ctx.hub.track('pcbMoves', r.moved); return r; } });

tool('pcb_layout_plan', {
  title: '⚡智能布局规划', group: 'pcb', readOnly: true,
  description: '⚡ 用电小樱的布局引擎生成建议位置（不改动 PCB）：按网络亲和度分模块、IC 居中、去耦贴电源脚、晶振靠近、连接器靠边、LED/按键靠板边、消解重叠，并给出 HPWL/利用率/可布线性指标与每个器件的摆放理由。先用它+pcb_layout_preview 出效果图给人审，再 pcb_apply_layout 执行。',
  schema: { constraints: z.object({ edges: z.record(z.string()).optional().describe('连接器边 {J1:"left",J2:"right"}'), fixed: z.record(z.object({ x_mm: mm, y_mm: mm, rotation: z.number().optional() })).optional().describe('固定位置 {H1:{x_mm:3,y_mm:3}}'), keepouts: z.array(z.object({ x_mm: mm, y_mm: mm, w_mm: mm, h_mm: mm })).optional(), threshold: z.number().optional(), max_modules: z.number().optional(), tries: z.number().optional() }).optional(), board_mm: z.tuple([z.number(), z.number()]).optional().describe('板尺寸（未画板框时指定）'), seed: z.number().optional().describe('随机种子（同种子结果可复现）'), apply_suggestions: z.array(z.object({ designator: z.string(), x_mm: mm, y_mm: mm, rotation: z.number().optional() })).optional().describe('把 AI/人工建议的位置作为固定点') },
  async run(ctx, a) {
    const g = await gather(ctx);
    if (!g.comps.length) return { ok: false, error: 'PCB 没有器件：先 pcb_import_changes' };
    if (a.board_mm) { g.input.board = { wMm: a.board_mm[0], hMm: a.board_mm[1], marginMm: 2 }; g.board = g.input.board; }
    const C = { ...(a.constraints || {}) };
    if (a.apply_suggestions?.length) { C.fixed = { ...(C.fixed || {}) }; for (const s of a.apply_suggestions) C.fixed[s.designator] = { x: s.x_mm, y: s.y_mm, rotation: s.rotation || 0 }; }
    if (C.keepouts) C.keepouts = C.keepouts.map((k) => ({ x: k.x_mm ?? k.x, y: k.y_mm ?? k.y, wMm: k.w_mm ?? k.wMm, hMm: k.h_mm ?? k.hMm }));
    if (C.fixed) C.fixed = Object.fromEntries(Object.entries(C.fixed).map(([d, f]) => [d, { x: f.x_mm ?? f.x, y: f.y_mm ?? f.y, rotation: f.rotation || 0 }]));
    const plan = planLayout({ components: g.input.components, nets: g.input.nets, board: g.input.board, constraints: C, seed: a.seed ?? 7 });
    plan._netPins = new Map(g.input.nets.map((n) => [n.name, n.pins])); plan.constraints = C;
    state.lastPlan = plan; ctx.hub.current.lastPlan = { hpwl: plan.metrics.hpwlMm, overlaps: plan.metrics.overlaps, utilization: plan.metrics.utilization };
    ctx.hub.log('pcb', `🧠 布局规划：${plan.modules.length} 模块 / HPWL ${plan.metrics.hpwlMm}mm`);
    return { ok: true, modules: plan.modules, metrics: plan.metrics, warnings: plan.warnings, placements: plan.placements.map((p) => ({ ...p, reason: p.reason })), tip: 'pcb_layout_preview 生成效果图（可发布到手机/网站并等待审批）→ pcb_apply_layout 执行' };
  },
});

tool('pcb_layout_preview', {
  title: '布局效果图', group: 'pcb', readOnly: true,
  description: '🖼️ 渲染“预期布局效果图”（PNG+SVG）：默认用最近一次 pcb_layout_plan（没有就现算），可发布到控制台/手机端/个人网站，并可发起审批（手机点批准后再 pcb_apply_layout）。返回图片。',
  schema: { plan: z.any().optional().describe('自定义 placements（可省略）'), publish: z.boolean().optional().describe('发布到网站/控制台/手机（默认 true）'), request_approval: z.boolean().optional().describe('发起手机端审批（默认 false）'), title: z.string().optional(), ai_review: z.boolean().optional().describe('调用 AI 视觉评审布局（需配置 AI）'), dark: z.boolean().optional() },
  async run(ctx, a) {
    let plan = state.lastPlan;
    if (a.plan?.placements) plan = { ...a.plan, board: a.plan.board || { wMm: 60, hMm: 40, marginMm: 2 }, metrics: a.plan.metrics || { hpwlMm: 0, avgNetLenMm: 0, utilization: 0, overlaps: 0, routability: 1 }, modules: a.plan.modules || [], netIndex: a.plan.netIndex || [], constraints: {} };
    if (!plan) { const t = TOOLS.find((x) => x.name === 'pcb_layout_plan'); const r = await t.run(ctx, {}); if (!r.ok) return r; plan = state.lastPlan; }
    const title = a.title || `${ctx.hub.current.project || 'PCB'} 预期布局`;
    const png = renderPlanPng(plan, { subtitle: title, dark: a.dark !== false }); const svg = renderPlanSvg(plan, { title });
    const dir = artifactsDir(ctx.cfg.dataDir, ctx.hub.current.project || 'default'); fs.mkdirSync(dir, { recursive: true }); const file = path.join(dir, `layout_preview_${Date.now()}.png`); fs.writeFileSync(file, png); fs.writeFileSync(file.replace(/\.png$/, '.svg'), svg);
    ctx.hub.track('previews'); ctx.hub.current.lastPreview = { title, file };
    let pub = null, approval = null, ai = null;
    if (a.publish !== false) pub = publish(ctx, { project: ctx.hub.current.project || 'default', type: 'layout-preview', title, summary: `HPWL ${plan.metrics.hpwlMm}mm · 利用率 ${(plan.metrics.utilization * 100).toFixed(0)}% · 重叠 ${plan.metrics.overlaps}`, files: [{ name: 'layout_preview.png', buffer: png }, { name: 'layout_preview.svg', buffer: Buffer.from(svg) }, { name: 'layout_plan.json', string: JSON.stringify({ placements: plan.placements, modules: plan.modules, metrics: plan.metrics }, null, 1), mime: 'application/json' }], meta: { metrics: plan.metrics, modules: plan.modules }, pushText: `HPWL ${plan.metrics.hpwlMm}mm · 利用率 ${(plan.metrics.utilization * 100).toFixed(0)}%` });
    if (a.ai_review && ctx.ai?.configured) { const { suggestLayout } = await import('../core/ai/advisor.js'); try { ai = await suggestLayout(ctx.ai, { placements: plan.placements, metrics: plan.metrics, board: plan.board, previewPngB64: png.toString('base64'), constraints: plan.constraints }); ctx.hub.track('aiCalls'); } catch (e) { ai = { ok: false, error: e.message }; } }
    if (a.request_approval) { approval = ctx.hub.requestApproval('layout', title, { plan: { modules: plan.modules, metrics: plan.metrics }, previewUrl: pub?.artifactId }); ctx.hub.current.pendingApproval = approval.id; }
    return { ok: true, title, file, svg: file.replace(/\.png$/, '.svg'), pngB64: png.toString('base64'), image: png.toString('base64'), imageContent: true, metrics: plan.metrics, warnings: plan.warnings, modules: plan.modules.map((m) => ({ name: m.name, members: m.members.length })), published: pub ? { site: pub.urls, artifactId: pub.artifactId } : null, approval, aiReview: ai, tip: approval ? `审批已发起（id=${approval.id}）：手机端批准后调用 approval_wait / pcb_apply_layout；打回可用 pcb_layout_plan(apply_suggestions=AI建议)` : '满意就 pcb_apply_layout 执行到 PCB' };
  },
});

tool('pcb_apply_layout', {
  title: '执行布局', group: 'pcb',
  description: '把最近一次 pcb_layout_plan 的建议位置写入 PCB（可先 approval_id 等手机端批准）。坐标系：原点=板框左下角，y 向上',
  schema: { approval_id: z.string().optional().describe('审批 id（若已发起审批，须已批准）'), plan: z.any().optional().describe('自定义 placements（mm，板框左下角为原点）'), y_axis: z.enum(['up', 'down']).optional().describe('默认 up；若发现上下颠倒改为 down'), exclude: z.array(z.string()).optional().describe('不移动的位号') },
  async run(ctx, a) {
    if (a.approval_id) { const ap = ctx.hub.approvals.get(a.approval_id); if (!ap) return { ok: false, error: '审批不存在' }; if (ap.status === 'pending') return { ok: false, error: '审批尚未决定：用 approval_wait 等待，或让用户在手机/控制台点批准' }; if (ap.status === 'rejected') return { ok: false, error: `审批被打回：${ap.note || '无备注'}` }; }
    const plan = a.plan?.placements ? a.plan : state.lastPlan; if (!plan) return { ok: false, error: '没有布局方案：先 pcb_layout_plan' };
    const bi = await boardInfo(ctx); const o = bi.outline; if (!o && !a.plan?.board) return { ok: false, error: '没有板框：先 pcb_set_board_outline' };
    const H = (o ? o.heightMil / MIL : plan.board.hMm);
    const moves = [];
    const lockedInEda = new Set((await pcbComps(ctx, { withPads: false })).filter((c) => c.locked).map((c) => c.designator));
    for (const p of plan.placements) { if (lockedInEda.has(p.designator) || (a.exclude || []).includes(p.designator)) continue; const x = (o ? o.xMin : 0) + mmToMil(p.xMm); const y = (o ? o.yMin : 0) + mmToMil(a.y_axis === 'down' ? H - p.yMm : p.yMm); moves.push({ designator: p.designator, x, y, rotation: p.rotation || 0, layer: p.layer || 1 }); }
    for (let i = 0; i < moves.length; i += 100) await ctx.transport.invoke(T.T_pcbMove, { moves: moves.slice(i, i + 100) });
    ctx.hub.track('pcbMoves', moves.length); ctx.hub.log('pcb', `📦 应用布局 ${moves.length} 器件`);
    if (a.approval_id) ctx.hub.log('approval', `✅ 已按审批 ${a.approval_id} 执行布局`);
    return { ok: true, moved: moves.length, board: o ? { wMm: +(o.widthMil / MIL).toFixed(1), hMm: +(o.heightMil / MIL).toFixed(1) } : plan.board, tip: 'pcb_copper_pour(GND) → pcb_auto_route → pcb_run_drc' };
  },
});

tool('pcb_route_track', { title: '画走线', group: 'pcb', description: '按点画走线段（mm），layer 1=顶层 2=底层，width_mm 默认 0.25mm', schema: { net: z.string(), points_mm: z.array(z.tuple([z.number(), z.number()])).min(2), layer: z.number().optional(), width_mm: mm.optional() }, async run(ctx, a) { const pts = a.points_mm.map(([x, y]) => [mmToMil(x), mmToMil(y)]); const segs = []; for (let i = 1; i < pts.length; i++) segs.push({ net: a.net, layer: a.layer || 1, x1: pts[i - 1][0], y1: pts[i - 1][1], x2: pts[i][0], y2: pts[i][1], width: mmToMil(a.width_mm || 0.25) }); const r = await ctx.transport.invoke(T.T_pcbRoute, { segments: segs }); ctx.hub.track('routesRun'); return r; } });
tool('pcb_route_net', { title: '布线单个网络', group: 'pcb', description: '⚡ 用电小樱的简化布线器把一个网络的所有焊盘连起来（顶层 L 形，遇阻自动换底层+过孔）。复杂板子请用 pcb_auto_route（官方引擎）', schema: { net: z.string(), width_mm: mm.optional().describe('默认：电源 0.6mm / 信号 0.25mm'), clearance_mm: mm.optional().describe('避让间距，默认 0.3mm') }, async run(ctx, a) {
  const comps = await pcbComps(ctx, { withPads: true }); const pads = []; for (const c of comps) for (const p of c.pads || []) if (p.net === a.net) pads.push({ ...p, des: c.designator });
  if (pads.length < 2) return { ok: false, error: `网络 ${a.net} 的焊盘少于 2 个（${pads.length}）` };
  const info = classifyNet(a.net); const width = mmToMil(a.width_mm || (info.power ? 0.6 : 0.25)); const clr = mmToMil(a.clearance_mm || 0.3);
  const others = []; for (const c of comps) for (const p of c.pads || []) if (p.net !== a.net) others.push(p);
  const order = pads.slice().sort((p, q) => Math.hypot(p.x - pads[0].x, p.y - pads[0].y) - Math.hypot(q.x - pads[0].x, q.y - pads[0].y));
  const blocked = (x1, y1, x2, y2) => { const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 20); for (let i = 0; i <= steps; i++) { const x = x1 + (x2 - x1) * (i / Math.max(1, steps)), y = y1 + (y2 - y1) * (i / Math.max(1, steps)); for (const o of others) if (Math.abs(o.x - x) < clr + 15 && Math.abs(o.y - y) < clr + 15) return true; } return false; };
  const segs = [], vias = []; let prev = order[0];
  for (let i = 1; i < order.length; i++) { const cur = order[i]; const a1 = { x: cur.x, y: prev.y }, b1 = { x: prev.x, y: cur.y }; const L1 = !blocked(prev.x, prev.y, a1.x, a1.y) && !blocked(a1.x, a1.y, cur.x, cur.y); const L2 = !blocked(prev.x, prev.y, b1.x, b1.y) && !blocked(b1.x, b1.y, cur.x, cur.y);
    if (L1 || L2) { const mid = L1 ? a1 : b1; segs.push({ net: a.net, layer: 1, x1: prev.x, y1: prev.y, x2: mid.x, y2: mid.y, width }, { net: a.net, layer: 1, x1: mid.x, y1: mid.y, x2: cur.x, y2: cur.y, width }); }
    else { segs.push({ net: a.net, layer: 2, x1: prev.x, y1: prev.y, x2: a1.x, y2: a1.y, width }, { net: a.net, layer: 2, x1: a1.x, y1: a1.y, x2: cur.x, y2: cur.y, width }); vias.push({ net: a.net, x: prev.x, y: prev.y }, { net: a.net, x: cur.x, y: cur.y }); }
    prev = cur; }
  await ctx.transport.invoke(T.T_pcbRoute, { segments: segs }); if (vias.length) await ctx.transport.invoke(T.T_pcbVia, { vias });
  ctx.hub.track('routesRun'); ctx.hub.log('pcb', `🛤️ 布线 ${a.net}：${segs.length} 段 / ${vias.length} 过孔`);
  return { ok: true, net: a.net, pads: pads.length, segments: segs.length, vias: vias.length, layers: segs.some((s) => s.layer === 2) ? [1, 2] : [1] };
} });
tool('pcb_add_via', { title: '加过孔', group: 'pcb', description: '加过孔（mm）：hole 默认 0.3mm，diameter 默认 0.6mm', schema: { net: z.string().optional(), x_mm: mm, y_mm: mm, hole_mm: mm.optional(), diameter_mm: mm.optional() }, async run(ctx, a) { return ctx.transport.invoke(T.T_pcbVia, { vias: [{ net: a.net || '', x: mmToMil(a.x_mm), y: mmToMil(a.y_mm), hole: mmToMil(a.hole_mm || 0.3), diameter: mmToMil(a.diameter_mm || 0.6) }] }); } });
tool('pcb_delete_tracks', { title: '删除走线/过孔', group: 'pcb', description: '按网络删除走线与过孔，或 clear_routing=true 清空全部布线', schema: { net: z.string().optional(), clear_routing: z.boolean().optional() }, async run(ctx, a) { return ctx.transport.invoke(T.T_pcbDeleteTracks, { net: a.net, clearRouting: a.clear_routing }); } });
tool('pcb_auto_route', { title: '⚡自动布线（官方引擎）', group: 'pcb', description: '调用立创EDA官方自动布线（极速引擎 ULTRA_FAST，默认），可指定网络/线宽（电源/信号类），自动轮询到完成。只在 completed 时提交几何', schema: { engine: z.enum(['ultra', 'standard']).optional(), nets: z.array(z.string()).optional().describe('只布这些网络'), power_width_mm: mm.optional().describe('电源类线宽，默认 0.6mm'), signal_width_mm: mm.optional().describe('信号类线宽，默认 0.25mm'), power_nets: z.array(z.string()).optional().describe('视为电源的网络（默认按名称识别 GND/VCC/3V3/5V/VBUS/VIN…）'), timeout_s: z.number().optional().describe('布线超时秒数，默认 1200（真实 EDA 极速引擎跑 30 轮迭代约 1~3 分钟）'), corner_45: z.boolean().optional() }, async run(ctx, a) {
  const all = await nets(ctx); const names = all.map((n) => n.name).filter(Boolean); const pw = a.power_width_mm ? mmToMil(a.power_width_mm) : null; const sw = a.signal_width_mm ? mmToMil(a.signal_width_mm) : null;
  const powerList = (a.power_nets || names.filter((n) => classifyNet(n).power)); const signalList = names.filter((n) => !powerList.includes(n));
  const classes = []; if (pw) classes.push({ name: 'PWR', nets: powerList, width: pw }); if (sw) classes.push({ name: 'SIG', nets: signalList, width: sw });
  // 注意：class 只用于事后提示；不要把 engineConfig 传给官方引擎（真实 EDA 上会导致 0 走线）
  const props = {}; if (a.nets?.length) props.RoutingNets = a.nets;
  const r = await ctx.transport.invoke(T.T_pcbAutoRoute, { props, ultra: a.engine !== 'standard', widthByClass: { PWR: pw, SIG: sw }, timeoutMs: (a.timeout_s || 1200) * 1000 });
  if (classes.length && r.ok) { try { await ctx.transport.invoke(T.T_pcbDrc, {}); } catch { /* ignore */ } }
  ctx.hub.track('routesRun'); ctx.hub.log('pcb', r.completed ? `🛤️ 自动布线完成：${r.result.lines} 线 / ${r.result.vias} 过孔（${Math.round(r.result.durationMs / 1000)}s）` : `❌ 自动布线未完成：${r.error}`);
  return { ...r, classes: classes.map((c) => ({ name: c.name, nets: c.nets?.length, widthMil: c.width })), tip: r.completed ? 'pcb_run_drc 检查；未布通的网络可用 pcb_route_net 补' : '检查板框/器件重叠/DRC 后重试；或减小 timeout_s 分批 nets 布线' };
} });
tool('pcb_copper_pour', { title: '覆铜', group: 'pcb', description: '整板覆铜（默认 GND 顶层），margin_mm 为距板边距离（默认 0.5mm）', schema: { net: z.string().default('GND'), layer: z.number().optional(), margin_mm: mm.optional(), points_mm: z.array(z.tuple([z.number(), z.number()])).optional().describe('自定义区域（mm，mil 坐标）') }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_pcbPour, { net: a.net || 'GND', layer: a.layer || 1, margin: a.margin_mm !== undefined ? mmToMil(a.margin_mm) : 20, points: a.points_mm ? a.points_mm.flatMap(([x, y]) => [mmToMil(x), mmToMil(y)]) : undefined }); ctx.hub.log('pcb', `🟩 覆铜 ${a.net || 'GND'} L${a.layer || 1}`); ctx.hub.current.hasGndPour = /GND/i.test(a.net || 'GND'); return r; } });
tool('pcb_keepout', { title: '禁止区域', group: 'pcb', description: '画禁止区域（mm，板框左下角为原点）：rules 默认 [2 禁元件, 5 禁布线]，可加 6 禁过孔、7 禁铺铜', schema: { rect_mm: z.object({ x_mm: mm, y_mm: mm, w_mm: mm, h_mm: mm }).optional(), points_mm: z.array(z.tuple([z.number(), z.number()])).optional(), rules: z.array(z.number()).optional(), layer: z.number().optional(), name: z.string().optional() }, async run(ctx, a) { let pts; if (a.points_mm) pts = a.points_mm.flatMap(([x, y]) => [mmToMil(x), mmToMil(y)]); else if (a.rect_mm) { const { x_mm: x, y_mm: y, w_mm: w, h_mm: h } = a.rect_mm; pts = [x, y, x + w, y, x + w, y + h, x, y + h].map((v) => mmToMil(v)); } else return { ok: false, error: '需要 rect_mm 或 points_mm' }; const r = await ctx.transport.invoke(T.T_pcbKeepout, { points: pts, rules: a.rules || [2, 5], layer: a.layer || 1, name: a.name }); ctx.hub.current.keepouts = (ctx.hub.current.keepouts || 0) + 1; return r; } });
tool('pcb_silkscreen', { title: '丝印文本', group: 'pcb', description: '在丝印层加文本（mm 坐标），如版本号/接口说明', schema: { items: z.array(z.object({ text: z.string(), x_mm: mm, y_mm: mm, layer: z.number().optional().describe('默认 3 顶层丝印'), size_mm: mm.optional().describe('字高，默认 1.1mm'), rotation: z.number().optional() })) }, async run(ctx, a) { const items = a.items.map((it) => ({ text: it.text, x: mmToMil(it.x_mm), y: mmToMil(it.y_mm), layer: it.layer, size: mmToMil(it.size_mm || 1.1), rotation: it.rotation || 0 })); const r = await ctx.transport.invoke(T.T_pcbSilk, { items }); ctx.hub.current.silkText = (ctx.hub.current.silkText || 0) + r.created; return r; } });
tool('pcb_get_silkscreen', { title: '读取丝印', group: 'pcb', readOnly: true, description: '返回 PCB 丝印文本列表', schema: {}, async run(ctx) { const r = await ctx.transport.invoke(T.T_pcbGetSilk); ctx.hub.current.silkText = r.items?.length || 0; return { ...r, items: r.items?.map((s) => ({ ...s, x_mm: +(s.x / MIL).toFixed(2), y_mm: +(s.y / MIL).toFixed(2) })) }; } });
tool('pcb_run_drc', { title: 'PCB DRC', group: 'pcb', readOnly: true, description: '运行 PCB DRC，返回违规（规则/说明/涉及器件）。detailed=true 附带 checkDetailed 明细', schema: { detailed: z.boolean().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_pcbDrc, { detailed: a.detailed }); ctx.hub.track('pcbDrcRuns'); ctx.hub.current.pcbDrc = { passed: r.passed, count: r.count, byRule: r.byRule }; if (r.passed) { ctx.hub.track('pcbDrcPasses'); ctx.hub.log('drc', '✅ PCB DRC 全部通过'); } else ctx.hub.log('drc', `⚠️ PCB DRC ${r.count} 项`, { byRule: r.byRule }); return { ok: true, passed: r.passed, count: r.count, byRule: r.byRule, violations: r.violations, detailed: a.detailed ? r.detailed : undefined, tip: r.passed ? '干得漂亮！pcb_export 导出生产文件' : 'pcb_drc_autofix 自动修复器件间距类违规；线距类需手动调整或 pcb_delete_tracks(net) 后重布' }; } });
tool('pcb_drc_autofix', { title: 'DRC 自动修复', group: 'pcb', description: '⚡ 循环：跑 DRC → 对“器件间距/重叠”类违规把器件沿最小穿透方向推开 → 再跑 DRC（最多 N 轮）。只移动未被锁定的器件', schema: { max_iterations: z.number().optional().describe('默认 3'), clearance_mm: mm.optional().describe('目标间距，默认 0.5mm'), exclude: z.array(z.string()).optional(), force: z.boolean().optional().describe('已有走线时仍移动器件（会扯断走线，慎用）') }, async run(ctx, a) {
  const log = []; let drc = await ctx.transport.invoke(T.T_pcbDrc); log.push({ iter: 0, count: drc.count, byRule: drc.byRule });
  // 安全护栏：已经布过线的板子推器件会扯断走线、让违规变多。默认只允许在「无走线」时自动推器件。
  const tracks0 = await ctx.transport.invoke(T.T_pcbGetTracks); const lineCount = tracks0.counts?.lines ?? tracks0.lines?.length ?? 0;
  if (lineCount > 0 && !a.force) return { ok: true, fixed: false, remaining: drc.count, byRule: drc.byRule, log, violations: drc.violations?.slice(0, 20), skipped: true, tip: `板上已有 ${lineCount} 条走线：auto 修复不移动器件（会扯断走线）。先 pcb_delete_tracks(clear_routing=true) 再修，或显式 force=true` };
  for (let it = 1; it <= (a.max_iterations || 3) && drc.count > 0; it++) {
    const comps = withSizes(await pcbComps(ctx, { withPads: false })); const byDes = new Map(comps.map((c) => [c.designator, c])); const moves = new Map(); const clr = mmToMil(a.clearance_mm || 0.5);
    for (const v of drc.violations || []) {
      // 兼容两种 DRC 明细：① primitives[].designator（旧/模拟器）② obj1/obj2 是器件 primitiveId（真实 EDA checkDetailed）
      let des = (v.primitives || []).map((p) => p.designator).filter(Boolean);
      if (des.length < 2 && v.obj1 && v.obj2) {
        const byId = new Map(comps.map((c) => [c.id, c.designator]));
        const d1 = byId.get(v.obj1), d2 = byId.get(v.obj2);
        if (d1 && d2) des = [d1, d2];
      }
      if (des.length < 2) continue; if (des.some((d) => (a.exclude || []).includes(d))) continue; const a1 = byDes.get(des[0]), b1 = byDes.get(des[1]); if (!a1 || !b1) continue;
      const dx = b1.x - a1.x, dy = b1.y - a1.y; const needX = ((a1.wMm + b1.wMm) / 2) * MIL + clr, needY = ((a1.hMm + b1.hMm) / 2) * MIL + clr;
      const px = needX - Math.abs(dx), py = needY - Math.abs(dy);
      if (Math.min(px, py) <= 0) continue; const sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
      const ma = moves.get(a1.designator) || { designator: a1.designator, dx: 0, dy: 0 }; const mb = moves.get(b1.designator) || { designator: b1.designator, dx: 0, dy: 0 };
      if (px < py) { ma.dx -= sx * px / 2; mb.dx += sx * px / 2; } else { ma.dy -= sy * py / 2; mb.dy += sy * py / 2; }
      moves.set(a1.designator, ma); moves.set(b1.designator, mb); }
    if (!moves.size) { log.push({ iter: it, note: '没有可自动修复的器件类违规（可能是线距/孔距类）' }); break; }
    const list = [...moves.values()].map((m) => { const c = byDes.get(m.designator); return { designator: m.designator, x: c.x + m.dx, y: c.y + m.dy }; });
    await ctx.transport.invoke(T.T_pcbMove, { moves: list }); ctx.hub.track('pcbMoves', list.length);
    drc = await ctx.transport.invoke(T.T_pcbDrc); log.push({ iter: it, moved: list.length, count: drc.count, byRule: drc.byRule });
  }
  ctx.hub.track('pcbDrcRuns'); if (drc.passed) { ctx.hub.track('pcbDrcPasses'); ctx.hub.log('drc', '✅ 自动修复后 DRC 通过'); }
  return { ok: true, fixed: drc.passed, remaining: drc.count, byRule: drc.byRule, log, violations: drc.violations?.slice(0, 20), tip: drc.passed ? '搞定！' : '剩余违规多为走线间距：pcb_delete_tracks(net) 后 pcb_route_net 重布，或手动 pcb_move_components' };
} });
tool('pcb_fanout', { title: '批量扇出', group: 'pcb', description: '对密脚器件（BGA/QFN）批量扇出（官方 fanout，需 ≥4.1.93）', schema: { options: z.any().optional().describe('IPCB_FanoutOptions（可选）') }, async run(ctx, a) { return ctx.transport.invoke(T.T_pcbFanout, { options: a.options || {} }); } });
tool('pcb_current_density_check', { title: '走线载流检查', group: 'pcb', readOnly: true, description: '按 IPC-2221 检查各网络走线是否满足电流：nets 里给 {net: 电流A}（默认电源网络按 0.5A）', schema: { nets: z.record(z.number()).optional().describe('{ "VBUS": 1.5, "3V3": 0.6 }'), thickness_oz: z.number().optional() }, async run(ctx, a) {
  const tr = await ctx.transport.invoke(T.T_pcbGetTracks); const byNet = {}; for (const l of tr.lines) if (l.net) byNet[l.net] = Math.min(byNet[l.net] ?? Infinity, l.width);
  const currents = a.nets || Object.fromEntries(Object.keys(byNet).filter((n) => classifyNet(n).power).map((n) => [n, 0.5]));
  const { runCalculator } = await import('../core/calculators/index.js'); const results = [];
  for (const [net, amps] of Object.entries(currents)) { const w = byNet[net]; if (!w) { results.push({ net, status: 'no-track' }); continue; } const r = runCalculator('trace_width', { width: w, current: amps, thickness_oz: a.thickness_oz || 1 }); const need = runCalculator('trace_width', { current: amps, thickness_oz: a.thickness_oz || 1 }); results.push({ net, currentA: amps, widthMil: w, capacityA: r.ok ? r.outputs[0].value : null, neededMil: need.ok ? need.outputs.find((o) => o.key === 'width_mil')?.value : null, status: r.ok && amps <= r.outputs[0].value * 0.8 ? 'pass' : 'fail' }); }
  return { ok: true, results, failures: results.filter((r) => r.status === 'fail'), tip: 'fail 的网络：用 pcb_route_track(width_mm=…) 加宽，或铺铜/多过孔' };
} });
tool('pcb_screenshot', { title: 'PCB 截图', group: 'pcb', readOnly: true, description: '缩放到板框并截图（返回 PNG）', schema: { publish: z.boolean().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_pcbScreenshot); const dir = artifactsDir(ctx.cfg.dataDir, ctx.hub.current.project || 'default'); const file = path.join(dir, `pcb_${Date.now()}.png`); fs.writeFileSync(file, Buffer.from(r.image, 'base64')); if (a.publish) publish(ctx, { project: ctx.hub.current.project || 'default', type: 'screenshot', title: 'PCB 截图', files: [{ name: 'pcb.png', base64: r.image }] }); ctx.hub.current.lastImage = { kind: 'pcb', file }; return { ok: true, file, image: r.image, imageContent: true }; } });
tool('pcb_export', { title: '导出生产文件', group: 'pcb', description: '导出 gerber / bom(csv|xlsx) / pickplace(贴片坐标 csv) / step(3D) / pdf / png / ibom(交互BOM) / dxf / altium / pads / odb / ipc2581 / netlist', schema: { kind: z.enum(['gerber', 'bom', 'pickplace', 'step', 'pdf', 'png', 'ibom', 'dxf', 'altium', 'pads', 'odb', 'ipc2581', 'netlist']), format: z.string().optional(), file_name: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_pcbExport, { kind: a.kind, format: a.format, fileName: a.file_name }); if (!r.ok) return r; const dir = artifactsDir(ctx.cfg.dataDir, ctx.hub.current.project || 'default'); const file = path.join(dir, r.fileName); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); ctx.hub.track('exports'); ctx.hub.log('export', `📤 ${a.kind} → ${r.fileName}`); let bom = null; if (a.kind === 'bom' && /csv/.test(r.mime)) { try { const { parseCsvFile } = await import('../core/bom-csv.js'); bom = parseCsvFile(file); } catch { bom = null; } } return { ok: true, kind: r.kind, file, size: r.size, mime: r.mime, simulated: r.simulated, bom, tip: a.kind === 'gerber' ? '把 zip 上传到嘉立创下单页；先 fab_ready_check' : undefined }; } });
tool('order_links', { title: '下单链接', group: 'pcb', readOnly: true, description: '生成嘉立创 PCB / SMT / 元件下单链接（只生成草稿，不会下单支付）', schema: {}, async run(ctx) { const r = await ctx.transport.invoke(T.T_orderUrls); return { ...r, tip: '打开链接后在下单页确认参数再支付' }; } });
