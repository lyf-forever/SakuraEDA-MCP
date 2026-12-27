// ⚡ 电小樱 · 工作流编排：设计评审 / 投产检查 / 健康评分 / 下一步建议 / 后台任务 / 一键全自动 auto_design
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { tool, callTool, sharedState } from './registry.js';
import { ruleReview, fabCheck } from '../core/review.js';
import { designHealth, analyzePcbLayout, withSizes } from '../core/health.js';
import { publish } from '../core/publish.js';
import { createJob, getJob, listJobs, waitJob, publicJob } from '../core/jobs.js';
import { artifactsDir } from '../core/util.js';
import { reviewSchematic, narrateReport } from '../core/ai/advisor.js';

const MIL = 39.37;
const compact = (o, n = 600) => { try { const s = JSON.stringify(o); return s.length > n ? s.slice(0, n) + '…' : o; } catch { return String(o); } };

/** 采集当前设计（原理图 + PCB）供评审 / 健康评分 / AI 使用 */
export async function gatherDesign(ctx, { withPcb = true, schDrc = false, pcbDrc = false } = {}) {
  const design = { components: [], nets: [], schDrc: null, pcb: null, bom: [] }; const notes = [];
  const sc = await callTool(ctx, 'sch_get_components', { with_pins: true });
  if (sc.ok !== false && sc.components) design.components = sc.components; else notes.push(`原理图器件读取失败：${sc.error}`);
  const nl = await callTool(ctx, 'sch_get_netlist');
  if (nl.ok !== false && nl.nets) design.nets = nl.nets; else notes.push(`网表读取失败：${nl.error}`);
  if (!design.components.length && nl.components?.length) design.components = nl.components;
  // 把网表里的网络合并到器件引脚（真实 EDA 的引脚读取不含网络）
  if (nl.components?.length) { const netBy = new Map(); for (const c of nl.components) for (const p of c.pins || []) if (p.net) netBy.set(`${c.designator}:${p.number}`, p.net); for (const c of design.components) { if (!c.pins) continue; let changed = false; for (const p of c.pins) { const n = netBy.get(`${c.designator}:${p.number}`); if (n && !p.net) { p.net = n; changed = true; } } if (changed) ctx.hub.track('netsMerged', 0); } }
  if (schDrc || !ctx.hub.current.schDrc) await callTool(ctx, 'sch_run_drc');
  const sd = ctx.hub.current.schDrc; const errN = sd ? (sd.errorCount ?? (sd.passed ? 0 : sd.count)) : 0; if (sd) design.schDrc = { passed: sd.passed, count: sd.count || 0, errorCount: errN, warnCount: sd.warnCount ?? 0, errors: errN ? Array.from({ length: errN }, (_, i) => ({ severity: 'error', index: i })) : [], byRule: sd.byRule };
  if (withPcb) {
    const pc = await callTool(ctx, 'pcb_get_components', { with_pads: false });
    if (pc.ok !== false && pc.components?.length) {
      const bi = await callTool(ctx, 'pcb_board_info');
      const comps = withSizes(pc.components.map((c) => ({ ...c })));
      const la = analyzePcbLayout(comps, bi.outline || null);
      const tr = await callTool(ctx, 'pcb_get_tracks');
      const widths = (tr.lines || []).map((l) => l.width).filter((w) => w > 0); const holes = (tr.vias || []).map((v) => v.hole).filter(Boolean);
      const ur = await callTool(ctx, 'pcb_unrouted'); const silk = await callTool(ctx, 'pcb_get_silkscreen'); const pn = await callTool(ctx, 'pcb_get_nets');
      if (pcbDrc || !ctx.hub.current.pcbDrc) await callTool(ctx, 'pcb_run_drc');
      const pd = ctx.hub.current.pcbDrc;
      design.pcb = { components: comps, outline: bi.outline || null, layers: bi.copperLayers?.length || 2, overlaps: la.overlaps, outside: la.outside, overlapPairs: la.pairs, tracks: { lines: tr.counts?.lines ?? tr.lines?.length ?? 0, vias: tr.counts?.vias ?? tr.vias?.length ?? 0 }, vias: tr.counts?.vias ?? tr.vias?.length ?? 0, unrouted: ur.supported === false ? undefined : ur.total ?? 0, unroutedByNet: ur.byNet || ur.byNetName, drc: pd ? { passed: pd.passed, count: pd.count || 0 } : null, minTraceMil: widths.length ? +Math.min(...widths).toFixed(2) : undefined, minViaMm: holes.length ? +(Math.min(...holes) / MIL).toFixed(3) : undefined, hasGndPour: !!ctx.hub.current.hasGndPour, silkText: silk.items?.length ?? 0, nets: pn.nets || [] };
    } else notes.push(pc.error || 'PCB 没有器件（尚未 pcb_import_changes）');
  }
  design.notes = notes; ctx.hub.current.components = design.components.filter((c) => c.type !== 'netflag' && c.type !== 'netport').length; sharedState.lastDesign = design; return design;
}

