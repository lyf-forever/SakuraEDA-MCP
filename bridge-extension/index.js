// ⚡ 电小樱桥接 · SakuraEDA Bridge — 立创EDA专业版扩展入口
// 作用：EDA 扩展沙箱里不能开监听端口，所以由扩展主动长轮询本机 Hub（默认 http://127.0.0.1:7357），
//       取回 MCP 侧下发的 API 代码片段，在本扩展上下文里用 eda.* 执行，再把结果回传。
// 兼容：立创EDA专业版 V2.2 / V3.x / V4（没有内置 CLI 的旧版本也能被 AI 操控）。
/* global eda */
(function () {
  const VERSION = '1.0.0';
  const DEFAULT_HUB = 'http://127.0.0.1:7357';
  const store = { get(k, d) { try { const v = localStorage.getItem('sakura_' + k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('sakura_' + k, String(v)); } catch (e) { /* ignore */ } } };
  const state = { hub: store.get('hub', DEFAULT_HUB), clientId: null, running: false, timer: null, busy: false, lastSeen: null, jobs: 0, errors: 0, lastError: null, lastJob: null, edaVersion: null };

  const log = (msg, type) => { try { eda.sys_Log.add(`[电小樱] ${msg}`, type || 'Info'); } catch (e) { /* ignore */ } console.log('[电小樱]', msg); };
  const toast = (msg, t) => { try { eda.sys_ToastMessage.showMessage(msg, 'Info', t || 2500); } catch (e) { /* ignore */ } };
  const info = (title, msg) => { try { eda.sys_Message.showInformationMessage(msg, title); } catch (e) { toast(msg); } };
  const edaVer = () => { try { return eda.sys_Environment.getEditorCurrentVersion(); } catch (e) { return null; } };
  const projectName = () => { try { const d = eda.dmt_Project.getCurrentProjectInfo ? eda.dmt_Project.getCurrentProjectInfo() : null; return d && (d.name || d.projectName) || null; } catch (e) { return null; } };

  const headers = () => ({ 'content-type': 'application/json' });
  async function post(path, body, timeoutMs = 25000) {
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null; const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try { const r = await fetch(state.hub.replace(/\/$/, '') + path, { method: 'POST', headers: headers(), body: JSON.stringify(body || {}), signal: ctrl ? ctrl.signal : undefined }); const j = await r.json(); return j; }
    finally { if (t) clearTimeout(t); }
  }

  // 执行 Hub 下发的代码：`return await (async (eda, a) => {...})(eda, a);`
  function runCode(code, args) {
    const AsyncFunction = (async () => { }).constructor;
    const fn = new AsyncFunction('eda', 'a', code);
    return fn(eda, args == null ? {} : args);
  }

  async function register() {
    state.edaVersion = edaVer();
    const r = await post('/bridge/register', { clientId: state.clientId, edaVersion: state.edaVersion, extVersion: VERSION, projectName: projectName(), capabilities: { bridge: true } }, 8000);
    if (r && r.clientId) state.clientId = r.clientId;
    return r;
  }

  async function loop() {
    if (!state.running) return;
    if (state.busy) return; state.busy = true;
    try {
      const r = await post('/bridge/poll', { clientId: state.clientId, projectName: projectName() }, 26000);
      if (!state.running) return;
      if (r && r.job) {
        state.jobs++; state.lastJob = r.job; const t0 = Date.now();
        try {
          const value = await runCode(r.job.code, r.job.args);
          await post('/bridge/result', { clientId: state.clientId, jobId: r.job.jobId, ok: true, value: value === undefined ? null : value, ms: Date.now() - t0 }, 15000);
          log(`✅ 任务 ${r.job.jobId} 完成（${Date.now() - t0}ms）`, 'Info');
        } catch (e) {
          state.errors++; state.lastError = e && (e.stack || e.message) || String(e);
          await post('/bridge/result', { clientId: state.clientId, jobId: r.job.jobId, ok: false, error: { code: 'EDA_ERROR', message: String(e && e.message || e) }, ms: Date.now() - t0 }, 15000).catch(() => { });
          log(`❌ 任务 ${r.job.jobId} 失败：${e && e.message}`, 'Error');
        }
        schedule(0); return;
      }
      state.lastSeen = new Date().toISOString();
      schedule(50);
    } catch (e) {
      state.lastError = e && e.message || String(e);
      log(`Hub 暂时连不上（${e && e.message}），5 秒后重试…`, 'Warn');
      schedule(5000);
    } finally { state.busy = false; }
  }
  function schedule(ms) { if (!state.running) return; clearTimeout(state.timer); state.timer = setTimeout(loop, ms); }

  // ───── 菜单命令 ─────
  async function sakuraConnect() {
    state.running = true;
    try { const r = await register(); if (r && r.ok) { log(`🔌 已连接 Hub ${state.hub}（client=${state.clientId}，EDA ${state.edaVersion || '?'}）`); toast('🌸 电小樱已连接 Hub，开始长轮询'); schedule(0); } else { toast('Hub 返回异常：' + JSON.stringify(r), 4000); } }
    catch (e) { state.running = false; info('连接失败', `无法连接 Hub ${state.hub}：${e.message}\n\n请先启动 Hub：在 MCP 配置里保持 hub.enabled=true（默认），或运行 npx lceda-mcp hub`); }
  }
  function sakuraSetUrl() {
    try { eda.sys_Dialog.showInputDialog('SakuraEDA Hub 地址', '', '⚡ 电小樱 · 设置 Hub 地址', 'url', state.hub, {}, async (v) => { if (!v) return; state.hub = String(v).trim().replace(/\/$/, ''); store.set('hub', state.hub); toast('Hub 地址已保存：' + state.hub); if (state.running) { state.running = false; clearTimeout(state.timer); setTimeout(() => sakuraConnect(), 100); } }); }
    catch (e) { info('设置 Hub 地址', `请在 localStorage 里设置 sakura_hub，当前：${state.hub}`); }
  }
  function sakuraStatus() { info('⚡ 电小樱桥接状态', `Hub：${state.hub}\n状态：${state.running ? '🟢 运行中' : '⚪ 已暂停'}\n客户端 ID：${state.clientId || '-'}\nEDA 版本：${state.edaVersion || edaVer() || '?'}\n执行任务：${state.jobs} 次，失败 ${state.errors} 次\n最近错误：${state.lastError || '无'}`); }
  function sakuraOpenDashboard() { try { eda.sys_Window.open(state.hub.replace(/\/$/, '') + '/'); } catch (e) { info('控制台', '请在浏览器打开：' + state.hub); } }
  function sakuraToggle() { if (state.running) { state.running = false; clearTimeout(state.timer); toast('⏸ 电小樱桥接已暂停'); log('⏸ 已暂停'); } else { sakuraConnect(); } }
  function sakuraAbout() { info('⚡ 电小樱 · SakuraEDA MCP', `🌸 桥接扩展 v${VERSION} · by Lyf\n\n让 AI 全自动选型 / 画原理图 / PCB 布局布线 / 固件效果预估。\n本扩展只做一件事：把 Hub 下发的 API 代码在本 EDA 里执行。只连接本机 Hub（${state.hub}）。`); }

  // ───── 生命周期 ─────
  function activate() {
    // 把菜单命令挂到全局（headerMenus 的 command 对应全局函数名）
    const cmds = { sakuraConnect, sakuraSetUrl, sakuraStatus, sakuraOpenDashboard, sakuraToggle, sakuraAbout };
    for (const [k, f] of Object.entries(cmds)) { try { (typeof globalThis !== 'undefined' ? globalThis : window)[k] = f; } catch (e) { /* ignore */ } }
    state.edaVersion = edaVer();
    log(`🌸 电小樱桥接 v${VERSION} 已加载（Hub ${state.hub}）。菜单：⚡电小樱 → 连接 Hub`);
    // 自动连接（Hub 没开就静默等待，用户可用菜单重连）
    if (store.get('auto', '1') !== '0') { setTimeout(() => sakuraConnect().catch(() => { }), 1500); }
  }
  function destroy() { state.running = false; clearTimeout(state.timer); try { post('/bridge/unregister', { clientId: state.clientId }, 2000); } catch (e) { /* ignore */ } log('👋 电小樱桥接已卸载'); }

  // 导出给扩展系统：既支持 activate/destroy 全局，也支持 module.exports
  const api = { activate, destroy, sakuraConnect, sakuraSetUrl, sakuraStatus, sakuraOpenDashboard, sakuraToggle, sakuraAbout };
  try { if (typeof module !== 'undefined' && module.exports) module.exports = api; } catch (e) { /* ignore */ }
  try { const g = typeof globalThis !== 'undefined' ? globalThis : window; g.activate = activate; g.destroy = destroy; } catch (e) { /* ignore */ }
  // 某些版本不会主动调用 activate：如果 eda 已存在就直接激活
  try { if (typeof eda !== 'undefined' && eda && eda.sys_Log) { if (!(typeof globalThis !== 'undefined' && globalThis.__sakuraActivated)) { if (typeof globalThis !== 'undefined') globalThis.__sakuraActivated = true; activate(); } } } catch (e) { /* ignore */ }
})();
