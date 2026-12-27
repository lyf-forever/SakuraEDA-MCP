// ⚡ 电小樱 · 桥接传输（旧版专业版 V2.2/V3.x 也能接入）
// 架构：MCP 进程 ⇄ Hub(HTTP) ⇄ 桥接扩展(.eext，在 EDA 内，长轮询领任务) ⇄ eda.* API
// 扩展不能开监听端口（沙箱限制），所以由扩展主动连到 Hub。
import { TransportError, pass, warn, fail } from './index.js';

export class BridgeTransport {
  constructor(cfg) {
    this.mode = 'bridge';
    this.base = String(cfg.bridge?.url || 'http://127.0.0.1:7357').replace(/\/$/, '');
    this.token = cfg.bridge?.token || process.env.LCEDA_MCP_HUB_TOKEN || null;
    this.session = 'bridge';
    this.ownSession = false;
    this.status = null;
    this.capabilities = {};
  }
  get meta() { return { mode: 'bridge', hub: this.base, connected: !!this.status?.connected, edaVersion: this.status?.edaVersion || null }; }

  async #fetch(p, opts = {}, timeoutMs = 15000) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(this.base + p, { ...opts, signal: ctrl.signal, headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}), ...(opts.headers || {}) } });
      const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* non-json */ }
      return { status: res.status, json, text };
    } finally { clearTimeout(t); }
  }

  async doctor() {
    const checks = [];
    let r;
    try { r = await this.#fetch('/bridge/status'); } catch (e) { checks.push(fail('Hub 服务', `无法连接 ${this.base}：${e.message}`, '启动 Hub：node bin/lceda-mcp.js hub（或在 MCP 启动参数加 --hub）')); return { ok: false, mode: 'bridge', summary: 'Hub 未运行', checks }; }
    const st = r.json || {};
    this.status = st;
    if (!st.connected) { checks.push(warn('桥接扩展', `Hub 在线(${this.base})，但没有扩展连接`, '在立创EDA专业版：高级 → 扩展管理器 → 导入 bridge-extension 的 .eext，启用“外部交互”，菜单 ⚡电小樱桥接 → 连接 Hub')); return { ok: false, mode: 'bridge', summary: '扩展未连接', checks, status: st }; }
    checks.push(pass('Hub 服务', this.base));
    checks.push(pass('桥接扩展', `已连接 EDA ${st.edaVersion || '?'}，扩展 v${st.extVersion || '?'}，client=${st.clientId || '?'}`));
    this.capabilities = st.capabilities || {};
    return { ok: true, mode: 'bridge', summary: `桥接扩展在线（EDA ${st.edaVersion || '?'}）`, checks, status: st };
  }

  async invoke(fn, args, { timeoutMs = 60000 } = {}) {
    const r = await this.#fetch('/bridge/invoke', { method: 'POST', body: JSON.stringify({ code: `return await (${fn.toString()})(eda, a);`, args: args ?? null, timeoutMs }) }, timeoutMs + 5000);
    if (!r.json) throw new TransportError(`Hub 返回异常 (${r.status}): ${r.text.slice(0, 300)}`, 'BRIDGE_BAD_RESPONSE');
    const j = r.json;
    if (!j.ok) throw new TransportError(j.error?.message || j.error || '桥接执行失败', j.error?.code || 'BRIDGE_ERROR', { logs: j.logs });
    if (j.value && typeof j.value === 'object' && j.value.ok === false) throw new TransportError(j.value.message || j.value.error || 'EDA 业务操作失败', j.value.code || 'EDA_ERROR', { logs: j.logs, value: j.value });
    this.status = { ...(this.status || {}), connected: true, edaVersion: j.edaVersion || this.status?.edaVersion };
    return j.value;
  }
  async listSessions() { const r = await this.#fetch('/bridge/status'); return r.json?.connected ? [{ sessionId: 'bridge', status: 'alive', origin: 'user', title: r.json.projectName || 'EDA' }] : []; }
  async openSession() { throw new TransportError('桥接模式请在立创EDA专业版中手动打开工程（扩展跟随当前激活的工程窗口）', 'BRIDGE_MANUAL_OPEN'); }
  async closeSession() { return true; }
}