/** 把评审/健康报告写成 Markdown（网站 + 手机可读） */
export function reportMarkdown(title, { health, rules, fab, ai, narration, project }) {
  const L = []; L.push(`# ${title}`, '', project ? `项目：**${project}** · ${new Date().toLocaleString('zh-CN')}` : '', '');
  if (narration) L.push(`> 🌸 ${narration}`, '');
  if (health) { L.push(`## 🩺 健康评分：${health.score}/100（${health.grade} 级）${health.emoji}`, '', `_${health.vibe}_`, '', '| 维度 | 得分 | 说明 |', '|---|---|---|', ...health.dimensions.map((d) => `| ${d.title} | ${d.score}/${d.weight} | ${(d.details || []).join('；') || '良好'} |`), ''); if (health.recommendations?.length) L.push('**建议下一步：**', ...health.recommendations.map((r) => `- ${r}`), ''); }
  if (rules) { L.push(`## ✅ 规则评审：${rules.summary}`, ''); if (rules.fails?.length) L.push('**未通过：**', ...rules.fails.map((f) => `- ❌ ${f.text}（${f.note || ''}）`), ''); if (rules.manual?.length) L.push('**需人工确认：**', ...rules.manual.map((f) => `- 👀 ${f.text}（${f.note || ''}）`), ''); }
  if (fab) { L.push(`## 🏭 投产检查：${fab.summary}`, '', '| 检查项 | 结果 | 说明 | 修复 |', '|---|---|---|---|', ...fab.checks.map((c) => `| ${c.label} | ${c.ok === true ? '✅' : c.ok === false ? '❌' : '❔'} | ${c.detail || ''} | ${c.fix || ''} |`), ''); }
  if (ai) { L.push(`## 🤖 AI 评审`, '', ai.ok === false ? `（AI 不可用：${ai.error || ai.reason}）` : compact(ai, 3000).toString(), ''); }
  return L.join('\n');
}

function publishReport(ctx, { title, type = 'report', summary, markdown, data, notify }) {
  const project = ctx.hub.current.project || 'default';
  return publish(ctx, { project, type, title, summary, files: [{ name: 'report.md', string: markdown, mime: 'text/markdown' }, { name: 'report.json', string: JSON.stringify(data, null, 1), mime: 'application/json' }], meta: { score: data?.health?.score, grade: data?.health?.grade }, notify: notify !== false });
}

async function aiPart(ctx, on, fn) {
  if (!on) return null;
  if (!ctx.ai?.configured) return { ok: false, reason: ctx.aiStatus?.().reason || 'AI 未配置（npx lceda-mcp setup --ai）' };
  try { ctx.hub.track('aiCalls'); return await fn(ctx.ai); } catch (e) { return { ok: false, error: e.message }; }
}

tool('design_review', {
  title: '⚡设计评审', group: 'workflow', readOnly: true,
  description: '⚡ 一键评审当前设计：读取原理图器件/网表/DRC +（可选）PCB 状态，跑规则清单（去耦/I2C上拉/复位/USB-C/ESD/晶振/安装孔…）与健康评分（0~100，S~D 级），可叠加 AI 评审并发布报告到网站/手机。返回按优先级排序的修复清单 fixes。',
  schema: { ai: z.boolean().optional().describe('叠加 AI 评审（需配置 AI）'), with_pcb: z.boolean().optional().describe('包含 PCB 状态（默认 true）'), with_bom: z.boolean().optional().describe('导出 BOM 纳入评分'), publish_report: z.boolean().optional().describe('发布报告到网站/手机（默认 false）') },
  async run(ctx, a) {
    const design = await gatherDesign(ctx, { withPcb: a.with_pcb !== false });
    if (a.with_bom) { const b = await callTool(ctx, 'sch_export', { kind: 'bom', format: 'csv' }); if (b.bom?.length) design.bom = b.bom; }
    const rules = ruleReview(design); const health = designHealth(design);
    const ai = await aiPart(ctx, a.ai, (ai) => reviewSchematic(ai, { components: design.components, nets: design.nets, drc: design.schDrc, bom: design.bom }));
    ctx.hub.current.health = { score: health.score, grade: health.grade, t: new Date().toISOString() }; ctx.hub.track('reviews');
    ctx.hub.log('review', `🩺 设计评审 ${health.score}/100（${health.grade}）：规则 ${rules.fails.length} 项未通过`, { fails: rules.fails.map((f) => f.id) });
    const fixes = [...rules.fails.map((f) => ({ level: 'error', id: f.id, text: f.text, note: f.note, fix: f.tip || f.fix })), ...health.findings.filter((f) => f.severity === 'error').map((f) => ({ level: 'error', id: f.title, text: `${f.title}：${(f.detail || []).join('；')}`, fix: f.tip })), ...rules.manual.map((f) => ({ level: 'manual', id: f.id, text: f.text, note: f.note })), ...health.findings.filter((f) => f.severity === 'warn').map((f) => ({ level: 'warn', id: f.title, text: `${f.title}：${(f.detail || []).join('；')}`, fix: f.tip }))];
    const done = rules.results.filter((r) => r.status === 'pass').map((r) => r.text);
    let published = null;
    if (a.publish_report) { const title = `${ctx.hub.current.project || '设计'} 设计评审 · ${health.grade} 级`; published = publishReport(ctx, { title, summary: health.summary, markdown: reportMarkdown(title, { health, rules, ai, project: ctx.hub.current.project }), data: { health, rules, ai } }); }
    return { ok: true, project: ctx.hub.current.project, design: { components: design.components.length, nets: design.nets.length, schDrc: design.schDrc ? { passed: design.schDrc.passed, count: design.schDrc.count } : null, pcb: design.pcb ? { components: design.pcb.components.length, outline: design.pcb.outline ? `${(design.pcb.outline.widthMil / MIL).toFixed(0)}×${(design.pcb.outline.heightMil / MIL).toFixed(0)}mm` : null, tracks: design.pcb.tracks, unrouted: design.pcb.unrouted, drc: design.pcb.drc } : null }, notes: design.notes, health, rules: { summary: rules.summary, passed: done, fails: rules.fails.map(({ id, severity, text, note }) => ({ id, severity, text, note })), manual: rules.manual.map(({ id, text, note }) => ({ id, text, note })) }, aiReview: ai, fixes, published: published ? { site: published.urls, artifactId: published.artifactId } : null, next: fixes.some((f) => f.level === 'error') ? '按 fixes 逐项修复（每项 fix 是工具名），修复后再 design_review' : '规则全过！→ fab_ready_check 检查投产条件' };
  },
});

