// ⚡ 电小樱 · AI 智能助手工具：状态 / 咨询 / 原理图评审 / 布局建议 / Agent
import { z } from 'zod';
import { tool, callTool, sharedState, TOOLS } from './registry.js';
import { PERSONA, consult, reviewSchematic, suggestLayout, adviseSelection, runAgent } from '../core/ai/advisor.js';
import { compact } from '../core/ai/provider.js';
import { gatherDesign } from './workflow.js';
import { createJob, waitJob, publicJob } from '../core/jobs.js';

const NO_AI = (ctx) => ({ ok: false, reason: ctx.aiStatus?.().reason || 'AI 未配置：运行 `npx lceda-mcp setup --ai` 或设置 LCEDA_MCP_AI_PROVIDER / LCEDA_MCP_AI_API_KEY' });

tool('ai_status', {
  title: 'AI 助手状态', group: 'ai', readOnly: true,
  description: '查看电小樱 AI 助手的配置（提供商/模型/视觉模型/接口地址）与调用统计；ping=true 做一次连通性测试。未配置时会给出配置方法。',
  schema: { ping: z.boolean().optional().describe('测试连通性（会调用一次模型）') },
  async run(ctx, a) {
    const st = ctx.aiStatus();
    const base = { configured: st.configured, provider: st.provider, providerName: st.providerName, model: st.model, visionModel: st.visionModel, baseUrl: st.baseUrl, reason: st.reason, persona: PERSONA.slice(0, 160) + '…', stats: ctx.ai?.stats || null, presets: ['zhipu', 'deepseek', 'moonshot', 'dashscope', 'openai', 'ollama', 'lmstudio', 'custom'] };
    if (a.ping) { if (!ctx.ai?.configured) base.ping = { ok: false, error: base.reason }; else { try { base.ping = await ctx.ai.ping(); ctx.hub.track('aiCalls'); } catch (e) { base.ping = { ok: false, error: e.message }; } } }
    base.tip = base.configured ? 'ai_consult(question, mode) 提问；ai_review_schematic / ai_layout_advice 做专项评审；ai_agent(goal) 让电小樱自己调工具干活' : '配置方法：npx lceda-mcp setup --ai（或编辑 ~/.lceda-mcp/config.json 的 ai 段：provider/model/apiKey）；本地模型选 ollama 无需 key';
    return base;
  },
});

tool('ai_consult', {
  title: '⚡AI 咨询', group: 'ai', readOnly: true,
  description: '⚡ 向电小樱（硬件专家 Persona）提问：选型 / 原理图 / 布局 / 布线 / 固件配合。include_design=true 自动附带当前设计数据（器件/网表/DRC/PCB 状态）作为上下文。',
  schema: { question: z.string().describe('问题，如 "这颗 LDO 带 200mA 负载需要散热过孔吗？"'), mode: z.enum(['generic', 'selection', 'schematic', 'layout', 'routing', 'firmware']).optional().describe('咨询侧重（默认 generic）'), include_design: z.boolean().optional().describe('附带当前设计数据（默认 false）'), context: z.any().optional().describe('额外上下文（JSON）') },
  async run(ctx, a) {
    if (!ctx.ai?.configured) return { ...NO_AI(ctx), fallback: '不配 AI 也能用：kb_search 查知识库 / calc_* 计算器 / design_review 规则评审' };
    let context = a.context || {};
    if (a.include_design) { const d = await gatherDesign(ctx, { withPcb: true }); context = { ...context, project: ctx.hub.current.project, components: d.components.map((c) => ({ designator: c.designator, name: c.name || c.mpn, value: c.value, footprint: c.footprint, pins: c.pins?.length })), nets: d.nets.map((n) => ({ name: n.name, pins: n.pins?.length })), schDrc: d.schDrc, pcb: d.pcb ? { outline: d.pcb.outline, components: d.pcb.components.length, tracks: d.pcb.tracks, unrouted: d.pcb.unrouted, drc: d.pcb.drc } : null, health: ctx.hub.current.health }; }
    try { ctx.hub.track('aiCalls'); const r = await consult(ctx.ai, { question: a.question, context, mode: a.mode || 'generic' }); ctx.hub.log('ai', `🤖 AI 咨询（${a.mode || 'generic'}）`, { chars: r.answer?.length }); return { ...r, tip: '想让她动手：ai_agent(goal=...) 或 auto_design(spec=...)' }; } catch (e) { return { ok: false, error: e.message, code: e.code }; }
  },
});

