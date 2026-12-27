// ⚡ 电小樱 · 环境 / 文档 / 知识库 / 成就 工具
import { z } from 'zod';
import { tool, zz, TOOLS, toolsByGroup } from './registry.js';
import { BLOCKS, BLOCK_INDEX, getBlock, searchBlocks, expandBlock, isPowerNet } from '../core/knowledge/blocks.js';
import { PINOUTS, PASSIVE_PACKAGES, searchPinouts, classifyByDesignator } from '../core/knowledge/pinouts.js';
import { JLC_CAPABILITY, SMT_COST, RULE_TEMPLATES, REVIEW_CHECKLIST, FAB_CHECKS, classifyNet } from '../core/knowledge/rules.js';
import { ACHIEVEMENTS } from '../core/events.js';
import { cmpVersion } from '../transport/cli.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let API_INDEX = null;
function apiIndex() { if (!API_INDEX) { try { API_INDEX = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'data', 'api-index.json'), 'utf8')); } catch { API_INDEX = null; } } return API_INDEX; }
const dtsPath = () => path.resolve(__dirname, '..', '..', 'data', 'pro-api-types.d.ts');

tool('env_doctor', {
  title: '环境体检', group: 'env', readOnly: true,
  description: '⚡ 体检整个环境：EDA 客户端版本/传输方式（官方 CLI / 桥接扩展 / 模拟器）、Hub 控制台地址、AI 配置、网站目录，并给出下一步建议。任何设计开始前先调用它。',
  schema: {},
  async run(ctx) {
    const d = await ctx.transport.doctor();
    const checks = d.checks || [];
    const ai = ctx.aiStatus();
    const recs = [];
    if (ctx.transport.mode === 'auto' && ctx.transport.chosen?.mode === 'sim') recs.push('当前用模拟器跑（不会动真实工程）。要控制真实 EDA：升级专业版到 V4.1.70+（官方 CLI）或安装桥接扩展(.eext)。');
    if (!ai.configured) recs.push(`AI 助手未就绪：${ai.reason}。配置后可用 ai_consult/ai_review_schematic/ai_layout_advice/ai_agent。`);
    if (!ctx.hub.current.project) recs.push('还没有打开/创建工程：project_create 或 project_open。');
    else recs.push(`当前工程 ${ctx.hub.current.project}：可以 sch_get_components 查看进度，或 next_step 让电小樱推荐下一步。`);
    return { ok: true, transport: { mode: ctx.transport.chosen?.mode || ctx.transport.mode, simulated: !!(ctx.transport.chosen?.simulated || ctx.transport.simulated), meta: ctx.transport.chosen?.meta || ctx.transport.meta || null }, checks, ai, hub: ctx.hubInfo(), paths: { projectsDir: ctx.cfg.projectsDir, dataDir: ctx.cfg.dataDir, siteDir: ctx.cfg.site.dir, cliPath: ctx.cfg.cliPath }, level: ctx.hub.level(), recommendations: recs, next: '试试 auto_design（一键全自动）或 project_create + sch_place_block（一步步来）' };
  },
});