tool('fab_ready_check', {
  title: '投产检查 (Fab Ready)', group: 'workflow', readOnly: true,
  description: '⚡ 投板前最后一公里：板框闭合/尺寸、铜到板边、最小线宽/孔径、丝印、未布线、DRC、层数…返回 ok/fail/unknown 三态清单和每项的修复工具；all_pass 即可 pcb_export(kind="gerber") 下单。',
  schema: { run_drc: z.boolean().optional().describe('先跑一次 PCB DRC（默认 true）'), publish_report: z.boolean().optional() },
  async run(ctx, a) {
    const design = await gatherDesign(ctx, { withPcb: true, pcbDrc: a.run_drc !== false });
    const fab = fabCheck(design);
    const fixTools = [...new Set(fab.checks.filter((c) => c.ok === false).map((c) => c.fix).filter((v) => /^[a-z_]+$/.test(v || '')))];
    ctx.hub.log('fab', `🏭 投产检查：${fab.summary}`, { fails: fab.fails.map((c) => c.id) });
    if (fab.ready) ctx.hub.track('fabReady');
    let published = null;
    if (a.publish_report) { const title = `${ctx.hub.current.project || '设计'} 投产检查 ${fab.ready ? '✅ 可投产' : '⚠️ 待处理'}`; published = publishReport(ctx, { title, type: 'fab-check', summary: fab.summary, markdown: reportMarkdown(title, { fab, project: ctx.hub.current.project }), data: { fab } }); }
    return { ok: true, ready: fab.ready, all_pass: fab.ok, score: fab.score, summary: fab.summary, checks: fab.checks, fails: fab.fails, unknown: fab.unknown, fixTools, published: published ? { site: published.urls } : null, next: fab.ready ? '太棒了！pcb_export(kind="gerber") 生成 gerber → order_links 下单' : `先处理 fails：${fixTools.join(' / ') || '见每项 fix'}` };
  },
});

tool('design_health', {
  title: '设计健康分', group: 'workflow', readOnly: true,
  description: '⚡ 0~100 健康评分（原理图完整性 30 / 布局 25 / 布线 25 / 可制造性 10 / 文档 10 → S/A/B/C/D 级），附带青春系评语；可让 AI 写一段解说并发布到个人网站/手机。',
  schema: { ai_narrate: z.boolean().optional().describe('AI 写解说（需配置 AI）'), publish_report: z.boolean().optional() },
  async run(ctx, a) {
    const design = await gatherDesign(ctx, { withPcb: true });
    const health = designHealth(design); ctx.hub.current.health = { score: health.score, grade: health.grade, t: new Date().toISOString() };
    const narration = await aiPart(ctx, a.ai_narrate, (ai) => narrateReport(ai, { health, project: ctx.hub.current.project, meta: { components: design.components.length, nets: design.nets.length } }));
    let published = null;
    if (a.publish_report) { const title = `${ctx.hub.current.project || '设计'} 健康报告 · ${health.grade} 级 ${health.score} 分`; published = publishReport(ctx, { title, summary: health.summary, markdown: reportMarkdown(title, { health, narration, project: ctx.hub.current.project }), data: { health } }); }
    return { ok: true, ...health, narration, published: published ? { site: published.urls, localUrl: published.localPreview } : null };
  },
});

