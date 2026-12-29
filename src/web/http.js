// ⚡ 电小樱 · Hub HTTP 服务：⚡控制台 + 📱手机端 PWA + SSE 实时事件 + 桥接端点 + 个人网站预览 + AI 聊天
// 一个端口全搞定：MCP 进程内启动（stdio 模式默认开启），或 `lceda-mcp hub` 单独启动。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { hub } from '../core/events.js';
import { uid, nowIso, sniffMime } from '../core/util.js';
import { PERSONA } from '../core/ai/advisor.js';
import { compact } from '../core/ai/provider.js';
import { lanUrls } from '../tools/mobile.js';
import { listJobs, getJob } from '../core/jobs.js';
import QRCode from 'qrcode';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WEB_DIR = __dirname;

/** 桌面端统一顶部导航：一个模板注入三个页面，避免三份拷贝走样 */
const NAV_HTML = fs.readFileSync(path.join(__dirname, 'shared', 'nav.html'), 'utf8').trim();
/** 给页面注入共享导航（active: home | import | guide） */
function injectNav(html, active) {
  const nav = NAV_HTML.replace(`data-nav="${active}"`, `data-nav="${active}" class="active"`);
  const css = '<link rel="stylesheet" href="/shared/nav.css">';
  return html
    .replace('</head>', `${css}\n</head>`)
    .replace(/(<body[^>]*?)>/, `$1 data-page="${active}">`)
    .replace(/(<body[^>]*>)/, `$1\n${nav}`);
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip', '.csv': 'text/csv; charset=utf-8', '.pdf': 'application/pdf', '.woff2': 'font/woff2' };

/** 目录总大小（给上传的文件夹工程算体积） */
function dirSize(dir) {
  let total = 0;
  const walk = (d) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isFile()) { try { total += fs.statSync(f).size; } catch { /* ignore */ } } else if (e.isDirectory()) walk(f); } };
  walk(dir); return total;
}

/** 把 dataDir 下的绝对路径转成可访问 URL（只暴露 artifacts / site） */
function fileUrl(ctx, file) {
  if (!file) return null; if (String(file).startsWith('/')) return String(file); const f = String(file).replace(/\\/g, '/'); const d = String(ctx.cfg.dataDir).replace(/\\/g, '/').replace(/\/$/, '');
  if (f.startsWith(d + '/artifacts/')) return '/files/' + f.slice((d + '/artifacts/').length);
  if (f.startsWith(d + '/site/')) return '/site/' + f.slice((d + '/site/').length);
  return null;
}

/** 当前状态（给控制台/手机端） */
export function stateJson(ctx) {
  const s = hub.snapshot();
  const c = s.current;
  return { ...s, transport: { mode: ctx.transport?.chosen?.mode || ctx.transport?.mode, simulated: !!(ctx.transport?.chosen?.simulated || ctx.transport?.simulated), meta: ctx.transport?.chosen?.meta || ctx.transport?.meta || null }, ai: ctx.aiStatus(), hub: ctx.hubInfo(), urls: lanUrls(ctx.cfg), files: { lastPreview: fileUrl(ctx, c.lastPreview?.file), lastAnimation: { gif: fileUrl(ctx, c.lastAnimation?.gif || c.lastAnimation?.fileUrls?.[0]), storyboard: fileUrl(ctx, c.lastAnimation?.storyboard || c.lastAnimation?.fileUrls?.[1]), html: c.lastAnimation?.fileUrls?.[2] || null, title: c.lastAnimation?.title }, lastImage: fileUrl(ctx, c.lastImage?.file) }, jobs: listJobs().slice(0, 5), version: ctx.version, bridge: ctx.bridge?.status() || null };
}