tool('doc_api', {
  title: '查 EDA API 文档', group: 'env', readOnly: true,
  description: '查询立创EDA专业版官方 API（离线索引来自 @jlceda/pro-api-types，无需 EDA 在线）。用法：class_name 列出方法；再加 method_name 看参数/返回/示例；search 全文搜索。写 invoke 代码/排查签名时先查这里，不要凭记忆。',
  schema: { class_name: z.string().optional().describe('类名，如 SCH_PrimitiveComponent / DMT_Project / PCB_Document'), method_name: z.string().optional().describe('方法名'), search: z.string().optional().describe('全文字符串搜索（类/方法/备注）'), limit: z.number().optional().describe('搜索结果上限') },
  run(ctx, a) {
    const idx = apiIndex();
    if (!idx) return { ok: false, error: '离线索引缺失：运行 node tools/build-api-index.mjs 生成' };
    if (a.class_name && a.method_name) { const c = idx.classes[a.class_name] || idx.interfaces[a.class_name]; const m = c?.methods?.[a.method_name]; if (!m) return { ok: false, error: `未找到 ${a.class_name}.${a.method_name}`, available: Object.keys(c?.methods || {}) }; return { ok: true, class: a.class_name, method: a.method_name, ...m }; }
    if (a.class_name) { const c = idx.classes[a.class_name] || idx.interfaces[a.class_name] || idx.enums[a.class_name]; if (!c) { const sugg = Object.keys(idx.classes).filter((k) => k.toLowerCase().includes(a.class_name.toLowerCase())).slice(0, 10); return { ok: false, error: `未找到类 ${a.class_name}`, suggestions: sugg }; } if (c.kind === 'enum') return { ok: true, enum: a.class_name, summary: c.summary, values: c.values }; if (c.kind === 'interface') return { ok: true, interface: a.class_name, summary: c.summary, body: c.body.slice(0, 6000) }; return { ok: true, class: a.class_name, summary: c.summary, remarks: c.remarks?.slice(0, 1500), callPath: a.class_name.slice(0, 3).toLowerCase() + '_' + a.class_name.slice(4), methods: Object.fromEntries(Object.entries(c.methods).map(([k, m]) => [k, m.signature])), properties: c.properties }; }
    if (a.search) { const q = a.search.toLowerCase(); const hits = []; for (const [cn, c] of Object.entries(idx.classes)) { if (cn.toLowerCase().includes(q)) hits.push({ class: cn, summary: c.summary }); for (const [mn, m] of Object.entries(c.methods)) if (mn.toLowerCase().includes(q) || m.summary.toLowerCase().includes(q) || m.remarks.toLowerCase().includes(q)) hits.push({ class: cn, method: mn, signature: m.signature, summary: m.summary, since: m.since }); if (hits.length > (a.limit || 40)) break; } return { ok: true, query: a.search, hits: hits.slice(0, a.limit || 40) }; }
    return { ok: true, version: idx.version, counts: idx.counts, classes: Object.keys(idx.classes).sort(), enums: Object.keys(idx.enums).sort(), dts: dtsPath() };
  },
});

tool('doc_format', {
  title: '查文件格式文档', group: 'env', readOnly: true,
  description: '查询 .eprj3 / .esch2 / .epcb2 的记录格式（TSchComponent/TSchAttr/TWire/TPcbComponent 等）。一般只在需要直接生成文件时使用。',
  schema: { class_name: z.string().optional().describe('格式类型名，如 TMSchComponent / TWire / TMPcbComponent'), search: z.string().optional() },
  async run(ctx, a) {
    if (ctx.transport.doc && ctx.transport.mode === 'cli') { const v = await ctx.transport.doc('format', [...(a.class_name ? ['--class-name', a.class_name] : []), ...(a.search ? ['--search', a.search] : [])]); return { ok: true, source: 'cli', value: v }; }
    const idx = apiIndex(); if (a.search) { const q = a.search.toLowerCase(); const hits = Object.keys({ ...idx.interfaces, ...idx.enums }).filter((k) => k.toLowerCase().includes(q)).slice(0, 30); return { ok: true, hits, note: '离线索引不含 .eprj3 记录格式；完整格式文档需 V4 客户端 `lceda-pro doc format`' }; }
    return { ok: false, error: '离线模式仅支持 search；请使用 V4.1.70+ 客户端的 CLI 查询完整格式', source: 'offline' };
  },
});

tool('kb_search', {
  title: '知识库检索', group: 'kb', readOnly: true,
  description: '⚡ 检索电小樱的硬件知识库：电路积木（LED/分压/LDO/复位/晶振/按键/I2C/USB-C/CH340/自动下载/MOS开关/RGB/ESD/STM32最小系统）、常用引脚速查（AMS1117/STM32F103/CH340C/USB-C/ESP32-C3…）、嘉立创工艺规则、设计检查清单。做原理图前先搜一下能少踩坑。',
  schema: { query: z.string().describe('关键词：如 "复位" / "USB" / "STM32" / "AMS1117" / "线宽"') },
  run(ctx, a) {
    const q = a.query; const blocks = searchBlocks(q).slice(0, 8); const pins = searchPinouts(q).map(({ pins, ...rest }) => ({ ...rest, pinCount: pins.length, pins: pins.slice(0, 50) })).slice(0, 6);
    const ruleHits = []; for (const [k, v] of Object.entries(JLC_CAPABILITY)) if (!k.startsWith('_') && new RegExp(q, 'i').test(k + ' ' + v)) ruleHits.push({ key: k, value: v });
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); const checklist = REVIEW_CHECKLIST.filter((c) => re.test(c.text)).concat(FAB_CHECKS.filter((c) => re.test(c.label)).map((c) => ({ id: c.id, severity: 'fab', text: c.label })));
    return { ok: true, query: q, blocks, pinouts: pins, rules: ruleHits, checklist, tips: [blocks.length ? '用 sch_place_block(block=<id>) 直接把积木放进原理图' : '没有匹配的积木：用 sch_place_component + sch_connect_net 手搭，或让 AI 用 ai_consult 设计', pins.length ? '引脚数据标 confidence：reference 表示以实际符号为准（放置后 sch_get_pins 核对）' : null].filter(Boolean) };
  },
});