tool('next_step', {
  title: '下一步建议', group: 'workflow', readOnly: true,
  description: '⚡ 不知道下一步干什么？问它。根据当前工程状态（有无工程/器件/连线/DRC/PCB/布局/布线/覆铜/丝印）给出推荐的下 1~3 个工具调用和理由。',
  schema: {},
  async run(ctx) {
    const design = await gatherDesign(ctx, { withPcb: true });
    const real = design.components.filter((c) => c.type !== 'netflag' && c.type !== 'netport'); const pcb = design.pcb;
    const steps = [];
    if (!ctx.hub.current.project) steps.push({ tool: 'project_create', args: { name: 'my-board' }, why: '还没有打开/创建工程' });
    else if (!real.length) steps.push({ tool: 'sch_place_block', args: { block: 'mcu_stm32f103_min' }, why: '原理图是空的：先放核心积木（kb_search 查看可用积木）或 sch_place_component' }, { tool: 'kb_search', args: { query: '最小系统' }, why: '查查有哪些现成电路积木' });
    else {
      const unconnected = real.filter((c) => !(c.pins?.length) || c.pins.every((p) => !p.net));
      if (unconnected.length >= Math.max(1, real.length * 0.5)) steps.push({ tool: 'sch_connect_net', args: { net: 'GND', pins: [{ designator: unconnected[0].designator, pin: 'GND' }] }, why: `${unconnected.length}/${real.length} 个器件没有任何连接：按网络把引脚连起来（或 sch_place_netflag 放电源/地）` });
      else if (design.schDrc && !design.schDrc.passed) steps.push({ tool: 'sch_run_drc', args: {}, why: `原理图 DRC 还有 ${design.schDrc.count} 项，先清零` });
      else if (!pcb) steps.push({ tool: 'pcb_import_changes', args: {}, why: '原理图就绪：把器件同步到 PCB' }, { tool: 'pcb_set_board_outline', args: { width_mm: 60, height_mm: 40 }, why: '没有板框的话先画一个（尺寸按你的需求改）' });
      else if (!pcb.outline) steps.push({ tool: 'pcb_set_board_outline', args: { width_mm: 60, height_mm: 40 }, why: 'PCB 还没有板框' });
      else if (pcb.components.every((c) => c.x < (pcb.outline.xMin ?? 0) || c.x > (pcb.outline.xMax ?? Infinity) || c.y < (pcb.outline.yMin ?? 0) || c.y > (pcb.outline.yMax ?? Infinity)) || (pcb.overlaps > 0)) steps.push({ tool: 'pcb_layout_plan', args: {}, why: '器件还没摆好（在板外或有重叠）：先规划 → pcb_layout_preview 看效果图 → pcb_apply_layout' }, { tool: 'pcb_layout_preview', args: { request_approval: true }, why: '生成预期布局效果图，发布到手机/网站审批' });
      else if (!ctx.hub.current.hasGndPour) steps.push({ tool: 'pcb_copper_pour', args: { net: 'GND' }, why: '布局 OK：先覆 GND 铜再布线，减少飞线' }, { tool: 'pcb_auto_route', args: {}, why: '然后用官方自动布线' });
      else if (pcb.unrouted > 0 || !pcb.tracks.lines) steps.push({ tool: 'pcb_auto_route', args: {}, why: `还有 ${pcb.unrouted ?? '?'} 条飞线未布` }, { tool: 'pcb_route_net', args: { net: pcb.unroutedByNet?.[0]?.name || pcb.unroutedByNet?.[0]?.net || 'VCC' }, why: '官方引擎布不通的网络，用电小樱简化布线器逐个补' });
      else if (!pcb.drc || pcb.drc.count > 0) steps.push({ tool: 'pcb_drc_autofix', args: { max_iterations: 3 }, why: pcb.drc ? `PCB DRC ${pcb.drc.count} 项违规：自动推挤修复` : '还没跑 PCB DRC' });
      else if (!pcb.silkText) steps.push({ tool: 'pcb_silkscreen', args: { items: [{ text: `${ctx.hub.current.project} v1.0 by Lyf`, x_mm: 3, y_mm: 2, size_mm: 1 }] }, why: '加丝印：版本号/接口标注/作者' });
      else steps.push({ tool: 'design_review', args: { ai: true, publish_report: true }, why: '设计基本完成：做一次完整评审并发布报告' }, { tool: 'fab_ready_check', args: {}, why: '然后检查投产条件' }, { tool: 'pcb_export', args: { kind: 'gerber' }, why: '生成 gerber 下单' });
    }
    ctx.hub.log('workflow', `🧭 下一步：${steps[0]?.tool || '—'}`);
    return { ok: true, state: { project: ctx.hub.current.project, components: real.length, nets: design.nets.length, schDrc: design.schDrc, pcb: pcb ? { components: pcb.components.length, outline: !!pcb.outline, overlaps: pcb.overlaps, tracks: pcb.tracks.lines, unrouted: pcb.unrouted, drc: pcb.drc, pour: pcb.hasGndPour, silk: pcb.silkText } : null }, steps };
  },
});

tool('job_status', {
  title: '后台任务进度', group: 'workflow', readOnly: true,
  description: '查询后台任务（auto_design 等）的进度/步骤/结果。任务在工具调用超时后仍会继续运行，用它轮询即可。',
  schema: { id: z.string().optional().describe('任务 id；不填则列出全部'), wait_ms: z.number().optional().describe('最多等待多少毫秒直到完成（默认 0 立即返回）') },
  async run(ctx, a) {
    if (!a.id) return { ok: true, jobs: listJobs() };
    const job = getJob(a.id); if (!job) return { ok: false, error: `任务 ${a.id} 不存在` };
    if (a.wait_ms > 0 && job.status === 'running') await waitJob(job, Math.min(a.wait_ms, 50000));
    const pj = publicJob(job); return { ok: true, job: pj, tip: pj.status === 'running' ? `进行中 ${(pj.progress * 100).toFixed(0)}%：${pj.label}` : undefined };
  },
});

// ───────────── 一键全自动 ─────────────
const STEP_KEYS = ['place', 'connect', 'no_connect', 'annotate', 'schDrc', 'outline', 'import', 'layout', 'preview', 'apply', 'pour', 'route', 'pcbDrc', 'silkscreen', 'review', 'export', 'save', 'publish'];
const specSchema = z.object({
  name: z.string().optional().describe('工程名（字母数字中划线）'), title: z.string().optional(), description: z.string().optional(),
  board_mm: z.tuple([z.number(), z.number()]).optional().describe('板框宽高 mm，如 [55, 32]'),
  constraints: z.any().optional().describe('布局约束 {edges:{J1:"left"}, fixed:{...}, keepouts:[...]}（同 pcb_layout_plan）'),
  components: z.array(z.object({ designator: z.string().optional(), lcsc: z.string().optional(), name: z.string().optional(), value: z.string().optional(), footprint: z.string().optional(), type: z.string().optional().describe('角色（resistor/capacitor/ldo…），无 lcsc 时用于自动选型'), package: z.string().optional(), x_mm: z.number().optional(), y_mm: z.number().optional(), rotation: z.number().optional(), wMm: z.number().optional(), hMm: z.number().optional() })).optional(),
  blocks: z.array(z.object({ block: z.string(), params: z.record(z.string()).optional(), designators: z.record(z.string()).optional(), at_mm: z.tuple([z.number(), z.number()]).optional() })).optional().describe('整块放置的电路积木'),
  nets: z.array(z.object({ name: z.string(), pins: z.array(z.object({ designator: z.string(), pin: z.union([z.string(), z.number()]).optional(), number: z.union([z.string(), z.number()]).optional() })) })).optional().describe('网络：每个网络的引脚列表（引脚号或名）'),
  firmware_file: z.string().optional().describe('编译好的固件路径：流程末尾自动做效果预估动画'),
  steps: z.record(z.boolean()).optional().describe(`开关步骤：${STEP_KEYS.join('/')}（默认全开）`),
  no_connect_unused: z.boolean().optional().describe('连线后给未用引脚加 No-Connect（默认 true）'),
  wire_style: z.enum(['label', 'auto', 'wire']).optional().describe('非电源网络连线方式（默认 label：每脚引出+网络标签，最不容易误连）'),
  approval: z.boolean().optional().describe('布局效果图发起手机端审批并等待（默认 false）'), approval_timeout_s: z.number().optional().describe('审批等待秒数，默认 120'),
  auto_select: z.boolean().optional().describe('器件缺 lcsc 时按 type/value 智能选型（默认 true）'),
  ai_review: z.boolean().optional().describe('布局效果图做 AI 视觉评审（默认 false）'),
  wait_ms: z.number().optional().describe('同步等待多久（默认 45000），超时转后台并返回 job id'),
}).passthrough();