export function createHubServer(ctx) {
  const cfg = ctx.cfg;
  const sse = new Set();
  const bridge = { clients: new Map(), queue: [], pending: new Map(), waiters: [], lastSeen: null, log: [] };
  ctx.bridge = { status: () => ({ connected: bridge.clients.size > 0, clientId: [...bridge.clients.keys()][0] || null, clients: [...bridge.clients.values()].map((c) => ({ id: c.id, edaVersion: c.edaVersion, extVersion: c.extVersion, lastSeen: c.lastSeen })), edaVersion: [...bridge.clients.values()][0]?.edaVersion || null, extVersion: [...bridge.clients.values()][0]?.extVersion || null, capabilities: {}, projectName: [...bridge.clients.values()][0]?.projectName || null, queued: bridge.queue.length, pending: bridge.pending.size, lastSeen: bridge.lastSeen }) };
  const token = cfg.hub?.token || process.env.LCEDA_MCP_HUB_TOKEN || null;
  hub.token = token;
  const send = (ev) => { const data = `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`; for (const res of sse) { try { res.write(data); } catch { sse.delete(res); } } };
  const relay = (type) => (payload) => send({ type, t: nowIso(), data: payload });
  hub.on('event', (ev) => send({ type: ev.type, t: ev.t, data: ev }));
  hub.on('job', relay('job')); hub.on('approval', relay('approval')); hub.on('artifact', relay('artifact')); hub.on('achievement', relay('achievement'));
  ctx.onEvent = (type, data) => send({ type, t: nowIso(), data });

  const authed = (req, url) => { if (!token) return true; const h = req.headers.authorization || ''; const c = String(req.headers.cookie || '').match(/sk_token=([^;]+)/); return h === `Bearer ${token}` || url.searchParams.get('token') === token || (c && decodeURIComponent(c[1]) === token); };
  const json = (res, code, body) => { const s = JSON.stringify(body); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s), 'cache-control': 'no-store' }); res.end(s); };
  const html = (res, code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(body); };
  const text = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  const readBody = (req, limit = 2 * 1024 * 1024) => new Promise((resolve, reject) => { let size = 0; const chunks = []; req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('请求体过大')); req.destroy(); } else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject); });
  const readBuffer = (req, limit = 300 * 1024 * 1024) => new Promise((resolve, reject) => { let size = 0; const chunks = []; req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('文件过大（上限 300MB）')); req.destroy(); } else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); });
  const serveFile = (res, file, { download = false } = {}) => { if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { text(res, 404, 'Not found'); return; } const ext = path.extname(file).toLowerCase(); const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'content-length': fs.statSync(file).size, 'cache-control': 'no-cache' }; if (download) headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`; res.writeHead(200, headers); fs.createReadStream(file).pipe(res); };
  const safeJoin = (root, rel) => { const base = path.resolve(root) + path.sep; const p = path.resolve(root, String(rel || '').replace(/^[/\\]+/, '')); return (p + path.sep).startsWith(base) ? p : null; };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const p = url.pathname.replace(/\/+$/, '') || '/'; const q = Object.fromEntries(url.searchParams);
    // 桥接端点：允许来自 EDA 扩展（不同源）的请求
    if (p.startsWith('/bridge/')) { res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', 'content-type, authorization'); res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS'); if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); } }
    try {
      // ── 公共静态 ──
      if (p === '/' ) return html(res, 200, dashboardHtml(ctx, url));
      if (p === '/m' || p === '/mobile') return html(res, 200, mobileHtml(ctx, url));
      if (p === '/import') return html(res, 200, importHtml(ctx, url));
      if (p === '/guide') return html(res, 200, guideHtml(ctx, url));
      if (p === '/favicon.ico') return serveFile(res, path.join(WEB_DIR, 'shared', 'favicon.svg'));
      if (p === '/shared/sakura.css') return serveFile(res, path.resolve(__dirname, '..', '..', '..', 'site-template', 'assets', 'sakura.css'));
      if (p === '/shared/sakura.js') return serveFile(res, path.resolve(__dirname, '..', '..', '..', 'site-template', 'assets', 'sakura.js'));
      if (p === '/shared/nav.css') return serveFile(res, path.join(WEB_DIR, 'shared', 'nav.css'));
      if (p === '/m/manifest.webmanifest') return json(res, 200, { name: '电小樱 · Lyf', short_name: '电小樱', description: 'SakuraEDA MCP 移动端：远程查看 / 指导 / 审批', start_url: url.search ? '/m/' + url.search : '/m/', display: 'standalone', background_color: '#fff5f9', theme_color: '#e84a8a', icons: [{ src: '/shared/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }, { src: '/shared/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      if (p === '/m/sw.js') return text(res, 200, `const C='sk-shell-v3';self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/shared/sakura.css','/shared/icon.svg'])));self.skipWaiting();});self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))));self.clients.claim();});self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.pathname.startsWith('/api/')||u.pathname.startsWith('/site/')||u.pathname.startsWith('/files/'))return;e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));});`, 'text/javascript; charset=utf-8');
      if (p === '/shared/icon.svg') return serveFile(res, path.join(WEB_DIR, 'shared', 'icon.svg'));
      if (p === '/shared/icon-192.png') return serveFile(res, path.join(WEB_DIR, 'shared', 'icon-192.png'));
      if (p === '/qr') { const u = lanUrls(cfg).lan || lanUrls(cfg).local; const png = await QRCode.toBuffer(u, { type: 'png', width: 360, margin: 1, color: { dark: '#b4285a', light: '#fff5f9' } }); res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return res.end(png); }
      // ── 网站预览 / 产物 ──
      if (!authed(req, url)) return text(res, 401, '需要 token');
      // ── 文档浏览：/docs/08-保姆级操作手册.md（Markdown 直接返回，浏览器可预览） ──
      if (p === '/docs' || p.startsWith('/docs/')) {
        const rel = p === '/docs' ? '' : decodeURIComponent(p.slice(6));
        const docsDir = path.resolve(WEB_DIR, '..', '..', 'docs');
        const file = rel ? path.resolve(docsDir, rel) : path.join(docsDir, '00-开始在这里.md');
        if (!file.startsWith(docsDir + path.sep) && file !== path.join(docsDir, '00-开始在这里.md')) return text(res, 403, 'Forbidden');
        if (!fs.existsSync(file)) {
          // 列目录
          if (!rel) { const list = fs.readdirSync(docsDir).filter((x) => x.endsWith('.md')).map((x) => '<li><a href="/docs/' + encodeURIComponent(x) + '">' + x + '</a></li>').join(''); return html(res, 200, '<!doctype html><meta charset=utf-8><title>docs</title><style>body{font-family:system-ui;padding:30px;background:#0f0a1a;color:#eee}a{color:#ff8fb8}li{margin:8px 0}</style><h1>📚 文档</h1><ul>' + list + '</ul>'); }
          return text(res, 404, 'Not found');
        }
        return serveFile(res, file, { download: q.dl === '1' });
      }
      if (p === '/site' || p.startsWith('/site/')) { const rel = p === '/site' ? '' : decodeURIComponent(p.slice(6)); let file = safeJoin(cfg.site?.dir || path.join(cfg.dataDir, 'site'), rel); if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); return serveFile(res, file); }
      if (p.startsWith('/files/')) { const file = safeJoin(path.join(cfg.dataDir, 'artifacts'), decodeURIComponent(p.slice(7))); return file ? serveFile(res, file, { download: q.dl === '1' }) : text(res, 403, 'Forbidden'); }
      // ── API ──
      if (p === '/api/state') return json(res, 200, stateJson(ctx));
      // ── 工程导入分析 ──
      if (p === '/api/import/scan' && req.method === 'GET') {
        try {
          const { scanEprjFiles, parseEprjFile } = await import('../core/eprj.js');
          const dir = String(q.dir || ctx.cfg.projectsDir || '');
          if (!dir) return json(res, 200, { ok: false, error: '没有配置 projectsDir' });
          if (!fs.existsSync(dir)) return json(res, 200, { ok: false, error: '目录不存在：' + dir });
          const files = scanEprjFiles(dir, { recursive: q.recursive === '1' });
          const out = files.slice(0, 300).map((f) => {
            let probe = null;
            try { probe = parseEprjFile(f.path); } catch { /* ignore */ }
            const s = probe?.summary || {};
            return { name: f.name, path: f.path, kind: f.kind || 'file', sizeKB: Math.round((f.size || 0) / 1024), modified: f.modified, readable: !!probe?.ok, preview: probe?.ok ? { project: probe.project?.name || null, parts: s.partCount || 0, nets: s.netCount || 0, tracks: s.trackCount || 0 } : null };
          });
          return json(res, 200, { ok: true, dir, count: out.length, files: out });
        } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
      }
      if (p === '/api/import/upload' && req.method === 'POST') {
        try {
          const name = path.basename(String(q.name || 'upload.eprj'));
          if (!/\.eprj\d?$/i.test(name)) return json(res, 400, { ok: false, error: '只支持 .eprj / .eprj2 / .eprj3 文件' });
          const dir = path.join(ctx.cfg.dataDir || path.join(process.env.USERPROFILE || '.', '.lceda-mcp'), 'imports', String(Date.now()));
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, name);
          fs.writeFileSync(file, await readBuffer(req));
          return json(res, 200, { ok: true, file: { name, path: file.replace(/\\/g, '/'), kind: 'sqlite', sizeKB: Math.round(fs.statSync(file).size / 1024) } });
        } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
      }
      if (p === '/api/import/upload-folder' && req.method === 'POST') {
        try {
          const b = JSON.parse(await readBody(req, 300 * 1024 * 1024));
          const root = path.basename(String(b.name || 'project'));
          const dir = path.join(ctx.cfg.dataDir || path.join(process.env.USERPROFILE || '.', '.lceda-mcp'), 'imports', String(Date.now()), root);
          fs.mkdirSync(dir, { recursive: true });
          let count = 0;
          for (const f of b.files || []) {
            const rel = String(f.path || '').replace(/^[^/]+\//, ''); // 去掉顶层目录名
            if (!/^(sch|pcb|panel)\//i.test(rel) && !/\.eprj3$/i.test(rel)) continue; // 只存工程相关文件
            const full = path.resolve(dir, rel);
            if (!full.startsWith(path.resolve(dir) + path.sep)) continue;
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, Buffer.from(String(f.data || ''), 'base64'));
            count++;
          }
          return json(res, 200, { ok: true, file: { name: root, path: dir.replace(/\\/g, '/'), kind: 'folder', sizeKB: Math.round(dirSize(dir) / 1024), files: count } });
        } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
      }
      if (p === '/api/import/analyze' && req.method === 'POST') {
        try {
          const b = JSON.parse(await readBody(req, 8 * 1024 * 1024));
          const { TOOLS } = await import('../tools/registry.js');
          const t = TOOLS.find((x) => x.name === 'project_import_analyze');
          return json(res, 200, await t.run(ctx, { files: b.files || [], focus: b.focus, publish: !!b.publish, mode: b.mode }));
        } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
      }
      if (p === '/api/vscode-status') { try { const { TOOLS } = await import('../tools/registry.js'); const t = TOOLS.find((x) => x.name === 'vscode_status'); return json(res, 200, await t.run(ctx, { check_extensions: q.ext !== '0' })); } catch (e) { return json(res, 500, { ok: false, error: e.message }); } }
      if (p === '/api/health') return json(res, 200, { ok: true, t: nowIso(), port: server.address()?.port });
      if (p === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' }); res.write(`event: hello\ndata: ${JSON.stringify({ type: 'hello', t: nowIso(), data: stateJson(ctx) })}\n\n`); sse.add(res); const ka = setInterval(() => { try { res.write(': ping\n\n'); } catch { clearInterval(ka); } }, 25000); req.on('close', () => { clearInterval(ka); sse.delete(res); }); return; }
      if (p === '/api/open-vscode' && req.method === 'POST') {
        try { const b = JSON.parse((await readBody(req)) || '{}'); const { TOOLS } = await import('../tools/registry.js'); const t = TOOLS.find((x) => x.name === 'vscode_open'); const r = await t.run(ctx, { file: b.file || undefined, new_file: b.new_file || undefined }); return json(res, r.ok ? 200 : 400, r); } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
      }
      if (p === '/api/command' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req)) || '{}');
        switch (b.type) {
          case 'guidance': { const g = hub.pushGuidance(b.text || '', b.from || 'mobile'); return json(res, 200, { ok: true, guidance: g }); }
          case 'approval': { const a = hub.decideApproval(String(b.id || ''), b.status === 'rejected' ? 'rejected' : 'approved', String(b.note || '')); return json(res, 200, a ? { ok: true, approval: a } : { ok: false, error: '审批不存在' }); }
          case 'cancel_job': { const j = getJob(String(b.id || '')); if (j) j.cancel(); return json(res, 200, { ok: !!j }); }
          case 'open': { try { const { spawn } = await import('node:child_process'); const target = String(b.url || `http://127.0.0.1:${server.address().port}/`); const args = process.platform === 'win32' ? ['/c', 'start', '', target] : [target]; spawn(process.platform === 'win32' ? 'cmd' : 'open', args, { detached: true, stdio: 'ignore' }).unref(); } catch { /* ignore */ } return json(res, 200, { ok: true }); }
          case 'reset_stats': { hub.stats.xp = 0; hub.unlocked.clear(); return json(res, 200, { ok: true }); }
          default: return json(res, 400, { ok: false, error: '未知命令 ' + b.type });
        }
      }
      if (p === '/api/chat' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req)) || '{}'); const msg = String(b.message || '').slice(0, 4000);
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
        const ev = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
        ev({ type: 'start', t: nowIso() });
        if (!ctx.ai?.configured) { ev({ type: 'delta', text: offlineReply(ctx, msg) }); ev({ type: 'done' }); return res.end(); }
        try {
          const state = stateJson(ctx); const context = { project: state.current.project, health: state.current.health, components: state.current.nets ? `nets=${state.current.nets}` : undefined, transport: state.transport.mode, level: state.level, recent: state.recent.slice(0, 12).map((e) => `${e.type}: ${e.title}`) };
          const history = (Array.isArray(b.history) ? b.history : []).slice(-8).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 2000) }));
          let n = 0;
          for await (const ch of ctx.ai.stream({ system: `${PERSONA}\n你现在在网页控制台/手机端和人聊天。当前状态：${compact(context, 2500)}。回答简洁（200 字内）、活泼、用 emoji 点缀。`, messages: [...history, msg], maxTokens: 600 })) { if (ch.delta) { ev({ type: 'delta', text: ch.delta }); n += ch.delta.length; } if (ch.done && ch.usage) ev({ type: 'usage', usage: ch.usage }); }
          hub.stats.aiCalls++; hub.log('ai', `💬 控制台对话：${msg.slice(0, 40)}`, { chars: n });
          ev({ type: 'done' });
        } catch (e) { ev({ type: 'error', error: e.message }); }
        return res.end();
      }
      // ── 桥接扩展 ──
      if (p === '/bridge/status') return json(res, 200, { ok: true, ...ctx.bridge.status(), server: 'sakura-hub', time: nowIso() });
      if (p === '/bridge/register' && req.method === 'POST') { const b = JSON.parse((await readBody(req)) || '{}'); const c = bridge.clients.get(b.clientId) || { id: b.clientId || uid(6), connectedAt: nowIso() }; Object.assign(c, { edaVersion: b.edaVersion, extVersion: b.extVersion, projectName: b.projectName, capabilities: b.capabilities || {}, lastSeen: nowIso() }); bridge.clients.set(c.id, c); bridge.lastSeen = nowIso(); hub.current.transport = 'bridge'; ctx.hub.log('bridge', `🔌 桥接扩展已连接：EDA ${c.edaVersion || '?'} · 扩展 v${c.extVersion || '?'}`, { client: c.id }); return json(res, 200, { ok: true, clientId: c.id, heartbeatMs: 25000 }); }
      if (p === '/bridge/unregister' && req.method === 'POST') { const b = JSON.parse((await readBody(req)) || '{}'); bridge.clients.delete(b.clientId); return json(res, 200, { ok: true }); }
      if (p === '/bridge/poll' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req)) || '{}'); const c = bridge.clients.get(b.clientId); if (c) { c.lastSeen = nowIso(); c.projectName = b.projectName ?? c.projectName; } bridge.lastSeen = nowIso();
        const bare = (j) => ({ jobId: j.jobId, code: j.code, args: j.args, t: j.t }); // 不能把 timer/resolve 序列化出去（循环引用）
        const job = bridge.queue.shift(); if (job) return json(res, 200, { ok: true, job: bare(job) });
        const t0 = Date.now(); while (Date.now() - t0 < 20000 && !bridge.queue.length) await new Promise((r) => setTimeout(r, 250));
        const job2 = bridge.queue.shift(); return json(res, 200, job2 ? { ok: true, job: bare(job2) } : { ok: true, wait: true });
      }
      if (p === '/bridge/result' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req)) || '{}'); const c = bridge.clients.get(b.clientId); if (c) c.lastSeen = nowIso();
        const job = bridge.pending.get(b.jobId); bridge.log.push({ t: nowIso(), ...b }); if (bridge.log.length > 200) bridge.log.shift();
        if (job) { clearTimeout(job.timer); bridge.pending.delete(b.jobId); job.resolve(b); }
        return json(res, 200, { ok: !!job });
      }
      if (p === '/bridge/invoke' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req)) || '{}'); if (!bridge.clients.size) return json(res, 200, { ok: false, error: { code: 'BRIDGE_NOT_CONNECTED', message: '没有桥接扩展连接：请在立创EDA专业版里安装并启用 bridge-extension 的 .eext' } });
        const job = { jobId: uid(8), code: String(b.code || ''), args: b.args ?? null, t: nowIso() }; bridge.queue.push(job);
        const result = await new Promise((resolve) => { job.resolve = resolve; job.timer = setTimeout(() => { bridge.pending.delete(job.jobId); resolve({ ok: false, error: { code: 'BRIDGE_TIMEOUT', message: `桥接执行超时（扩展未在 ${b.timeoutMs || 60000}ms 内返回）` } }); }, Math.min(b.timeoutMs || 60000, 600000)); bridge.pending.set(job.jobId, job); });
        return json(res, 200, result);
      }
      return text(res, 404, 'Not found');
    } catch (e) { hub.log('error', `Hub 请求失败 ${req.method} ${req.url}：${e.message}`); return json(res, 500, { ok: false, error: e.message }); }
  });
  server.keepAliveTimeout = 65000;
  // 测试/脚本关闭时用：立即断开所有连接，避免 keepAliveTimeout 让 close() 卡 65s
  server.shutdown = (cb) => { try { server.closeAllConnections?.(); } catch { /* ignore */ } try { server.close(cb); } catch { if (cb) cb(); } };
  return server;
}

