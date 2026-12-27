// ⚡ 电小樱 · 模拟器传输（无 EDA 时的内置仿真后端）
import path from 'node:path';
import fs from 'node:fs';
import { MockEda } from '../core/sim/mock-eda.js';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// 模板前置代码用到 FileReader（EDA 内是浏览器环境），Node 里补一个最小实现
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsDataURL(blob) { blob.arrayBuffer().then((buf) => { this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`; this.onloadend && this.onloadend(); this.onload && this.onload(); }).catch((e) => { this.error = e; this.onerror && this.onerror(e); }); }
    readAsText(blob) { blob.text().then((t) => { this.result = t; this.onload && this.onload(); }); }
  };
}

export class SimTransport {
  constructor(cfg) {
    this.mode = 'sim';
    this.session = 'sim';
    this.ownSession = false;
    this.mock = new MockEda({ projectsDir: path.join(cfg.dataDir || '.', 'sim', 'projects') });
    this.version = 'sim';
    this.capabilities = { simulated: true, hasSourceApi: true, hasUltraFastRoute: true };
  }
  get meta() { return { mode: 'sim', simulated: true, project: this.mock.current?.name || null }; }
  doctor() {
    return Promise.resolve({ ok: true, mode: 'sim', simulated: true, summary: '内置模拟器（教学/测试模式，不是真实 EDA）', checks: [{ ok: true, level: 'warn', name: '传输', detail: 'SimTransport：所有操作在内存模型里完成，可用于演示、教学、单元测试；不会改动真实工程' }] });
  }
  async invoke(fn, args, _opts = {}) {
    const src = `return await (${fn.toString()})(eda, a);`;
    const f = new AsyncFunction('eda', 'a', src);
    const value = await f(this.mock.eda, args);
    if (value && typeof value === 'object' && value.simulated === undefined) value.simulated = true;
    return value;
  }
  async listSessions() { return [{ sessionId: 'sim', renderId: 'sim', status: 'alive', headless: false, origin: 'cli', path: null, title: this.mock.current?.name || '(无工程)' }]; }
  async openSession(projectPath, _opts = {}) {
    const name = projectPath ? path.basename(String(projectPath)).replace(/\.eprj\d?$/i, '') : 'sim-project';
    const p = await this.mock.eda.dmt_Project.createProject(name, name.replace(/[^\w-]/g, '-'), undefined, undefined, 'sim', undefined, 'EPRJ3');
    await this.mock.eda.dmt_Project.openProject(p);
    return { sessionId: 'sim', renderId: 'sim', path: projectPath, headless: true };
  }
  async closeSession() { this.mock.current = null; return true; }
  async doc() { return { ok: false, error: '模拟器不提供在线 API 文档，请使用离线索引 doc_api' }; }
  /** 把模拟器内存状态导出为 JSON（调试/教学用） */
  dump() {
    const m = this.mock; const cur = m.current; if (!cur) return null;
    const out = { project: { uuid: cur.uuid, name: cur.name }, docs: {}, pcbs: {} };
    for (const [u, d] of cur.docs) out.docs[u] = { name: d.name, components: [...d.components.values()].map((c) => ({ id: c.id, designator: c.designator, mpn: c.dev.mpn, x: c.x, y: c.y, type: c.type, net: c.net })), wires: [...d.wires.values()].map((w) => ({ id: w.id, net: w.net, points: w.points })), labels: d.labels };
    for (const [u, d] of cur.pcbs) out.pcbs[u] = { name: d.name, components: [...d.components.values()].map((c) => ({ designator: c.designator, x: c.x, y: c.y, layer: c.layer, rotation: c.rotation, footprint: c.dev.footprint })), lines: d.lines.size, vias: d.vias.size, outline: d.outline() };
    return out;
  }
  saveDump(file) { const d = this.dump(); if (d) fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(d, null, 2)); return !!d; }
}