/** 规格归一化：board{wMm,hMm}→board_mm，firmware 字符串/对象→firmware_file(+firmware.effects) */
export function normalizeSpec(spec) {
  if (!spec || typeof spec !== 'object') return spec;
  if (spec.board && !spec.board_mm) spec.board_mm = [spec.board.wMm || spec.board.w, spec.board.hMm || spec.board.h];
  if (Array.isArray(spec.board) && !spec.board_mm) spec.board_mm = spec.board;
  if (spec.firmware && !spec.firmware_file) spec.firmware_file = typeof spec.firmware === 'string' ? spec.firmware : spec.firmware.file || null;
  if (!spec.firmware && spec.firmware_file) spec.firmware = { file: spec.firmware_file };
  if (spec.firmware_file && typeof spec.firmware_file !== 'string') { spec.firmware = spec.firmware_file; spec.firmware_file = spec.firmware.file || null; }
  return spec;
}

/** 读 spec（内联 / 文件路径） */
async function loadSpec(a) {
  if (a.spec) return normalizeSpec(a.spec);
  if (!a.spec_file) return null;
  const file = path.resolve(a.spec_file); const text = fs.readFileSync(file, 'utf8');
  const spec = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (spec.board && !spec.board_mm) spec.board_mm = [spec.board.wMm || spec.board.w, spec.board.hMm || spec.board.h];
  if (spec.firmware && !spec.firmware_file) spec.firmware_file = typeof spec.firmware === 'string' ? spec.firmware : spec.firmware.file || null;
  return spec;
}