function offlineReply(ctx, msg) { const m = String(msg || ''); const st = stateJson(ctx); const h = st.current.health; const tips = [`我现在还没接 AI 大模型（配置：npx lceda-mcp setup --ai），但可以陪你看看状态～`, `当前工程：${st.current.project || '未打开'}${h ? `，健康分 ${h.score}（${h.grade} 级）` : ''}，传输：${st.transport.mode}。`]; if (/健康|评分|怎么样/.test(m)) tips.push(h ? '健康分来自 design_health：想提升就按 design_review 的 fixes 逐条修～' : '还没有评分：在 MCP 对话里说“做一次设计体检”就能生成。'); else if (/布局|layout/i.test(m)) tips.push('布局流程：pcb_layout_plan → pcb_layout_preview（会推到这里）→ 你在手机/控制台批准 → pcb_apply_layout。'); else if (/固件|动画/.test(m)) tips.push('固件效果：firmware_analyze → firmware_effects_infer → firmware_effects_render，GIF 会同步到这里。'); else tips.push('你可以直接在 MCP 对话里让 AI 做：auto_design / design_review / firmware_effects_render；手机端发的“指导”它会用 guidance_take 读取。'); return tips.join('\n'); }

function dashboardHtml(ctx, url) { const file = path.join(WEB_DIR, 'dashboard', 'index.html'); let s = fs.readFileSync(file, 'utf8'); const tok = url.searchParams.get('token') || ''; s = s.replace(/__TOKEN__/g, tok).replace(/__BOOT__/g, JSON.stringify({ state: stateJson(ctx), token: tok }).replace(/</g, '\\u003c')); return injectNav(s, 'home'); }
function importHtml(ctx, url) { const file = path.join(WEB_DIR, 'import', 'index.html'); let s = fs.readFileSync(file, 'utf8'); const tok = url.searchParams.get('token') || ''; s = s.replace(/__TOKEN__/g, tok).replace(/__BOOT__/g, JSON.stringify({ state: stateJson(ctx), token: tok }).replace(/</g, '\\u003c')); return injectNav(s, 'import'); }
function guideHtml(ctx, url) { const file = path.join(WEB_DIR, 'guide', 'index.html'); let s = fs.readFileSync(file, 'utf8'); const tok = url.searchParams.get('token') || ''; s = s.replace(/__TOKEN__/g, tok); return injectNav(s, 'guide'); }
function mobileHtml(ctx, url) { const file = path.join(WEB_DIR, 'mobile', 'index.html'); let s = fs.readFileSync(file, 'utf8'); const tok = url.searchParams.get('token') || ''; return s.replace(/__TOKEN__/g, tok).replace(/__BOOT__/g, JSON.stringify({ state: stateJson(ctx), token: tok }).replace(/</g, '\\u003c')); }