tool('ai_review_schematic', {
  title: 'AI 原理图评审', group: 'ai', readOnly: true,
  description: '⚡ AI 评审当前原理图：读取器件/网表/DRC 后让模型从拓扑、去耦、上下拉、保护、引脚复用角度给问题清单与修改建议（输出经 schema 校验）。可附带原理图截图做视觉评审。',
  schema: { with_screenshot: z.boolean().optional().describe('附带原理图截图（需视觉模型）'), publish_report: z.boolean().optional() },
  async run(ctx, a) {
    if (!ctx.ai?.configured) return NO_AI(ctx);
    const design = await gatherDesign(ctx, { withPcb: false });
    if (!design.components.length) return { ok: false, error: '原理图没有器件' };
    let shot = null; if (a.with_screenshot) { const s = await callTool(ctx, 'sch_screenshot', {}); if (s.ok !== false && s.image) shot = s.image; }
    try {
      ctx.hub.track('aiCalls');
      let ai = await reviewSchematic(ctx.ai, { components: design.components, nets: design.nets, drc: design.schDrc, bom: [] });
      if (shot) { try { const v = await ctx.ai.chat({ system: PERSONA, images: [shot], messages: ['这是原理图截图。结合下面的数据评审，补充视觉层面的问题（走线交叉/标注重叠/布局混乱）。数据评审：' + compact(ai, 3000)], maxTokens: 1200 }); ai.visualNotes = v.text; } catch { /* 视觉模型不可用时忽略 */ } }
      ctx.hub.log('ai', '🤖 AI 原理图评审完成');
      let published = null;
      if (a.publish_report) { const { publish } = await import('../core/publish.js'); const { reportMarkdown } = await import('./workflow.js'); const title = `${ctx.hub.current.project || '设计'} AI 原理图评审`; published = publish(ctx, { project: ctx.hub.current.project || 'default', type: 'report', title, summary: 'AI 原理图评审', files: [{ name: 'report.md', string: reportMarkdown(title, { ai, project: ctx.hub.current.project }), mime: 'text/markdown' }, { name: 'ai_review.json', string: JSON.stringify(ai, null, 1), mime: 'application/json' }] }); }
      return { ok: true, ai, design: { components: design.components.length, nets: design.nets.length, drc: design.schDrc ? { passed: design.schDrc.passed, count: design.schDrc.count } : null }, screenshot: shot ? true : false, published: published ? { site: published.urls } : null, tip: '把建议落实：sch_connect_net / sch_modify / sch_place_component，再 design_review 复查' };
    } catch (e) { return { ok: false, error: e.message, code: e.code }; }
  },
});

