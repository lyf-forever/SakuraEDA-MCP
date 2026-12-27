// ⚡ 电小樱 · 官方 CLI 传输（lceda-pro，专业版 ≥ V4.1.70）
// 文档：https://prodocs.lceda.cn/cn/api/guide/cli.html
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { TransportError } from './index.js';

export const MIN_CLI_VERSION = [4, 1, 70];

export function parseVersion(v) {
  const s = String(v || '').trim().replace(/^v/i, '');
  const m = s.match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  let a = Number(m[1]); const b = Number(m[2] || 0), c = Number(m[3] || 0);
  // 安装目录 version 文件把 4.1.x 写成 41.2.1（发布号 41 = major 4, minor 1）
  if (a >= 10 && m[2] !== undefined) { const str = String(a); if (str.length >= 2) { a = Number(str[0]); const minor = Number(str.slice(1)); return [a, minor, b]; } }
  return [a, b, c];
}
export function cmpVersion(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export class CliTransport {
  constructor(cfg) {
    this.mode = 'cli';
    this.cli = cfg.cliPath || null;
    this.cfg = cfg;
    this.session = null; // 本进程打开的会话
    this.ownSession = false;
    this.version = this.#readVersionFile();
    this.capabilities = { hasSourceApi: cmpVersion(this.version, '4.1.91') >= 0, hasUltraFastRoute: cmpVersion(this.version, '4.1.79') >= 0, hasBatchSearch: cmpVersion(this.version, '4.1.103') >= 0, hasDrcDetailed: cmpVersion(this.version, '4.1.93') >= 0 };
  }

  /** 不启动程序，直接读安装目录的 version 文件（旧版本运行 --help 会直接拉起 GUI！） */
  #readVersionFile() {
    if (!this.cli) return null;
    // 安装目录的 version 文件不可靠（有的写成 41.2.1，实际是 4.1.140）。
    // 策略：V2.2 的 version 文件以 "2." 开头 → 直接判定不支持，绝不 spawn（旧版 --help 会拉起 GUI）。
    // V4 起 --help 是安全的，用它自报版本 "JLCEDA Pro 4.1.140.<hash>"。
    try {
      const raw = fs.readFileSync(path.join(path.dirname(this.cli), 'version'), 'utf8').trim();
      if (/^2\./i.test(raw)) return raw;
    } catch { /* ignore */ }
    try {
      const r = spawnSync(this.cli, ['--help'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
      const m = String(r.stdout || '').match(/(?:JLCEDA|EasyEDA)\s*Pro\s+(\d+\.\d+\.\d+(?:\.\d+)?)/i);
      if (m) return m[1];
    } catch { /* ignore */ }
    try { return fs.readFileSync(path.join(path.dirname(this.cli), 'version'), 'utf8').trim() || null; } catch { return null; }
  }

  get meta() { return { mode: this.mode, cli: this.cli, version: this.version, session: this.session }; }

  async run(args, { input, timeoutMs = 120000 } = {}) {
    if (!this.cli) throw new TransportError('未找到 lceda-pro 可执行文件，请在配置中设置 cliPath', 'CLI_NOT_FOUND');
    const needVersion = !args.includes('--help') && !['doctor', 'doc', 'format'].includes(args[0]);
    if (needVersion && (!this.version || cmpVersion(this.version, MIN_CLI_VERSION.join('.')) < 0)) {
      throw new TransportError(`当前立创EDA专业版版本 ${this.version || '未知'} 不支持内置 CLI（需要 ≥ V${MIN_CLI_VERSION.join('.')}）。请到 https://lceda.cn/page/download 升级，或改用桥接扩展(transport=bridge) / 模拟器(transport=sim)。`, 'CLI_VERSION_UNSUPPORTED', { version: this.version });
    }
    return new Promise((resolve, reject) => {
      const child = spawn(this.cli, args, { windowsHide: true, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill(); reject(new TransportError(`CLI 超时（${timeoutMs}ms）: lceda-pro ${args.join(' ')}`, 'CLI_TIMEOUT')); }, timeoutMs + 15000);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); reject(new TransportError(`无法启动 CLI: ${e.message}`, 'CLI_SPAWN_FAILED')); });
      child.on('close', (code) => {
        clearTimeout(timer);
        const json = parseEnvelope(out);
        if (json) return resolve(json);
        if (code === 0 && !out.trim()) return resolve({ ok: true, value: null });
        reject(new TransportError(`CLI 输出无法解析 (exit ${code})`, 'CLI_BAD_OUTPUT', { stdout: out.slice(0, 2000), stderr: err.slice(0, 2000) }));
      });
      if (input) child.stdin.end(input);
    });
  }

  async doctor() {
    const checks = [];
    let ok = true;
    const found = !!this.cli;
    checks.push(found ? pass('CLI 路径', this.cli) : fail('CLI 路径', '未找到 lceda-pro', '安装专业版 V4.1.70+，或在配置中设置 cliPath'));
    if (!found) return { ok: false, mode: 'cli', summary: '未找到官方 CLI', checks };
    const verOk = !!this.version && cmpVersion(this.version, MIN_CLI_VERSION.join('.')) >= 0;
    checks.push(verOk ? pass('客户端版本', `V${this.version} ≥ V${MIN_CLI_VERSION.join('.')}，支持内置 CLI`) : fail('客户端版本', `V${this.version || '未知'} < V${MIN_CLI_VERSION.join('.')}，无内置 CLI`, '到 https://lceda.cn/page/download 升级到最新版（免费）'));
    if (!verOk) return { ok: false, mode: 'cli', summary: `客户端版本过低（V${this.version || '?'}）`, checks, version: this.version };
    try {
      const d = await this.run(['doctor']);
      const v = d.value || {};
      const connected = !!v.connected;
      checks.push(pass('桥接服务', `endpoint=${v.endpoint || '?'} bridge=${v.bridgeVersion || '?'} versionMatch=${v.versionMatch}`));
      checks.push(connected ? pass('编辑器', '已连接运行中的编辑器') : warn('编辑器', '没有运行中的编辑器（可以用 open 打开/启动）'));
      return { ok: true, mode: 'cli', summary: connected ? '官方 CLI 就绪，编辑器在线' : '官方 CLI 就绪，编辑器未运行（首次操作时会自动启动）', checks, version: this.version, endpoint: v };
    } catch (e) {
      checks.push(fail('doctor 探测', e.message));
      return { ok: false, mode: 'cli', summary: 'doctor 探测失败', checks, version: this.version };
    }
  }

  async #ensureSession() {
    if (this.session) return this.session;
    const list = await this.run(['session', 'list']);
    const sessions = Array.isArray(list.value) ? list.value : list.value?.sessions || [];
    if (sessions.length) { this.session = sessions[0].sessionId; this.ownSession = false; return this.session; }
    return null;
  }

  async listSessions() {
    const list = await this.run(['session', 'list']);
    return Array.isArray(list.value) ? list.value : list.value?.sessions || [];
  }

  /** 打开工程（.eprj/.eprj2/.eprj3/.elib）。path 为空则打开空白编辑器 */
  async openSession(projectPath, { headless = false } = {}) {
    const args = ['open'];
    if (projectPath) args.push('--path', projectPath);
    if (headless) args.push('--headless');
    const r = await this.run(args, { timeoutMs: 180000 });
    if (!r.ok) throw new TransportError(`打开失败: ${r.error?.message || ''}`, 'CLI_OPEN_FAILED', { raw: r });
    this.session = r.value.sessionId;
    this.ownSession = true;
    return r.value;
  }

  async closeSession(id = this.session, { destroy = false } = {}) {
    if (!id) return null;
    const r = await this.run(['session', 'close', '--session', String(id), ...(destroy ? ['--destroy'] : [])]);
    if (id === this.session) { this.session = null; this.ownSession = false; }
    return r.value;
  }

  /** 执行自包含函数 */
  async invoke(fn, args, { timeoutMs = 60000, session } = {}) {
    const sid = session || this.session || (await this.#ensureSession());
    if (!sid) throw new TransportError('没有可用的编辑器会话。请先在立创EDA专业版中打开一个工程，或调用 project_create/project_open。', 'NO_SESSION');
    // 新版 CLI：源码在编辑器命令空间执行，参数从 __CLI__.args 读；eda 是全局对象。
    // 用一层 wrapper 保持我们所有模板的 (eda, a) 签名不变（三种传输共用同一份模板）。
    const code = `const __a = (typeof __CLI__ !== 'undefined' && __CLI__ && __CLI__.args) ? __CLI__.args : {};\nreturn await (${fn.toString()})(eda, __a);`;
    const cliArgs = ['invoke', '--session', String(sid), '--code-file', '-', '--timeout', String(timeoutMs)];
    if (args !== undefined && args !== null) cliArgs.push('--args', JSON.stringify(args));
    const r = await this.run(cliArgs, { input: code, timeoutMs });
    if (!r.ok) throw new TransportError(r.error?.message || 'invoke 失败', r.error?.code || 'EXECUTION_ERROR', { logs: r.logs });
    if (r.value && typeof r.value === 'object' && r.value.ok === false) {
      throw new TransportError(r.value.message || r.value.error || 'EDA 业务操作失败', r.value.code || 'EDA_ERROR', { logs: r.logs, value: r.value });
    }
    return r.value;
  }

  /** 查询 API 文档（透传） */
  async doc(kind, extra = []) {
    const r = await this.run(['doc', kind, ...extra]);
    return r.ok ? r.value : r;
  }

  async formatValidate(file, extra = []) {
    const r = await this.run(['format', 'validate', '--file', file, ...extra]);
    return r.ok ? r.value : r;
  }
}

/** 解析 CLI 的 JSON 信封：{ok, value, logs, durationMs} | {ok:false, error:{code,message}} */
export function parseEnvelope(out) {
  const s = String(out).trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch { /* 可能有日志前缀，找最后一个 JSON 对象 */ }
  const start = s.indexOf('{');
  if (start < 0) return null;
  // 从第一个 { 开始做括号配对
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; } } }
  }
  return null;
}

export const pass = (name, detail, hint) => ({ ok: true, level: 'pass', name, detail, hint });
export const warn = (name, detail, hint) => ({ ok: true, level: 'warn', name, detail, hint });
export const fail = (name, detail, hint) => ({ ok: false, level: 'fail', name, detail, hint });