/** auto_design 主体：每个步骤记录到 job.steps */
export async function runAutoDesign(ctx, spec, job) {
  const on = (k) => !spec.steps || spec.steps[k] !== false;
  const steps = job.steps; const result = { ok: true, project: null, steps, artifacts: [], warnings: [] };
  const step = async (key, label, p, fn) => {
    if (!on(key)) { steps.push({ step: key, skipped: true, summary: '已关闭' }); return null; }
    job.throwIfCancelled(); job.progress(p, label); const t0 = Date.now();
    try { const r = await fn(); const s = job.step(key, r?.ok !== false, typeof r?.summary === 'string' ? r.summary : undefined); s.ms = Date.now() - t0; if (r?.warning) result.warnings.push(r.warning); return r; }
    catch (e) { const s = job.step(key, false, e.message); s.ms = Date.now() - t0; throw e; }
  };
  const name = spec.name || `auto-${Date.now().toString(36)}`;
  // 1 工程
  const pr = await step('project', '📁 新建工程', 0.02, async () => { const r = await callTool(ctx, 'project_create', { name, friendlyName: spec.title || name, description: spec.description }); return { ok: r.ok !== false, summary: r.projectName || r.error, warning: r.ok === false ? r.error : undefined, r }; });
  if (pr && pr.ok === false) throw new Error(`创建工程失败：${pr.warning}`);
  result.project = ctx.hub.current.project || name;
  // 2 器件
  const comps = spec.components || [];
  await step('place', '🧩 放置器件', 0.08, async () => {
    let placed = 0, failed = 0; const autoPicked = [];
    const items = [];
    for (const c of comps) {
      const it = { lcsc: c.lcsc, name: c.name || (!c.lcsc && c.footprint ? c.footprint : undefined), designator: c.designator, value: c.value, footprint: c.footprint, rotation: c.rotation };
      if (!it.lcsc && !it.name && spec.auto_select !== false && c.type) { const sel = await callTool(ctx, 'part_smart_select', { role: c.type, keyword: c.value, params: c.value && /resistor|capacitor/.test(c.type) ? { value: c.value } : undefined, package: c.package, maxResults: 3 }); if (sel.ok && sel.best) { it.lcsc = sel.best.lcsc; autoPicked.push({ designator: c.designator, role: c.type, lcsc: sel.best.lcsc, mpn: sel.best.mpn, score: sel.best.score }); } }
      if (c.x_mm !== undefined) { it.x_mm = c.x_mm; it.y_mm = c.y_mm; }
      items.push(it);
    }
    for (let i = 0; i < items.length; i += 25) { const r = await callTool(ctx, 'sch_place_components', { items: items.slice(i, i + 25), cols: 4 }); placed += r.placed || 0; failed += r.failed || 0; if (!r.ok && !r.placed) result.warnings.push(r.error || '部分器件放置失败'); }
    for (const b of spec.blocks || []) { const r = await callTool(ctx, 'sch_place_block', b); if (r.ok === false) { failed++; result.warnings.push(`积木 ${b.block}：${r.error}`); } else placed += r.placed || r.count || 1; }
    return { ok: failed === 0, summary: `${placed} 个${failed ? `，失败 ${failed}` : ''}${autoPicked.length ? `（自动选型 ${autoPicked.length}）` : ''}`, autoPicked, warning: failed ? `${failed} 个器件失败，看 sch_place_components 返回的 candidates` : undefined };
  });
  // 3 连线
  await step('connect', '🔗 连接网络', 0.22, async () => {
    let okN = 0, bad = 0; const unresolvedAll = [];
    for (const n of spec.nets || []) { const pins = (n.pins || []).map((p) => ({ designator: p.designator, pin: p.pin ?? p.number })); if (!pins.length) continue; const r = await callTool(ctx, 'sch_connect_net', { net: n.name, pins, style: spec.wire_style || 'label' }); if (r.ok) okN++; else { bad++; if (r.unresolved?.length) unresolvedAll.push({ net: n.name, unresolved: r.unresolved.slice(0, 5) }); } }
    return { ok: bad === 0, summary: `${okN}/${okN + bad} 个网络`, unresolved: unresolvedAll, warning: bad ? `${bad} 个网络有引脚未解析（看 unresolved，核对引脚号）` : undefined };
  });
  if (spec.no_connect_unused !== false) await step('no_connect', '🚫 未用引脚标记', 0.32, async () => { const r = await callTool(ctx, 'sch_no_connect', { all_unused: true }); return { ok: r.ok !== false, summary: r.created ? `${r.created} 个引脚` : '无需标记' }; });
  if (spec.annotate) await step('annotate', '🔢 位号重排', 0.3, async () => { const r = await callTool(ctx, 'sch_annotate', {}); return { ok: r.ok !== false, summary: r.renamed ? `${r.renamed} 个` : undefined }; });
  await step('schDrc', '🧪 原理图 DRC', 0.36, async () => { const r = await callTool(ctx, 'sch_run_drc', {}); const errN = r.errorCount ?? (r.passed ? 0 : r.count); const wN = r.warnCount ?? 0; return { ok: r.ok !== false && r.passed, summary: r.passed ? (wN ? `通过 ✅（${wN} 条警告）` : '通过 ✅') : `${errN} 错误 / ${wN} 警告`, warning: r.passed ? (wN ? `${wN} 条警告（常见：未用引脚未连接）` : undefined) : `原理图 DRC ${errN} 项错误：${(r.byRule ? Object.keys(r.byRule) : []).join('/')}`, drc: { passed: r.passed, count: r.count, errorCount: errN, warnCount: wN, byRule: r.byRule } }; });
  // 4 PCB
  if (spec.board_mm) await step('outline', '📐 板框', 0.4, async () => { const r = await callTool(ctx, 'pcb_set_board_outline', { width_mm: spec.board_mm[0], height_mm: spec.board_mm[1] }); return { ok: r.ok !== false, summary: `${spec.board_mm[0]}×${spec.board_mm[1]}mm`, warning: r.ok === false ? r.error : undefined }; });
  const imp = await step('import', '⇒ 同步到 PCB', 0.44, async () => { if (spec.board_mm) await callTool(ctx, 'pcb_set_board_outline', { width_mm: spec.board_mm[0], height_mm: spec.board_mm[1], clear: false }).catch(() => null); const r = await callTool(ctx, 'pcb_import_changes', {}); return { ok: r.ok !== false && (r.components || 0) > 0, summary: `${r.components || 0} 个器件`, warning: r.ok === false ? r.error : (r.components ? undefined : '没有器件导入（原理图为空？）') }; });
  if (imp && imp.ok) {
    await step('layout', '🧠 智能布局规划', 0.5, async () => { const r = await callTool(ctx, 'pcb_layout_plan', { constraints: spec.constraints, board_mm: spec.board_mm }); return { ok: !!r.ok, summary: r.metrics ? `HPWL ${r.metrics.hpwlMm}mm · 重叠 ${r.metrics.overlaps} · 利用率 ${(r.metrics.utilization * 100).toFixed(0)}%` : r.error, warning: r.ok ? (r.metrics?.overlaps ? `仍有 ${r.metrics.overlaps} 处重叠` : undefined) : r.error, metrics: r.metrics }; });
    const pv = await step('preview', '🖼️ 布局效果图', 0.58, async () => { const r = await callTool(ctx, 'pcb_layout_preview', { publish: true, request_approval: !!spec.approval, ai_review: !!spec.ai_review, title: `${spec.title || name} 预期布局` }); result.artifacts.push({ type: 'layout-preview', file: r.file, url: r.published?.site?.site }); if (r.aiReview) result.aiLayoutReview = r.aiReview; return { ok: !!r.ok, summary: r.ok ? '已发布到控制台/手机/网站' : r.error, approvalId: r.approval?.id, warning: r.ok ? undefined : r.error }; });
    if (spec.approval && pv?.approvalId) {
      const ap = await ctx.hub.waitApproval(pv.approvalId, Math.max(5, spec.approval_timeout_s ?? 120) * 1000);
      if (!ap || ap.status === 'pending') { job.step('approval', false, '等待审批超时，未执行布局'); result.ok = false; result.stoppedAt = 'approval'; result.next = `用 approval_wait(id="${pv.approvalId}") 继续等，批准后 pcb_apply_layout → pcb_copper_pour → pcb_auto_route`; return result; }
      if (ap.status === 'rejected') { job.step('approval', false, `被打回：${ap.note || '无备注'}`); result.ok = false; result.stoppedAt = 'approval'; result.rejectedNote = ap.note; result.next = '按手机端的备注调整 pcb_layout_plan(constraints/apply_suggestions) 后重新 preview'; return result; }
      job.step('approval', true, '手机端已批准 ✅');
    }
    await step('apply', '📦 应用布局', 0.66, async () => { const r = await callTool(ctx, 'pcb_apply_layout', { approval_id: pv?.approvalId }); return { ok: !!r.ok, summary: r.ok ? `${r.moved} 个器件` : r.error, warning: r.ok ? undefined : r.error }; });
    // 先在「尚未布线」时清理器件间距：此时移动器件不会扯断走线（真实 EDA 上顺序很关键）
    // 布局质量用几何检查（不能跑 PCB DRC：未布线时每条飞线都会被算成 No Connection，不是设计错误）
    await step('layoutDrc', '🧹 布局间距检查', 0.68, async () => { const pc = await callTool(ctx, 'pcb_get_components', { with_pads: false }); const la = analyzePcbLayout(withSizes(pc.components || []), (await callTool(ctx, 'pcb_board_info', {})).outline || null); return { ok: la.overlaps === 0 && la.outside === 0, summary: `重叠 ${la.overlaps} · 出框 ${la.outside}`, warning: la.overlaps || la.outside ? `布局仍有 ${la.overlaps} 处重叠 / ${la.outside} 个出框` : undefined }; });
    await step('route', '🛤️ 自动布线', 0.76, async () => {
      // 真实 EDA：旧覆铜/旧走线会成为布线障碍 → 布线前先清（本项目刚导入，通常没有）
      await callTool(ctx, 'pcb_delete_tracks', { clear_routing: true }).catch(() => null);
      const r = await callTool(ctx, 'pcb_auto_route', {}); if (r.ok === false && r.unsupported) { const ur = await callTool(ctx, 'pcb_unrouted', {}); const names = (ur.byNet || ur.byNetName || []).map((x) => x.name || x.net).slice(0, 40); let done = 0; for (const n of names) { const x = await callTool(ctx, 'pcb_route_net', { net: n }); if (x.ok) done++; } return { ok: done > 0 || !names.length, summary: `官方引擎不可用，简化布线器 ${done}/${names.length}`, warning: '官方自动布线不可用，已用简化布线器' }; } return { ok: r.ok !== false, summary: r.ok === false ? r.error : (r.completed ? '完成 ✅' : '部分完成'), warning: r.ok === false ? r.error : undefined, routing: r }; });
    // ⚠ 顺序很重要：官方布线器在有覆铜时会直接 0 走线（真实 EDA 实测）。先布线，后覆铜。
    await step('pour', '🥞 GND 覆铜', 0.8, async () => { const r = await callTool(ctx, 'pcb_copper_pour', { net: 'GND' }); return { ok: r.ok !== false, summary: r.ok === false ? r.error : undefined }; });
    await step('pcbDrc', '🧪 PCB DRC + 自动修复', 0.84, async () => { const d = await callTool(ctx, 'pcb_run_drc', {}); if (d.passed) return { ok: true, summary: '通过 ✅' }; const f = await callTool(ctx, 'pcb_drc_autofix', { max_iterations: 3 }); const d2 = f.passed ? f : await callTool(ctx, 'pcb_run_drc', {}); const byRule = d2.byRule || {}; const left = Object.entries(byRule).map(([k, n]) => `${k}×${n}`).slice(0, 8); const nc = d2.noConnection || 0; const fixable = Object.keys(byRule).some((k) => /clearance|spacing|outline|重叠/i.test(k)); return { ok: !!d2.passed, summary: d2.passed ? `${d.count === 0 ? '无间距违规 ✅' : d.count + ' 项 → 修复后通过 ✅'}${nc ? ` · 未布线焊盘 ${nc}` : ''}` : `剩余 ${d2.count} 项（${left.join(' / ')}）${nc ? ` · 未布线焊盘 ${nc}` : ''}`, warning: d2.passed ? undefined : `PCB DRC 剩余 ${d2.count} 项：${left.join(' / ')}${fixable ? '（间距类可用 pcb_drc_autofix 在布线前处理）' : '（多为规则/铜厚类，需人工确认）'}`, violations: left }; });
    await step('silkscreen', '🏷️ 丝印', 0.88, async () => { const r = await callTool(ctx, 'pcb_silkscreen', { items: [{ text: `${spec.title || name} v1.0`, x_mm: 3, y_mm: +(spec.board_mm ? spec.board_mm[1] - 2.5 : 2).toFixed(1), size_mm: 1 }, { text: 'by Lyf · SakuraEDA', x_mm: 3, y_mm: +(spec.board_mm ? spec.board_mm[1] - 4.5 : 0.8).toFixed(1), size_mm: 0.8 }] }); return { ok: r.ok !== false, summary: r.ok === false ? r.error : '版本号 + 作者' }; });
  }
  // 5 评审 + 固件 + 导出
  await step('review', '🩺 设计评审', 0.92, async () => { const r = await callTool(ctx, 'design_review', { ai: false, publish_report: on('publish') }); result.health = r.health; result.fixes = r.fixes?.slice(0, 10); if (r.published) result.artifacts.push({ type: 'report', url: r.published.site?.site }); return { ok: true, summary: r.health?.summary }; });
  if (spec.firmware_file || spec.firmware?.effects?.length) await step('firmware', '🎬 固件效果动画', 0.95, async () => {
    if (spec.firmware?.effects?.length) { const rr = await callTool(ctx, 'firmware_effects_render', { manifest: { format: 'lyf-fx/1', title: `${spec.title || name} 预期效果`, effects: spec.firmware.effects }, publish: on('publish'), use_board: true }); if (rr.ok !== false) result.artifacts.push({ type: 'firmware-animation', gif: rr.gif, url: rr.published?.site?.site }); return { ok: rr.ok !== false, summary: rr.ok ? `${rr.effects} 个效果（规格内预期效果）· GIF ${rr.frameCount} 帧` : rr.error, warning: rr.ok ? undefined : rr.error }; }
    const an = await callTool(ctx, 'firmware_analyze', { file: spec.firmware_file }); if (an.ok === false || !an.ok) return { ok: false, summary: an.error, warning: an.error }; const inf = await callTool(ctx, 'firmware_effects_infer', {}); const rr = await callTool(ctx, 'firmware_effects_render', { publish: on('publish'), title: `${spec.title || name} 板载效果预估` }); if (rr.ok) result.artifacts.push({ type: 'firmware-animation', gif: rr.gif, url: rr.published?.site?.site }); return { ok: rr.ok !== false, summary: rr.ok ? `${rr.effects} 个效果 · GIF ${rr.frameCount} 帧` : rr.error, warning: inf.warnings?.[0] }; });
  await step('export', '📤 导出', 0.97, async () => { const files = []; const g = await callTool(ctx, 'pcb_export', { kind: 'gerber' }); if (g.ok) files.push(path.basename(g.file)); const b = await callTool(ctx, 'pcb_export', { kind: 'bom', format: 'csv' }); if (b.ok) files.push(path.basename(b.file)); const s = await callTool(ctx, 'pcb_screenshot', {}); if (s.ok) files.push('pcb.png'); result.exports = files; return { ok: files.length > 0, summary: files.join(' / ') || '导出失败', warning: files.length ? undefined : g.error }; });
  await step('save', '💾 保存工程', 0.99, async () => { const r = await callTool(ctx, 'project_save', {}); return { ok: r.ok !== false, summary: r.ok === false ? r.error : undefined }; });
  if (result.ok) { ctx.hub.track('fullFlows'); ctx.hub.log('workflow', `🌸 一键全自动完成：${name}`, { steps: steps.length, health: result.health?.score }); }
  result.next = result.health ? (result.health.score >= 75 ? 'fab_ready_check → pcb_export(gerber) → order_links 下单' : '按 fixes 修复后 design_review') : '继续完善设计';
  return result;
}