/** 启动 Hub（已占用端口则自动 +1），返回 server */
export async function startHub(ctx, { port, open } = {}) {
  const cfg = ctx.cfg; if (cfg.hub?.enabled === false) return null;
  const server = createHubServer(ctx);
  const want = port || cfg.hub?.port || 7357; const host = cfg.hub?.lan ? '0.0.0.0' : '127.0.0.1';
  let lastErr = null;
  for (let i = 0; i < 10; i++) { try { await new Promise((res, rej) => { server.once('error', rej); server.listen(want + i, host, () => { server.off('error', rej); res(); }); }); lastErr = null; break; } catch (e) { lastErr = e; if (e.code !== 'EADDRINUSE') throw e; } }
  if (lastErr) throw lastErr;
  const actual = server.address().port; hub.httpPort = actual; if (actual !== (cfg.hub?.port || 7357)) cfg.hub = { ...cfg.hub, port: actual };
  ctx.version = ctx.version || 'dev';
  // 网站还没生成过 → 先渲染一份空站点，避免 /site/ 直接 404（用户点「个人网站」时应有页面）
  const siteDir = cfg.site?.dir || path.join(cfg.dataDir, 'site');
  if (!fs.existsSync(path.join(siteDir, 'index.html'))) {
    try { const { renderAll } = await import('./site/gen.js'); renderAll(siteDir, cfg.site); hub.log('publish', '🌐 网站首次生成', { dir: siteDir }); } catch { /* 网站生成失败不阻塞 Hub */ }
  }
  const urls = lanUrls(cfg);
  if (open || cfg.hub?.open) { try { const { spawn } = await import('node:child_process'); spawn(process.platform === 'win32' ? 'cmd' : 'open', process.platform === 'win32' ? ['/c', 'start', '', `http://127.0.0.1:${actual}/`] : [`http://127.0.0.1:${actual}/`], { detached: true, stdio: 'ignore' }).unref(); } catch { /* ignore */ } }
  ctx.version = ctx.version;
  hub.log('hub', `⚡ 控制台 http://127.0.0.1:${actual}/ · 📱 ${urls.lan || urls.local}`, { port: actual });
  return server;
}
