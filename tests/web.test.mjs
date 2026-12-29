// Hub / 桥接 / 网站 测试：HTTP 路由、SSE、桥接扩展长轮询协议、控制台与手机端页面、发布网站
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makePair } from '../tools/smoke.mjs';
import { startHub } from '../src/web/http.js';

let ctx; let server; let base; let client; const dataDir = path.join(os.tmpdir(), 'sk-hub-test-' + Date.now());
before(async () => {
  const p = await makePair({ dataDir, hub: { enabled: true, port: 0 } }); ctx = p.ctx; client = p.client; ctx.version = 'test';
  server = await startHub(ctx); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => { try { if (server.shutdown) server.shutdown(resolve); else { server.close(resolve); } } catch { resolve(); } }));

test('页面：控制台 / 手机端 / 图标 / manifest / service worker', async () => {
  const dash = await fetch(base + '/'); assert.equal(dash.status, 200); const h = await dash.text(); assert.match(h, /电小樱/); assert.match(h, /SakuraEDA/);
  const mob = await fetch(base + '/m/'); assert.equal(mob.status, 200); const m = await mob.text(); assert.match(m, /Lyf/); assert.match(m, /viewport/);
  assert.equal((await fetch(base + '/shared/icon.svg')).headers.get('content-type'), 'image/svg+xml');
  assert.equal((await fetch(base + '/m/manifest.webmanifest')).status, 200);
  assert.match(await (await fetch(base + '/m/sw.js')).text(), /addEventListener/);
  assert.equal((await fetch(base + '/qr')).headers.get('content-type'), 'image/png');
});

test('桌面端统一顶部导航：三页都有、当前页高亮、手机端不注入', async () => {
  const pages = [['/', 'home', '⚡ 总览'], ['/import', 'import', '📥 工程导入'], ['/guide', 'guide', '📖 使用指南']];
  for (const [p, key, label] of pages) {
    const h = await (await fetch(base + p)).text();
    assert.equal((h.match(/class="sk-nav"/g) || []).length, 1, p + ' 应恰好一个导航');
    assert.match(h, /shared\/nav\.css/, p + ' 应加载导航样式');
    // data-page 用于各页适配（隐藏重复 logo 等）
    assert.match(h, new RegExp(`<body[^>]*data-page="${key}"`), p + ' 应有 data-page');
    // 当前页高亮
    assert.match(h, new RegExp(`data-nav="${key}" class="active"`), p + ' 当前页应高亮');
    assert.ok(h.includes(label), p + ' 应包含导航项 ' + label);
    // 三个桌面页互相可跳转
    for (const [, , other] of pages) assert.ok(h.includes(other), p + ' 应能跳转到 ' + other);
  }
  assert.equal((await fetch(base + '/shared/nav.css')).status, 200);
  // 手机端是独立 PWA，不注入桌面导航
  const m = await (await fetch(base + '/m/')).text();
  assert.ok(!m.includes('sk-nav'), '手机端不应有桌面导航');
});

test('API：state/health/events(SSE)/command(guidance, approval)', async () => {
  const st = await (await fetch(base + '/api/state')).json(); assert.ok(st.level && st.stats && st.transport.mode === 'sim');
  const h = await (await fetch(base + '/api/health')).json(); assert.equal(h.ok, true);
  const ac = new AbortController(); const sse = await fetch(base + '/api/events', { signal: ac.signal }); const reader = sse.body.getReader(); const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /event: hello/); ac.abort();
  const g = await (await fetch(base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'guidance', text: '移动端指导测试' }) })).json();
  assert.equal(g.ok, true); const taken = ctx.hub.takeGuidance(); assert.equal(taken.text, '移动端指导测试');
  const ap = ctx.hub.requestApproval('layout', '测试审批', {}); const d = await (await fetch(base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'approval', id: ap.id, status: 'approved', note: 'ok' }) })).json();
  assert.equal(d.ok, true); assert.equal(ctx.hub.approvals.get(ap.id).status, 'approved');
  const chat = await (await fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: '下一步做什么？' }) })).text();
  assert.match(chat, /delta|done/);
});

