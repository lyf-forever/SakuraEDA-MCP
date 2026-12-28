// ⚡ 电小樱 · 配置加载（默认值 → 用户配置 → 项目配置 → 环境变量 → 启动参数）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { defaultDataDir } from './core/util.js';

export const AI_PRESETS = {
  zhipu: { name: '智谱 GLM（bigmodel）', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.6', envKeys: ['LCEDA_MCP_AI_API_KEY', 'ZHIPU_API_KEY', 'GLM_API_KEY', 'BIGMODEL_API_KEY'], visionModel: 'glm-4.6v' },
  deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', envKeys: ['LCEDA_MCP_AI_API_KEY', 'DEEPSEEK_API_KEY'] },
  moonshot: { name: 'Moonshot Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', envKeys: ['LCEDA_MCP_AI_API_KEY', 'MOONSHOT_API_KEY'] },
  dashscope: { name: '阿里云百炼 Qwen（兼容模式）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', envKeys: ['LCEDA_MCP_AI_API_KEY', 'DASHSCOPE_API_KEY'] },
  openai: { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', envKeys: ['LCEDA_MCP_AI_API_KEY', 'OPENAI_API_KEY'] },
  ollama: { name: 'Ollama（本地）', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', envKeys: [] },
  lmstudio: { name: 'LM Studio（本地）', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model', envKeys: [] },
  custom: { name: '自定义 OpenAI 兼容接口', baseUrl: '', model: '', envKeys: ['LCEDA_MCP_AI_API_KEY'] },
};

const DEFAULTS = () => ({
  transport: 'auto', // auto | cli | bridge | sim
  cliPath: null, // lceda-pro 可执行文件；为空则自动探测
  bridge: { url: 'http://127.0.0.1:7357', token: null },
  hub: { enabled: true, port: 7357, lan: false, open: false }, // Hub：控制台/手机端/桥接扩展共用的本地服务
  dataDir: defaultDataDir(),
  projectsDir: null, // 为空则读取 LCEDA-Pro/config.json 的 APP_PROJECT_DIR
  ai: { provider: null, baseUrl: null, apiKey: null, model: null, temperature: 0.3, maxTokens: 4096, timeoutMs: 120000, visionModel: null },
  site: { dir: null, title: 'Lyf', subtitle: '樱花硬件实验室 · Sakura Hardware Lab', baseUrl: '', autoPublish: true, deploy: 'local' },
  parts: { cacheTtlHours: 24, preferBasic: true, maxCandidates: 40 },
  safety: { snapshotBeforeWrite: true, requireApprovalForPlace: false },
  // VSCode 固件工作区（lceda-pro_ai_boards）
  vscode: { command: null, workspace: null, openMode: 'reuse', profile: 'lceda-pro_ai_boards', exe: null },
  locale: 'zh-CN',
  logLevel: 'info',
});

function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
function deepMerge(base, extra) {
  if (!isObj(base) || !isObj(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

/** 探测 LCEDA-Pro 数据目录与工程目录 */
export function detectLcedaPaths() {
  const dataDir = path.join(os.homedir(), 'Documents', 'LCEDA-Pro');
  const cfg = readJson(path.join(dataDir, 'config.json'));
  const projectsDirs = (cfg?.APP_PROJECT_DIR || []).filter((p) => !/example-projects/i.test(p));
  const candidates = [
    process.env.LCEDA_PRO_PATH,
    'C:/Program Files/lceda-pro/lceda-pro.exe',
    'D:/嘉立创EDA/lceda-pro/lceda-pro.exe',
    'E:/嘉立创EDA/lceda-pro/lceda-pro.exe',
    'C:/Program Files/easyeda-pro/easyeda-pro.exe',
  ].filter(Boolean);
  let cliPath = null;
  for (const p of candidates) if (fs.existsSync(p)) { cliPath = p; break; }
  const installs = candidates.filter((p) => fs.existsSync(p));
  return { dataDir, config: cfg, projectsDirs, projectsDir: projectsDirs[0] || path.join(dataDir, 'projects'), cliPath, installs, mode: cfg?.type || null };
}

/** 读取并合并配置。overrides 为 CLI 启动参数（优先级最高） */
export function loadConfig(overrides = {}, cwd = process.cwd()) {
  let cfg = DEFAULTS();
  const userFile = process.env.LCEDA_MCP_CONFIG || path.join(defaultDataDir(), 'config.json');
  const projFile = path.join(cwd, 'lceda-mcp.config.json');
  const layers = [readJson(userFile), readJson(projFile)];
  for (const l of layers) if (l) cfg = deepMerge(cfg, l);

  // 环境变量
  const e = process.env;
  if (e.LCEDA_MCP_TRANSPORT) cfg.transport = e.LCEDA_MCP_TRANSPORT;
  if (e.LCEDA_MCP_CLI_PATH) cfg.cliPath = e.LCEDA_MCP_CLI_PATH;
  if (e.LCEDA_MCP_DATA_DIR) cfg.dataDir = e.LCEDA_MCP_DATA_DIR;
  if (e.LCEDA_MCP_PROJECTS_DIR) cfg.projectsDir = e.LCEDA_MCP_PROJECTS_DIR;
  if (e.LCEDA_MCP_HUB_PORT) cfg.hub.port = Number(e.LCEDA_MCP_HUB_PORT);
  if (e.LCEDA_MCP_HUB_LAN) cfg.hub.lan = !/^(0|false|no)$/i.test(e.LCEDA_MCP_HUB_LAN);
  if (e.LCEDA_MCP_HUB) cfg.hub.enabled = !/^(0|false|no)$/i.test(e.LCEDA_MCP_HUB);
  if (e.LCEDA_MCP_HUB_TOKEN) cfg.hub.token = e.LCEDA_MCP_HUB_TOKEN;
  if (e.LCEDA_MCP_SITE_URL) cfg.site.baseUrl = e.LCEDA_MCP_SITE_URL;
  if (e.LCEDA_MCP_PUSH_URL) cfg.site.pushUrl = e.LCEDA_MCP_PUSH_URL;
  if (e.LCEDA_MCP_AI_API_KEY) cfg.ai.apiKey = e.LCEDA_MCP_AI_API_KEY;
  if (e.LCEDA_MCP_AI_PROVIDER) cfg.ai.provider = e.LCEDA_MCP_AI_PROVIDER;
  if (e.LCEDA_MCP_AI_MODEL) cfg.ai.model = e.LCEDA_MCP_AI_MODEL;
  if (e.LCEDA_MCP_AI_BASE_URL) cfg.ai.baseUrl = e.LCEDA_MCP_AI_BASE_URL;
  if (e.LCEDA_MCP_SITE_DIR) cfg.site.dir = e.LCEDA_MCP_SITE_DIR;
  if (e.LCEDA_MCP_VSCODE) cfg.vscode.command = e.LCEDA_MCP_VSCODE;
  if (e.LCEDA_MCP_VSCODE_PROFILE) cfg.vscode.profile = e.LCEDA_MCP_VSCODE_PROFILE;
  if (e.LCEDA_MCP_VSCODE_WORKSPACE) cfg.vscode.workspace = e.LCEDA_MCP_VSCODE_WORKSPACE;
  cfg = deepMerge(cfg, overrides);

  // 路径展开
  cfg.dataDir = expand(cfg.dataDir);
  if (!cfg.site.dir) cfg.site.dir = path.join(cfg.dataDir, 'site');
  cfg.site.dir = expand(cfg.site.dir);

  const detected = detectLcedaPaths();
  cfg.detected = detected;
  if (!cfg.cliPath) cfg.cliPath = detected.cliPath;
  if (!cfg.projectsDir) cfg.projectsDir = detected.projectsDir;
  cfg.projectsDir = expand(cfg.projectsDir);
  if (!cfg.vscode.workspace) cfg.vscode.workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'lceda-pro_ai_boards');
  cfg.vscode.workspace = expand(cfg.vscode.workspace);
  cfg.files = { userConfig: userFile, projectConfig: projFile };
  return cfg;
}

export function expand(p) {
  if (!p) return p;
  return String(p).replace(/^~(?=$|[\\/])/, os.homedir()).replace(/%USERPROFILE%/gi, os.homedir()).replace(/\$\{HOME\}/g, os.homedir());
}

/** 写入用户级配置（保留未知字段） */
export function saveUserConfig(patch, file = process.env.LCEDA_MCP_CONFIG || path.join(defaultDataDir(), 'config.json')) {
  const cur = readJson(file) || {};
  const next = deepMerge(cur, patch);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2));
  return { file, config: next };
}

/** 解析 AI 配置：返回 {ok, provider, baseUrl, apiKey, model, reason} */
export function resolveAi(cfg) {
  const ai = cfg.ai || {};
  let provider = (ai.provider || detectProviderFromEnv() || '').toLowerCase();
  if (!provider) return { ok: false, reason: '未配置 AI。请运行 `npx lceda-mcp setup --ai` 或设置 LCEDA_MCP_AI_PROVIDER / LCEDA_MCP_AI_API_KEY' };
  const preset = AI_PRESETS[provider];
  if (!preset) return { ok: false, reason: `未知 AI 提供商 "${provider}"，可选：${Object.keys(AI_PRESETS).join(' / ')}` };
  let apiKey = ai.apiKey || preset.envKeys.map((k) => process.env[k]).find(Boolean) || null;
  if (provider === 'custom' && !apiKey) apiKey = process.env.LCEDA_MCP_AI_API_KEY || null;
  const local = /^(ollama|lmstudio)$/.test(provider);
  if (!apiKey && !local) return { ok: false, reason: `AI 提供商 ${provider} 缺少 API Key（环境变量 ${preset.envKeys.filter((k) => k !== 'LCEDA_MCP_AI_API_KEY').join(' / ') || 'LCEDA_MCP_AI_API_KEY'}）` };
  const baseUrl = (ai.baseUrl || preset.baseUrl || '').replace(/\/$/, '');
  if (!baseUrl) return { ok: false, reason: '缺少 baseUrl' };
  return { ok: true, provider, providerName: preset.name, baseUrl, apiKey: apiKey || 'local', model: ai.model || preset.model, visionModel: ai.visionModel || preset.visionModel || ai.model || preset.model, temperature: ai.temperature ?? 0.3, maxTokens: ai.maxTokens ?? 4096, timeoutMs: ai.timeoutMs ?? 120000 };
}

function detectProviderFromEnv() {
  const e = process.env;
  if (e.ZHIPU_API_KEY || e.GLM_API_KEY || e.BIGMODEL_API_KEY) return 'zhipu';
  if (e.DEEPSEEK_API_KEY) return 'deepseek';
  if (e.MOONSHOT_API_KEY) return 'moonshot';
  if (e.DASHSCOPE_API_KEY) return 'dashscope';
  if (e.OPENAI_API_KEY) return 'openai';
  return null;
}

/** 生成默认配置文件（首次搭建用） */
export function writeDefaultConfig(file = path.join(defaultDataDir(), 'config.json')) {
  const tpl = {
    $schema: 'https://example.invalid/lceda-mcp.schema.json',
    _说明: '⚡ 电小樱 · SakuraEDA MCP 配置。所有字段可省略，详细说明见 docs/03-配置参考.md',
    transport: 'auto',
    cliPath: null,
    hub: { enabled: true, port: 7357, lan: false },
    ai: { provider: 'zhipu', apiKey: '', model: '' },
    site: { title: 'Lyf', subtitle: '樱花硬件实验室 · Sakura Hardware Lab', baseUrl: '', autoPublish: true },
  };
  if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(tpl, null, 2)); return { file, created: true }; }
  return { file, created: false };
}