tool('auto_design', {
  title: '⚡⚡一键全自动设计', group: 'workflow',
  description: '⚡⚡ 从一份设计规格（spec 或 spec_file）全自动跑完整流程：新建工程 → 放器件（缺 C 编号自动智能选型）/放积木 → 连网络 → 原理图 DRC → 板框 → 同步 PCB → 智能布局规划 → 预期布局效果图（发布到控制台/手机/网站，可发起手机审批）→ 应用布局 → GND 覆铜 → 自动布线 → PCB DRC 自动修复 → 丝印 → 设计评审 →（可选）固件效果动画 → 导出 gerber/BOM → 保存。默认同步等待 45s，超时自动转后台，用 job_status 轮询。示例规格见 examples/esp32c3-mini.json。',
  schema: { spec: specSchema.optional().describe('内联设计规格'), spec_file: z.string().optional().describe('规格 JSON 文件路径（如 examples/esp32c3-mini.json）'), annotate: z.boolean().optional().describe('连线后重排位号（默认 false，保留 spec 里的位号）'), wait_ms: z.number().optional() },
  async run(ctx, a) {
    let spec; try { spec = await loadSpec(a); } catch (e) { return { ok: false, error: `读取规格失败：${e.message}` }; }
    if (!spec || (!spec.components?.length && !spec.blocks?.length)) return { ok: false, error: 'spec 需要至少包含 components 或 blocks', example: { name: 'demo', board_mm: [40, 30], components: [{ designator: 'R1', lcsc: 'C25804', value: '10k' }, { designator: 'D1', lcsc: 'C2286', value: 'Red' }], nets: [{ name: 'LED_A', pins: [{ designator: 'R1', pin: '2' }, { designator: 'D1', pin: '1' }] }] } };
    if (a.annotate !== undefined) spec.annotate = a.annotate; if (spec.annotate === undefined) spec.annotate = false;
    const job = createJob(`auto_design:${spec.name || 'board'}`, (j) => runAutoDesign(ctx, spec, j), { hub: ctx.hub });
    ctx.hub.log('workflow', `🚀 一键全自动启动：${spec.name || ''}`, { jobId: job.id });
    const done = await waitJob(job, Math.min(a.wait_ms ?? spec.wait_ms ?? 45000, 55000));
    if (!done) return { ok: true, running: true, job: publicJob(job), tip: `任务 ${job.id} 仍在后台运行（${typeof job.p === 'number' ? Math.round(job.p * 100) : 0}% ${job.label || ''}），用 job_status(id="${job.id}", wait_ms=30000) 轮询` };
    const pj = publicJob(job);
    if (job.status !== 'done') return { ok: false, running: false, job: pj, error: job.error, failedStep: job.steps.at(-1), tip: '修正后可重跑；已完成步骤不会回滚，可先 project_list 查看已创建工程' };
    return { ok: pj.result?.ok !== false, running: false, job: { id: pj.id, durationMs: pj.durationMs }, ...pj.result, tip: pj.result?.next };
  },
});