test('桥接协议：register → poll 取任务 → result 回填 → invoke 往返', async () => {
  const reg = await (await fetch(base + '/bridge/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: 'ext-1', edaVersion: '2.2.32', extVersion: '1.0.0', projectName: 'demo' }) })).json();
  assert.equal(reg.ok, true); const st = await (await fetch(base + '/bridge/status')).json(); assert.equal(st.connected, true); assert.equal(st.edaVersion, '2.2.32');
  // 模拟扩展：后台 poll 一次，拿到任务后执行并回传
  let receivedJob = false;
  const poller = (async () => {
    const r = await (await fetch(base + '/bridge/poll', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: 'ext-1' }) })).json();
    if (r.job) { receivedJob = true; const value = { echo: r.job.args, n: (r.job.args?.n || 0) * 2 }; await fetch(base + '/bridge/result', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: 'ext-1', jobId: r.job.jobId, ok: true, value }) }); }
  })();
  await new Promise((r) => setTimeout(r, 300));
  const inv = await (await fetch(base + '/bridge/invoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'return 1 + 1;', args: { n: 21 }, timeoutMs: 8000 }) })).json();
  await poller;
  assert.equal(receivedJob, true); assert.equal(inv.ok, true); assert.equal(inv.value.echo.n, 21);
  await fetch(base + '/bridge/unregister', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: 'ext-1' }) });
});

test('桥接 CORS 预检 + 无扩展时 invoke 明确报错', async () => {
  const opt = await fetch(base + '/bridge/invoke', { method: 'OPTIONS' }); assert.equal(opt.status, 204); assert.equal(opt.headers.get('access-control-allow-origin'), '*');
  const r = await (await fetch(base + '/bridge/invoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'return 1;' }) })).json();
  assert.equal(r.ok, false); assert.equal(r.error.code, 'BRIDGE_NOT_CONNECTED');
});

test('网站预览 + 产物文件（含路径穿越防护）', async () => {
  const { call } = await import('../tools/smoke.mjs');
  const spec = JSON.parse(fs.readFileSync('examples/esp32c3-mini.json', 'utf8')); spec.firmware = { effects: spec.firmware.effects };
  await call(client, 'auto_design', { spec, wait_ms: 50000 });
  const site = await fetch(base + '/site/'); assert.equal(site.status, 200); assert.match(await site.text(), /Lyf/);
  const st = await (await fetch(base + '/api/state')).json(); assert.ok(st.files.lastPreview?.startsWith('/files/'));
  const img = await fetch(base + st.files.lastPreview); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(base + '/files/../../etc/passwd')).status, 404);
  assert.ok([403, 404].includes((await fetch(base + '/files/%2e%2e/%2e%2e/etc/passwd')).status));
});

test('中文工程名发布页可访问（URL 解码回归）', async () => {
  const { publish } = await import('../src/core/publish.js');
  publish(ctx, { project: '电小樱测试板', type: 'report', title: '中文名测试', summary: 'test', files: [{ name: 'report.md', string: '# 标题\n内容', mime: 'text/markdown' }] });
  const url = '/site/projects/' + encodeURIComponent('电小樱测试板') + '/';
  const r = await fetch(base + url); assert.equal(r.status, 200, url);
  assert.match(await r.text(), /中文名测试/);
});

test('工程导入 API：scan / analyze（无 AI 降级）', async () => {
  const s = await (await fetch(base + '/api/import/scan?dir=' + encodeURIComponent(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))))).json();
  assert.equal(typeof s.ok, 'boolean');
  const a = await (await fetch(base + '/api/import/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ files: ['C:/nonexistent.eprj'] }) })).json();
  assert.equal(a.ok, false); assert.ok(a.failures?.length || a.error);
  const page = await fetch(base + '/import'); assert.equal(page.status, 200); assert.match(await page.text(), /工程导入/);
});