tool('ai_layout_advice', {
  title: 'AI 布局建议', group: 'ai', readOnly: true,
  description: '⚡ 对最近一次 pcb_layout_plan（没有就现算）做 AI 评审：分区合理性、关键走线、散热、EMC，返回改进建议与可一键应用的 adjustments（喂给 pcb_layout_plan(apply_suggestions)）。可附效果图做视觉评审。',
  schema: { constraints: z.any().optional(), board_mm: z.tuple([z.number(), z.number()]).optional(), with_preview: z.boolean().optional().describe('附带效果图（视觉模型，默认 true）'), publish_report: z.boolean().optional() },
  async run(ctx, a) {
    if (!ctx.ai?.configured) return NO_AI(ctx);
    let plan = sharedState.lastPlan; let pngB64 = null;
    if (!plan) { const r = await callTool(ctx, 'pcb_layout_plan', { constraints: a.constraints, board_mm: a.board_mm }); if (!r.ok) return r; plan = sharedState.lastPlan; }
    if (a.with_preview !== false) { const p = await callTool(ctx, 'pcb_layout_preview', { publish: false }); if (p.ok !== false && p.pngB64) pngB64 = p.pngB64; }
    try {
      ctx.hub.track('aiCalls'); const ai = await suggestLayout(ctx.ai, { placements: plan.placements, metrics: plan.metrics, board: plan.board, previewPngB64: pngB64, constraints: plan.constraints });
      ctx.hub.log('ai', '🤖 AI 布局评审完成');
      const sugg = (ai.adjustments || ai.suggestions || []).filter((s) => s && s.designator && (s.x_mm !== undefined || s.xMm !== undefined)).map((s) => ({ designator: s.designator, x_mm: s.x_mm ?? s.xMm, y_mm: s.y_mm ?? s.yMm, rotation: s.rotation || 0, reason: s.reason || s.why }));
      let published = null;
      if (a.publish_report) { const { publish } = await import('../core/publish.js'); published = publish(ctx, { project: ctx.hub.current.project || 'default', type: 'report', title: `${ctx.hub.current.project || 'PCB'} AI 布局评审`, summary: 'AI 布局评审建议', files: [{ name: 'ai_layout_review.json', string: JSON.stringify(ai, null, 1), mime: 'application/json' }] }); }
      return { ok: true, ai, applicable: sugg, metrics: plan.metrics, published: published ? { site: published.urls } : null, tip: sugg.length ? `pcb_layout_plan(apply_suggestions=${JSON.stringify(sugg).slice(0, 200)}${JSON.stringify(sugg).length > 200 ? '…' : ''}) 重新规划后 pcb_layout_preview` : '用 pcb_layout_plan(constraints.edges/fixed) 手动约束后重新出图' };
    } catch (e) { return { ok: false, error: e.message, code: e.code }; }
  },
});

tool('ai_select_advice', {
  title: 'AI 选型建议', group: 'ai', readOnly: true,
  description: '⚡ 让 AI 在候选器件中做推荐并说明理由（候选可由 part_smart_select 产出；candidates 省略时先自动搜一次）。',
  schema: { spec: z.any().describe('需求，如 {role:"ldo", output:"3.3V", current:"600mA", package:"SOT-223"}'), candidates: z.array(z.any()).optional().describe('候选器件列表（part_smart_select 的 candidates）'), qty: z.number().optional(), budget: z.number().optional() },
  async run(ctx, a) {
    if (!ctx.ai?.configured) return { ...NO_AI(ctx), fallback: '用 part_smart_select(role, params) 获取带评分的候选' };
    let cands = a.candidates; if (!cands?.length) { const r = await callTool(ctx, 'part_smart_select', { role: a.spec?.role || 'any', params: a.spec, maxResults: 8 }); if (!r.ok) return r; cands = r.candidates; }
    try { ctx.hub.track('aiCalls'); const ai = await adviseSelection(ctx.ai, { spec: a.spec, candidates: cands.map((c) => ({ lcsc: c.lcsc, mpn: c.mpn, package: c.package, stock: c.stock, price: c.price ?? c.prices?.[0]?.price, score: c.score, params: compact(c.params, 800), library: c.library })), budget: a.budget, qty: a.qty }); ctx.hub.log('ai', '🤖 AI 选型建议'); return { ok: true, ai, candidates: cands.slice(0, 5).map((c) => ({ lcsc: c.lcsc, mpn: c.mpn, score: c.score })), tip: '确定后 sch_place_component(lcsc=...)；要省钱用 bom_optimize' }; } catch (e) { return { ok: false, error: e.message }; }
  },
});

