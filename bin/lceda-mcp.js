#!/usr/bin/env node
// ⚡ 电小樱 · SakuraEDA MCP — 命令行入口
//   lceda-mcp                 启动 MCP（stdio，给 ZCode / Claude / Cursor 用）
//   lceda-mcp doctor          环境体检
//   lceda-mcp tools           列出全部工具
//   lceda-mcp hub             只启动控制台/手机端/桥接服务（不接 MCP 客户端时用）
//   lceda-mcp demo            模拟器里跑一遍一键全自动 + 启动控制台
//   lceda-mcp setup           生成/修改配置（--ai 配 AI、--lan 开放局域网、--site-url、--push-url）
//   lceda-mcp register        注册到 ZCode（工作区 .zcode/config.json 或用户级 ~/.zcode/cli/config.json，先备份）
//   lceda-mcp unregister      取消注册
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { C, supportsColor } from '../src/core/util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const argv = process.argv.slice(2); const cmd = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'serve';
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d; };
const col = supportsColor();
const B = (s) => (C.bold || '') + s + C.reset, D = (s) => (C.dim || '') + s + C.reset, U = (s) => (C.underline || '') + s + C.reset;
const paint = (s) => (col ? s : String(s).replace(/\x1b\[[0-9;]*m/g, ''));
const banner = () => console.log(paint(`${C.magenta}🌸${C.reset} ${C.bold}⚡ 电小樱 · SakuraEDA MCP${C.reset} ${C.dim}v${PKG.version} · by Lyf${C.reset}`));
const die = (msg, code = 1) => { console.error(paint(`${C.red}✗ ${msg}${C.reset}`)); process.exit(code); };

async function ctxFor(overrides = {}) {
  const { loadConfig } = await import('../src/config.js');
  const o = { ...overrides }; if (flag('transport')) o.transport = flag('transport'); if (flag('data-dir')) o.dataDir = flag('data-dir');
  const cfg = loadConfig(o);
  const { createCtx } = await import('../src/server.js');
  return createCtx(cfg);
}
const ok = (s) => paint(`${C.green}✓${C.reset} ${s}`), warn = (s) => paint(`${C.yellow}⚠${C.reset} ${s}`), bad = (s) => paint(`${C.red}✗${C.reset} ${s}`);

async function main() {
  switch (cmd) {
    case 'serve': case 'start': case 'mcp': await (await import('../src/index.js')).default?.(); return;
    case 'version': case '--version': case '-v': console.log(`lceda-mcp v${PKG.version}`); return;
    case 'help': case '--help': case '-h': banner(); console.log(`
${paint(B('用法'))}  lceda-mcp <命令> [选项]

${paint(B('命令'))}
  serve            启动 MCP 服务（stdio）——默认；由 ZCode / Claude / Cursor 等 MCP 客户端拉起
  doctor           环境体检：EDA 版本/传输方式/AI/Hub/网站目录 + 下一步建议
  tools [group]    列出全部 MCP 工具（按分组）
  hub              只启动 ⚡控制台 + 📱手机端 + 桥接服务   --port 7357 --lan --open --transport sim|bridge|cli
  demo             在模拟器里跑一遍“一键全自动”并启动控制台   --no-approval --keep --open --spec <json>
  setup            生成/修改 ~/.lceda-mcp/config.json
                   --ai [--provider zhipu --key <KEY> --model glm-4-flash]  --lan  --site-url <url>  --push-url <url>  --site-dir <dir>
  register         注册到 ZCode：--scope workspace|user（默认 workspace）--name lceda-mcp；先备份原文件
  unregister       取消注册（--scope 同上）
  build-ext        打包桥接扩展 → dist/lceda-sakura-bridge.eext
  gen-icons        重新生成 PWA 图标
`); return;
    case 'doctor': {
      banner(); const { callTool: _ } = {}; const ctx = await ctxFor();
      const { TOOLS } = await import('../src/tools/registry.js'); const t = TOOLS.find((x) => x.name === 'env_doctor');
      const d = await t.run(ctx, {});
      console.log(paint(`\n${B('环境')}${C.reset}`));
      for (const c of d.checks || []) console.log(' ', c.level === 'pass' ? ok(`${c.name}：${c.detail}`) : c.level === 'warn' ? warn(`${c.name}：${c.detail}${c.hint ? `\n    ↳ ${c.hint}` : ''}`) : bad(`${c.name}：${c.detail}${c.hint ? `\n    ↳ ${c.hint}` : ''}`));
      console.log(paint(`\n${B('AI 助手')}${C.reset}`)); console.log(' ', d.ai.configured ? ok(`${d.ai.providerName || d.ai.provider} · ${d.ai.model}${d.ai.visionModel !== d.ai.model ? ` · 视觉 ${d.ai.visionModel}` : ''}`) : warn(`${d.ai.reason}`));
      console.log(paint(`\n${B('Hub')}${C.reset}`)); console.log(' ', d.hub.enabled ? ok(`已启用，端口 ${d.hub.port}，手机端/控制台随 MCP 进程启动（lceda-mcp hub 可单独启动）`) : warn('未启用（配置 hub.enabled=true）'));
      console.log(paint(`\n${B('目录')}${C.reset}`)); for (const [k, v] of Object.entries(d.paths || {})) console.log(`  ${k.padEnd(12)} ${v}`);
      console.log(paint(`\n${B('工具')}${C.reset}`)); const { toolsByGroup } = await import('../src/tools/registry.js'); console.log('  ' + Object.entries(toolsByGroup()).map(([g, l]) => `${g}(${l.length})`).join(' · ') + paint(`  ${C.dim}共 ${TOOLS.length} 个${C.reset}`));
      console.log(paint(`\n${B('建议')}${C.reset}`)); for (const r of d.recommendations || []) console.log('  → ' + r);
      console.log(paint(`\n${C.dim}下一步：${d.next}${C.reset}`)); return;
    }
    case 'tools': {
      await import('../src/server.js'); const { TOOLS, toolsByGroup } = await import('../src/tools/registry.js'); const g = argv[1];
      for (const [grp, list] of Object.entries(toolsByGroup())) { if (g && g !== grp) continue; console.log(paint(`\n${C.bold}${C.cyan}${grp}${C.reset} (${list.length})`)); for (const t of list) console.log(`  ${t.name.padEnd(28)} ${t.title}${t.readOnly ? paint(C.dim + ' · 只读') : ''}\n  ${''.padEnd(28)} ${paint(D(t.description.split('。')[0].slice(0, 100)))}`); }
      console.log(paint(`\n${C.dim}共 ${TOOLS.length} 个工具${C.reset}`)); return;
    }
    case 'hub': {
      banner(); const ctx = await ctxFor({ hub: { enabled: true, port: Number(flag('port', 7357)), lan: !!flag('lan'), open: !!flag('open') } });
      const { startHub } = await import('../src/web/http.js'); const server = await startHub(ctx, { open: !!flag('open') });
      const { lanUrls } = await import('../src/tools/mobile.js'); const u = lanUrls(ctx.cfg);
      console.log(ok(`⚡ 控制台  ${paint(U(`http://127.0.0.1:${server.address().port}/`))}`));
      console.log(ok(`📱 手机端  ${paint(U(u.lan || u.local))}${u.lan ? paint(C.dim + '（同一 Wi‑Fi 扫码：/qr）') : paint(C.dim + '（未检测到局域网 IP，加 --lan 开放）')}`));
      console.log(ok(`🔌 桥接    ${paint(U(`http://127.0.0.1:${server.address().port}/bridge/status`))}${paint(C.dim + '（立创EDA 扩展长轮询这里）')}`));
      console.log(paint(`${C.dim}传输：${ctx.transport.chosen?.mode || ctx.transport.mode} · AI：${ctx.ai?.configured ? ctx.ai.model : '未配置'} · 状态已持久化 · Ctrl+C 退出${C.reset}`));
      // 退出/崩溃前把 Hub 状态写盘（统计数据、成就、事件流、当前工程）
      const save = () => { try { ctx.hub.persistNow(); } catch { /* ignore */ } };
      process.on('SIGINT', () => { save(); console.log(paint(`\n${C.dim}👋 下次见！${C.reset}`)); process.exit(0); });
      process.on('SIGTERM', () => { save(); process.exit(0); });
      process.on('SIGHUP', () => { save(); process.exit(0); });
      process.on('exit', save);
      process.on('uncaughtException', (e) => { save(); console.error(paint(`${C.red}✗ ${e.stack || e.message}${C.reset}`)); process.exit(1); });
      return new Promise(() => { });
    }
    case 'demo': {
      banner(); const ctx = await ctxFor({ transport: flag('transport', 'sim'), hub: { enabled: true, port: Number(flag('port', 7357)), lan: !!flag('lan') } });
      const { startHub } = await import('../src/web/http.js'); const server = await startHub(ctx, { open: !!flag('open') });
      const { callTool, TOOLS } = await import('../src/tools/registry.js');
      let spec; try { spec = JSON.parse(fs.readFileSync(flag('spec', path.join(ROOT, 'examples', 'esp32c3-mini.json')), 'utf8')); } catch (e) { die('读取规格失败：' + e.message); }
      spec.approval = flag('approval', true) !== false && !flag('no-approval'); spec.approval_timeout_s = Number(flag('approval-timeout', 60));
      console.log(paint(`${C.dim}示例：${spec.title}（${spec.components.length} 器件 / ${spec.nets.length} 网络 / ${spec.board.wMm}×${spec.board.hMm}mm）${spec.approval ? ` · 布局效果图需在手机端/控制台审批（${spec.approval_timeout_s}s）` : ''}${C.reset}`));
      const r = await callTool(ctx, 'auto_design', { spec, wait_ms: 55000 });
      const show = (steps) => { for (const s of steps || []) console.log(`  ${s.skipped ? paint(C.dim + '⏭') : s.ok ? ok('') : bad('')} ${(s.step || '').padEnd(10)} ${s.summary || ''}`); };
      if (r.running) { console.log(paint(`${C.yellow}⏳ 转后台运行，job=${r.job.id}（控制台可看进度）${C.reset}`)); show(r.job.steps); }
      else { show(r.steps); console.log(paint(`\n${B('结果')}${C.reset} ${r.ok ? ok('完成') : warn(`未全部完成（${r.stoppedAt || '见步骤'}）`)}  健康分 ${r.health?.score ?? '–'}（${r.health?.grade ?? '–'} 级）`)); for (const a of r.artifacts || []) console.log(paint(`  ${C.dim}•${C.reset} ${a.type}  ${a.file || a.gif || a.url || ''}`)); for (const f of r.fixes?.slice(0, 5) || []) console.log(paint(`  ${C.dim}•${C.reset} ${f.level}: ${f.text}`)); if (r.next) console.log(paint(`  ${C.dim}→ ${r.next}${C.reset}`)); }
      const { lanUrls } = await import('../src/tools/mobile.js'); const u = lanUrls(ctx.cfg);
      console.log(paint(`\n${B('查看')}${C.reset} ⚡ ${paint(U(`http://127.0.0.1:${server.address().port}/`))}  📱 ${paint(U(u.lan || u.local))}  🌸 ${paint(U(`http://127.0.0.1:${server.address().port}/site/`))}`));
      if (!flag('keep')) { console.log(paint(C.dim + '（加 --keep 让控制台保持运行，Ctrl+C 退出）' + C.reset)); server.close(); process.exit(0); }
      process.on('SIGINT', () => process.exit(0)); return new Promise(() => { });
    }
    case 'setup': {
      banner(); const { writeDefaultConfig, saveUserConfig, AI_PRESETS } = await import('../src/config.js');
      const file = process.env.LCEDA_MCP_CONFIG || path.join(os.homedir(), '.lceda-mcp', 'config.json');
      if (!fs.existsSync(file)) { writeDefaultConfig(file); console.log(ok(`已生成配置 ${file}`)); }
      const patch = {};
      if (flag('lan')) { patch.hub = { lan: true }; console.log(ok('Hub 开放局域网访问（手机同一 Wi‑Fi 可连）')); }
      if (flag('site-url')) { patch.site = { ...(patch.site || {}), baseUrl: flag('site-url') }; console.log(ok(`网站 baseUrl = ${flag('site-url')}`)); }
      if (flag('site-dir')) { patch.site = { ...(patch.site || {}), dir: flag('site-dir') }; console.log(ok(`网站目录 = ${flag('site-dir')}`)); }
      if (flag('push-url')) { patch.site = { ...(patch.site || {}), pushUrl: flag('push-url') }; console.log(ok('已配置手机推送 webhook')); }
      if (flag('transport')) { patch.transport = flag('transport'); console.log(ok(`传输方式 = ${flag('transport')}`)); }
      if (flag('cli-path')) { patch.cliPath = flag('cli-path'); console.log(ok(`lceda-pro 路径 = ${flag('cli-path')}`)); }
      if (argv.includes('--ai')) {
        const provider = String(flag('provider', 'zhipu')); const preset = AI_PRESETS[provider]; if (!preset) die(`未知提供商 ${provider}，可选：${Object.keys(AI_PRESETS).join(' / ')}`);
        const key = flag('key') || process.env.LCEDA_MCP_AI_API_KEY || null; const local = /^(ollama|lmstudio)$/.test(provider);
        if (!key && !local) { console.error(warn(`未提供 API Key：--key <KEY> 或设置环境变量 ${preset.envKeys.filter((k) => k !== 'LCEDA_MCP_AI_API_KEY').join(' / ') || 'LCEDA_MCP_AI_API_KEY'}`)); console.error(paint(C.dim + '  （本地模型请用 --provider ollama 或 lmstudio，无需 Key）')); }
        patch.ai = { ...(patch.ai || {}), provider, ...(key ? { apiKey: key } : {}), ...(flag('model') ? { model: flag('model') } : {}), ...(flag('vision-model') ? { visionModel: flag('vision-model') } : {}) };
        console.log(ok(`AI 提供商 = ${preset.name} · 模型 ${flag('model') || preset.model}${key ? ' · Key 已写入配置' : ''}`));
      }
      if (Object.keys(patch).length) saveUserConfig(patch, file);
      console.log(paint(`\n${C.dim}配置文件：${file}${C.reset}`));
      const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
      console.log(JSON.stringify(cfg, null, 2).replace(/("apiKey":\s*")[^"]+/g, '$1***'));
      console.log(paint(`\n${C.dim}提示：Key 也可放环境变量；运行 lceda-mcp doctor 检查${C.reset}`)); return;
    }
    case 'register': case 'unregister': {
      banner(); const scope = flag('scope', 'workspace'); const name = flag('name', 'lceda-mcp');
      const file = scope === 'user' ? path.join(os.homedir(), '.zcode', 'cli', 'config.json') : path.join(process.cwd(), '.zcode', 'config.json');
      let cfg = {}; if (fs.existsSync(file)) { try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { die(`${file} 不是合法 JSON：${e.message}（请先修复）`); } }
      cfg.mcp = cfg.mcp || {}; cfg.mcp.servers = cfg.mcp.servers && typeof cfg.mcp.servers === 'object' ? cfg.mcp.servers : {};
      if (cmd === 'unregister') { if (!cfg.mcp.servers[name]) { console.log(warn(`${file} 里没有 ${name}`)); return; } delete cfg.mcp.servers[name]; if (!Object.keys(cfg.mcp.servers).length) delete cfg.mcp.servers; fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n'); console.log(ok(`已从 ${file} 移除 ${name}（重启会话生效）`)); return; }
      if (fs.existsSync(file)) { const bak = `${file}.bak-${Date.now()}`; fs.copyFileSync(file, bak); console.log(ok(`已备份 → ${bak}`)); }
      const node = process.execPath.replace(/\\/g, '/');
      const entry = { type: 'stdio', command: node, args: [path.join(ROOT, 'src', 'index.js').replace(/\\/g, '/')], cwd: ROOT.replace(/\\/g, '/'), env: { LCEDA_MCP_TRANSPORT: flag('transport') || 'auto' }, timeoutMs: 120000 };
      const existed = cfg.mcp.servers[name]; cfg.mcp.servers[name] = { ...(existed || {}), ...entry };
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
      console.log(ok(`已注册 ${paint(C.bold + name + C.reset)} → ${file}`));
      console.log(paint(`  ${C.dim}command: ${entry.command} ${entry.args.join(' ')}${C.reset}`));
      console.log(paint(`  ${C.dim}ZCode 会在下次会话启动时自动连接；Settings → MCP 可查看状态。重启会话后对 AI 说“env_doctor”验证。${C.reset}`));
      if (scope === 'workspace') console.log(paint(`  ${C.dim}想让所有项目都能用：lceda-mcp register --scope user${C.reset}`)); return;
    }
    case 'build-ext': { await import('./build-extension.mjs'); return; }
    case 'gen-icons': { await import('../tools/gen-icons.mjs'); return; }
    default: die(`未知命令 ${cmd}（lceda-mcp help 查看用法）`);
  }
}
main().catch((e) => { console.error(paint(`${C.red}✗ ${e.stack || e.message}${C.reset}`)); process.exit(1); });