tool('kb_list_blocks', { title: '列出电路积木', group: 'kb', readOnly: true, description: '列出所有可一键放置的电路积木（含参数默认值与置信度）', schema: {}, run: () => ({ ok: true, count: BLOCK_INDEX.length, blocks: BLOCK_INDEX, tip: 'sch_place_block(block, params, at) 放置；引脚按名称自动解析并与真实符号核对' }) });

tool('kb_get_block', { title: '电路积木详情', group: 'kb', readOnly: true, description: '查看某个电路积木的完整定义：器件、网络、引脚映射、布局提示、设计笔记', schema: { block: z.string().describe('积木 id，如 led_indicator / ldo_3v3 / usb_c_sink'), params: z.record(z.any()).optional().describe('覆盖参数') }, run: (ctx, a) => { const b = getBlock(a.block); if (!b) return { ok: false, error: `未找到积木 ${a.block}`, available: BLOCK_INDEX.map((x) => x.id) }; const ex = expandBlock(b, a.params || {}); return { ok: true, id: b.id, name: b.name, emoji: b.emoji, confidence: b.confidence, description: b.description, params: ex.params, parts: ex.parts.map(({ dx, dy, rotation, ...p }) => ({ ...p, at: { dx, dy, rotation } })), nets: ex.nets, pcbHints: b.pcbHints, notes: b.notes }; } });

tool('kb_rules', { title: '嘉立创工艺/成本规则', group: 'kb', readOnly: true, description: '返回嘉立创工艺能力（最小线宽/孔径/板尺寸…）、SMT 计费参考、设计规则模板（线宽/过孔/网络类）', schema: {}, run: () => ({ ok: true, capability: JLC_CAPABILITY, smtCost: SMT_COST, ruleTemplates: RULE_TEMPLATES, passivePackages: PASSIVE_PACKAGES }) });

tool('kb_pinout', { title: '器件引脚速查', group: 'kb', readOnly: true, description: '查常用器件引脚定义（AMS1117 / STM32F103C8T6 / CH340C / USB-C-16P / ESP32-C3 / AO3400A）。注意 confidence=reference 的以实际符号为准。', schema: { query: z.string().optional().describe('型号/封装/引脚名') }, run: (ctx, a) => ({ ok: true, results: a.query ? searchPinouts(a.query) : PINOUTS }) });

tool('hub_status', { title: '控制台/成就状态', group: 'env', readOnly: true, description: '查看 ⚡电小樱 Hub：经验值/等级/成就、当前工程状态、最近事件、产物列表、Hub 地址与手机端入口', schema: {}, run: (ctx) => ({ ok: true, level: ctx.hub.level(), achievements: ACHIEVEMENTS.map((x) => ({ ...x, unlocked: ctx.hub.unlocked.has(x.id) })), stats: ctx.hub.stats, current: ctx.hub.current, recent: ctx.hub.history.slice(-15).reverse(), artifacts: ctx.hub.artifacts.slice(0, 15), hub: ctx.hubInfo() }) });

tool('tool_catalog', {
  title: '工具目录', group: 'env', readOnly: true,
  description: '⚡ 列出电小樱全部工具（按分组：env/kb/calc/parts/project/sch/pcb/workflow/ai/firmware/publish/mobile），每个一行说明。不确定有什么能用的就先看它。group 可筛选。',
  schema: { group: z.string().optional().describe('分组筛选，如 pcb / sch / calc'), query: z.string().optional().describe('关键词过滤'), full: z.boolean().optional().describe('返回完整描述（默认一行）') },
  run(ctx, a) {
    const q = (a.query || '').toLowerCase(); const groups = toolsByGroup(); const out = {}; let n = 0;
    for (const [g, list] of Object.entries(groups)) { if (a.group && a.group !== g) continue; const rows = list.filter((t) => !q || (t.name + t.title + t.description).toLowerCase().includes(q)).map((t) => ({ name: t.name, title: t.title, readOnly: !!t.readOnly, description: a.full ? t.description : t.description.split('。')[0].slice(0, 90) })); if (rows.length) { out[g] = rows; n += rows.length; } }
    return { ok: true, total: TOOLS.length, shown: n, groups: out, tip: '参数细节看工具自身的 inputSchema；工作流推荐 next_step' };
  },
});