tool('ai_agent', {
  title: '⚡AI Agent 自主执行', group: 'ai',
  description: '⚡ 让电小樱自己规划并调用工具完成目标（工具调用循环，最多 N 轮）。默认只允许只读工具（搜索/读取/计算/评审），allow_write=true 才允许放置器件、连线、布局、布线等修改操作。每一步都会在控制台/手机端实时显示。',
  schema: { goal: z.string().describe('目标，如 "为 STM32F103 最小系统选一颗 3.3V LDO 并评估是否够用"'), allow_write: z.boolean().optional().describe('允许修改类工具（默认 false）'), allow_tools: z.array(z.string()).optional().describe('白名单工具名（省略=按 allow_write 自动筛选）'), max_rounds: z.number().int().min(1).max(12).optional().describe('默认 6'), context: z.any().optional(), include_design: z.boolean().optional() },
  async run(ctx, a) {
    if (!ctx.ai?.configured) return NO_AI(ctx);
    const allow = new Set(a.allow_tools || []); const deny = new Set(['ai_agent', 'auto_design', 'job_status']);
    const tools = TOOLS.filter((t) => !deny.has(t.name) && (allow.size ? allow.has(t.name) : a.allow_write ? true : t.readOnly)).map((t) => ({ name: t.name, description: t.description.slice(0, 300), parameters: zodToParams(t.schema), run: (args) => t.run(ctx, args) }));
    if (!tools.length) return { ok: false, error: '没有可用工具' };
    const context = { project: ctx.hub.current.project, ...(a.context || {}) }; if (a.include_design) { const d = await gatherDesign(ctx, { withPcb: true }); context.design = { components: d.components.map((c) => c.designator), nets: d.nets.map((n) => n.name), health: ctx.hub.current.health }; }
    const steps = [];
    try {
      ctx.hub.track('aiCalls'); ctx.hub.log('ai', `🤖 Agent 启动：${a.goal.slice(0, 60)}`, { tools: tools.length });
      const r = await runAgent(ctx.ai, { goal: a.goal, tools, context, maxRounds: a.max_rounds || 6, onStep: (s) => { steps.push(s); ctx.hub.log('ai', `🛠️ Agent 调用 ${s.name}`, { args: String(s.args).slice(0, 200) }); } });
      ctx.hub.log('ai', `🤖 Agent 完成（${r.rounds} 轮 / ${steps.length} 次工具调用）`);
      return { ok: true, answer: r.answer, rounds: r.rounds, truncated: r.truncated, steps: steps.map((s) => ({ tool: s.name, args: s.args.slice(0, 300), result: s.result.slice(0, 600) })), usage: r.usage, tip: '检查她的结论；满意可继续 ai_agent(goal="…", allow_write=true)' };
    } catch (e) { return { ok: false, error: e.message, code: e.code, steps }; }
  },
});

/** zod raw shape → JSON Schema（够用版：type/description/enum/required） */
export function zodToParams(shape = {}) {
  const props = {}; const required = [];
  for (const [k, s] of Object.entries(shape)) {
    let z = s; let opt = false; const walk = []; while (z && (z._def?.innerType || z._def?.type === 'optional')) { if (z._def?.type === 'optional') opt = true; if (z._def?.innerType) walk.push(z._def); z = z._def.innerType; }
    const def = z?._def || {}; const t = def.typeName || def.type; const desc = s.description || z?.description;
    const p = { type: ({ ZodString: 'string', ZodNumber: 'number', ZodBoolean: 'boolean', ZodArray: 'array', ZodObject: 'object', ZodEnum: 'string', ZodUnion: 'string', ZodAny: 'any', ZodRecord: 'object', ZodTuple: 'array' })[t] || 'string' };
    if (t === 'ZodEnum') p.enum = def.values; if (t === 'ZodArray' && def.element) p.items = { type: 'string' }; if (t === 'ZodNumber') { if (def.checks) for (const c of def.checks) { if (c.kind === 'int') p.type = 'integer'; } }
    if (desc) p.description = desc; props[k] = p; if (!opt) required.push(k);
  }
  return { type: 'object', properties: props, required };
}
