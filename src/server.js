// ⚡ 电小樱 · MCP Server 装配：注册全部工具 / 资源 / 提示词，统一包装 统计·成就·事件·图片·错误
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { loadConfig, resolveAi } from './config.js';
import { createTransport } from './transport/index.js';
import { LcscClient } from './core/parts/lcsc.js';
import { AiProvider } from './core/ai/provider.js';
import { hub } from './core/events.js';
import { listJobs } from './core/jobs.js';
import { TOOLS, toolsByGroup, sharedState } from './tools/registry.js';
import { loadFeed } from './web/site/gen.js';
// 工具模块（副作用：向 TOOLS 注册）
import './tools/env.js'; import './tools/calc.js'; import './tools/parts.js'; import './tools/project.js'; import './tools/sch.js'; import './tools/pcb.js';
import './tools/workflow.js'; import './tools/ai.js'; import './tools/firmware.js'; import './tools/publish.js'; import './tools/mobile.js'; import './tools/vscode.js';
import './tools/project-import.js';
import './tools/project-cleanup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PKG = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
const T0 = Date.now();

/** 构造工具运行上下文 */
export function createCtx(cfg = loadConfig(), { transport } = {}) {
  const aiRes = resolveAi(cfg);
  const ai = aiRes.ok ? new AiProvider(aiRes) : null;
  const ctx = {
    cfg, transport: transport || createTransport(cfg), hub, lcsc: new LcscClient(cfg), ai,
    aiStatus: () => ({ configured: !!ai?.configured, provider: aiRes.provider, providerName: aiRes.providerName, model: aiRes.model, visionModel: aiRes.visionModel, baseUrl: aiRes.baseUrl, reason: aiRes.ok ? null : aiRes.reason }),
    hubInfo: () => ({ enabled: cfg.hub?.enabled !== false, port: cfg.hub?.port || 7357, lan: !!cfg.hub?.lan, running: !!hub.httpPort, url: hub.httpPort ? `http://127.0.0.1:${hub.httpPort}/` : null }),
    siteBaseUrl: cfg.site?.baseUrl || process.env.LCEDA_MCP_SITE_URL || null,
    version: PKG.version,
    startedAt: new Date(T0).toISOString(),
  };
  hub.current.transport = ctx.transport.mode;
  // 状态持久化：首次调用时挂载（多个进程共用同一文件时后写的赢，最后一个退出前会 persistNow）
  if (!hub._stateFile) {
    try { hub.attachPersistence(path.join(cfg.dataDir || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.lceda-mcp'), 'hub-state.json')); } catch { /* ignore */ }
  }
  return ctx;
}

export const INSTRUCTIONS = `# ⚡ 电小樱 · SakuraEDA MCP（作者 Lyf 🌸）
你在用一套「立创EDA专业版」的自动化环境：选型 → 原理图 → PCB 布局布线 → 评审 → 固件效果预估 → 发布。
- 新手上路：env_doctor 检查环境 → next_step 看下一步；不想一步步来就直接 auto_design(spec_file="examples/esp32c3-mini.json")。
- 设计前先 kb_search 查积木/引脚/规则；选型用 part_smart_select（自动评分 + SMT 基础库标记）；计算用 calc_*。
- 布局流程固定为：pcb_layout_plan → pcb_layout_preview（效果图发布到手机/网站，可 request_approval）→ pcb_apply_layout。
- 手机端指导：guidance_take(wait_ms=…) 读取人类发来的指导；长任务用 job_status 轮询。
- 风格：青春、有活力、简洁，中文回答，该用 emoji 用 emoji，但技术结论必须准确、诚实（未验证的要说明）。`;

export function createServer(ctx) {
  const server = new McpServer({ name: 'sakura-eda-mcp', version: PKG.version }, { capabilities: { logging: {}, tools: {}, resources: {}, prompts: {} }, instructions: INSTRUCTIONS });

  for (const t of TOOLS) {
    server.registerTool(t.name, { title: t.title, description: t.description, inputSchema: t.schema, annotations: t.annotations }, async (args) => {
      const t0 = Date.now(); hub.track('toolCalls');
      try {
        const r = await t.run(ctx, args || {});
        const value = r && typeof r === 'object' && !Array.isArray(r) ? r : { ok: true, value: r };
        const image = value.imageContent && typeof value.image === 'string' ? value.image : null;
        const text = { ...value }; delete text.image; delete text.pngB64; delete text.imageContent;
        const content = [{ type: 'text', text: JSON.stringify(text, null, 1) }];
        if (image) content.push({ type: 'image', data: image, mimeType: value.imageMime || (/^image\//.test(value.mime || '') ? value.mime : 'image/png') });
        hub.log('tool', `⚡ ${t.name}`, { ms: Date.now() - t0, ok: value.ok !== false });
        return { content, structuredContent: text };
      } catch (e) {
        hub.stats.errors++; hub.log('error', `💥 ${t.name}：${e.message}`, { stack: e.stack?.split('\n').slice(0, 3) });
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: e.message, tool: t.name, hint: e.hint || 'env_doctor 检查环境；transport 自动降级为 sim 模拟器时也可先跑通流程' }, null, 1) }], isError: true };
      }
    });
  }

  // ── 资源 ──
  server.registerResource('hub-state', 'sakura://hub/state', { mimeType: 'application/json', description: '电小樱 Hub 实时状态：统计/等级/成就/当前工程/最近事件/产物/审批/指导' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(hub.snapshot()) }] }));
  server.registerResource('tools-catalog', 'sakura://tools', { mimeType: 'application/json', description: '全部工具按分组索引（name / title / description / readOnly）' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ count: TOOLS.length, groups: Object.fromEntries(Object.entries(toolsByGroup()).map(([g, list]) => [g, list.map((t) => ({ name: t.name, title: t.title, description: t.description.slice(0, 160), readOnly: t.readOnly }))])) }, null, 1) }] }));
  server.registerResource('design-current', 'sakura://design/current', { mimeType: 'application/json', description: '最近一次采集的设计数据（design_review / design_health 之后更新）' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(sharedState.lastDesign || { note: '尚未采集：先调用 design_review / design_health / next_step' }, null, 1) }] }));
  server.registerResource('jobs', 'sakura://jobs', { mimeType: 'application/json', description: '后台任务列表（auto_design 等）' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(listJobs(), null, 1) }] }));
  server.registerResource('site-feed', 'sakura://site/feed', { mimeType: 'application/json', description: '个人网站发布记录' }, async (uri) => { const dir = ctx.cfg.site?.dir || path.join(ctx.cfg.dataDir, 'site'); return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(loadFeed(dir).entries.slice(0, 100), null, 1) }] }; });
  server.registerResource('achievements', 'sakura://achievements', { mimeType: 'application/json', description: '成就系统：已解锁/未解锁与等级' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ level: hub.level(), achievements: hub.snapshot().achievements }, null, 1) }] }));
  server.registerResource('firmware-manifest', 'sakura://firmware/manifest', { mimeType: 'application/json', description: '最近一次固件效果清单（lyf-fx/1）' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(sharedState.manifest?.manifest || { note: '尚未生成：firmware_analyze → firmware_effects_infer / firmware_effects_template' }, null, 1) }] }));

  // ── 提示词 ──
  const P = (name, title, description, build) => server.registerPrompt(name, { title, description }, build);
  P('sakura-quickstart', '⚡ 电小樱快速上手', '让 AI 先体检环境、看下一步、了解工具箱', () => ({ messages: [{ role: 'user', content: { type: 'text', text: '请依次调用 env_doctor、next_step、tool_catalog，然后用青春活泼的中文给我总结：当前环境能不能用、推荐先做什么、有哪些最值得试的 5 个工具。' } }] }));
  P('sakura-auto-design', '⚡ 一键全自动设计', '从规格到 gerber 全自动', (args) => ({ messages: [{ role: 'user', content: { type: 'text', text: `用 auto_design 跑一份完整设计。规格：${args?.spec_file ? `spec_file="${args.spec_file}"` : args?.spec ? `spec=${args.spec}` : 'spec_file="examples/esp32c3-mini.json"'}。先向我确认板子名和板框尺寸，然后执行；若转后台用 job_status 轮询；完成后 design_health + fab_ready_check，并把效果图/动画/报告链接给我。` } }] }));
  P('sakura-review', '🩺 设计体检', '评审 + 健康分 + 投产检查 + AI 解说', () => ({ messages: [{ role: 'user', content: { type: 'text', text: '请对当前工程做一次完整体检：design_review(ai=true) → design_health(ai_narrate=true) → fab_ready_check；列出按优先级排序的修复清单（每条给对应工具），最后把报告 publish_report(kind="full")。' } }] }));
  P('sakura-mobile', '📱 手机远程指导', '把 Hub 和手机端用起来', () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'mobile_status 给我手机端二维码；然后 pcb_layout_preview(request_approval=true) 发起审批，guidance_take(wait_ms=15000) 看有没有手机端指导，approval_wait 等待批准后 pcb_apply_layout。' } }] }));
  P('sakura-firmware', '🎬 固件效果预估', '导入固件 → 推断板载效果 → 动画', (args) => ({ messages: [{ role: 'user', content: { type: 'text', text: `firmware_analyze(file="${args?.file || '<固件路径>'}") → firmware_effects_infer(ai=true) → firmware_effects_render(publish=true)，告诉我这块板子跑起来是什么样，并把 GIF/分镜/HTML 的路径和网站链接给我。` } }] }));
  P('sakura-select', '🛒 智能选型', '按需求选器件并算成本', (args) => ({ messages: [{ role: 'user', content: { type: 'text', text: `需求：${args?.requirement || '<描述器件需求，如：3.3V 600mA LDO，SOT-223，优先基础库>'}。用 part_smart_select 找候选，ai_select_advice 让电小樱给建议，bom_optimize 看成本；最后用 calc_* 校核关键参数。` } }] }));

  return server;
}

/** 一次性启动（stdio）：返回 { server, transport, ctx } */
export async function startStdio({ cfg } = {}) {
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const ctx = createCtx(cfg);
  const server = createServer(ctx);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Hub HTTP（配置 hub.enabled 且非 stdio 冲突时）
  if (ctx.cfg.hub?.enabled !== false) { try { const { startHub } = await import('./web/http.js'); await startHub(ctx); } catch (e) { process.stderr.write(`[sakura] Hub 启动失败：${e.message}\n`); } }
  return { server, transport, ctx };
}
