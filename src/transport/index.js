// ⚡ 电小樱 · 传输层抽象
// 统一接口：transport.invoke(fn, args, opts)
//   fn 是一个“自包含”的异步函数 (eda, a) => {...}，源码会被发送到 EDA 内执行：
//     · cli    → 官方 `lceda-pro invoke --code-file -`（需要专业版 ≥ V4.1.70）
//     · bridge → 桥接扩展（.eext）通过 Hub 长轮询领取任务并在 EDA 内执行
//     · sim    → 内置模拟器（教学 / 测试 / 无 EDA 演示）
import { CliTransport } from './cli.js';
import { BridgeTransport } from './bridge.js';
import { SimTransport } from './sim.js';

export class TransportError extends Error {
  constructor(message, code = 'TRANSPORT_ERROR', extra = {}) { super(message); this.name = 'TransportError'; this.code = code; Object.assign(this, extra); }
}

/** 把 invoke 的返回值/异常规范化 */
export function ok(value, meta = {}) { return { ok: true, value, ...meta }; }

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

/** 用源码在给定 eda 对象上执行（模拟器 & 自检用；保证模板自包含） */
export async function runSource(fn, eda, args) {
  const src = `return await (${fn.toString()})(eda, a);`;
  const f = new AsyncFunction('eda', 'a', src);
  return f(eda, args);
}

export function fnName(fn) { return fn.name || 'anonymous'; }

/**
 * 创建传输层
 * @param cfg 配置（loadConfig 结果）
 * @param opts { mode?: 'auto'|'cli'|'bridge'|'sim', log? }
 */
export function createTransport(cfg, opts = {}) {
  const want = (opts.mode || cfg.transport || 'auto').toLowerCase();
  const sim = () => new SimTransport(cfg);
  if (want === 'sim') return sim();
  if (want === 'cli') return new CliTransport(cfg);
  if (want === 'bridge') return new BridgeTransport(cfg);
  // auto：优先官方 CLI，其次桥接扩展，最后模拟器
  const order = [new CliTransport(cfg), new BridgeTransport(cfg)];
  return new AutoTransport(order, sim());
}

class AutoTransport {
  constructor(candidates, fallback) { this.mode = 'auto'; this.candidates = candidates; this.fallback = fallback; this.chosen = null; }
  async pick() {
    if (this.chosen) return this.chosen;
    for (const t of this.candidates) {
      try { const d = await t.doctor(); if (d.ok) { this.chosen = t; return t; } } catch { /* 下一个 */ }
    }
    this.chosen = this.fallback;
    return this.fallback;
  }
  get modeName() { return this.chosen ? this.chosen.mode : 'auto'; }
  async doctor() {
    const reports = [];
    for (const t of this.candidates) { try { reports.push(await t.doctor()); } catch (e) { reports.push({ ok: false, mode: t.mode, summary: e.message, checks: [] }); } }
    const chosen = reports.find((r) => r.ok);
    if (chosen) { this.chosen = this.candidates.find((t) => t.mode === chosen.mode); }
    else { this.chosen = this.fallback; }
    const simDoc = await this.fallback.doctor();
    return { ok: true, mode: this.chosen.mode, summary: chosen ? `已选择 ${chosen.mode} 传输` : '未检测到可用的 EDA 连接，已切换到内置模拟器（sim）。安装 V4.1.70+ 或桥接扩展后可自动切换。', checks: [...reports.flatMap((r) => r.checks.map((c) => ({ ...c, via: r.mode }))), ...simDoc.checks], alternatives: reports.map((r) => ({ mode: r.mode, ok: r.ok, summary: r.summary })) };
  }
  async invoke(fn, args, o) { const t = await this.pick(); return t.invoke(fn, args, o); }
  async listSessions() { const t = await this.pick(); return t.listSessions(); }
  async openSession(p, o) { const t = await this.pick(); return t.openSession(p, o); }
  async closeSession(id, o) { const t = await this.pick(); return t.closeSession(id, o); }
  get session() { return this.chosen ? this.chosen.session : null; }
  get meta() { return this.chosen ? this.chosen.meta : {}; }
}

export { pass, warn, fail, CliTransport } from './cli.js'; export { BridgeTransport } from './bridge.js'; export { SimTransport } from './sim.js';
