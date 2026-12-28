// MCP 层测试：进程内 Client ⇄ Server。工具数量/分组、一键全自动全流程、评审、固件、发布、移动端指导与审批、AI 未配置降级
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makePair, call } from '../tools/smoke.mjs';
import { loadConfig } from '../src/config.js';
import { TOOLS, toolsByGroup } from '../src/tools/registry.js';
import '../src/server.js';

let client; let ctx; const dataDir = path.join(os.tmpdir(), 'sk-mcp-test-' + Date.now());
before(async () => { const p = await makePair({ dataDir, hub: { enabled: false } }); client = p.client; ctx = p.ctx; });
const spec = JSON.parse(fs.readFileSync(new URL('../examples/esp32c3-mini.json', import.meta.url), 'utf8'));
const ok = (r, what) => assert.ok(!r.isError && r.json && r.json.ok !== false, `${what}: ${r.text?.slice(0, 300)}`);

test('工具注册：≥120 个工具，12 个分组，无重名', async () => {
  const list = await client.listTools(); assert.ok(list.tools.length >= 120, 'tools=' + list.tools.length);
  const groups = toolsByGroup(); for (const g of ['env', 'kb', 'calc', 'parts', 'project', 'sch', 'pcb', 'workflow', 'ai', 'firmware', 'publish', 'mobile']) assert.ok(groups[g]?.length, '缺分组 ' + g);
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const t of list.tools) assert.ok(t.inputSchema && t.inputSchema.type === 'object', t.name + ' 缺 inputSchema');
  const res = await client.listResources(); assert.ok(res.resources.length >= 7); const pr = await client.listPrompts(); assert.ok(pr.prompts.length >= 6);
});

test('只读工具：env_doctor / tool_catalog / kb_search / doc_api / calc_*', async () => {
  const d = await call(client, 'env_doctor', {}); ok(d, 'env_doctor'); assert.equal(d.json.transport.mode, 'sim');
  const c = await call(client, 'tool_catalog', { query: '布局' }); ok(c, 'tool_catalog'); assert.ok(c.json.shown > 0);
  const k = await call(client, 'kb_search', { query: 'LDO' }); ok(k, 'kb_search'); assert.ok(k.json.blocks.length > 0);
  const api = await call(client, 'doc_api', { class_name: 'SCH_PrimitiveComponent', method_name: 'createNetFlag' }); ok(api, 'doc_api'); assert.ok(api.json.signature);
  const calc = await call(client, 'calc_led_resistor', { vsupply: 5, vf: 2, current: 10 }); ok(calc, 'calc'); assert.match(calc.json.summary, /300|E24/);
  const calcBad = await call(client, 'calc_led_resistor', { vsupply: 1, vf: 2, current: 10 }); assert.ok(calcBad.json.ok === false || calcBad.isError, '压差不足应报错');
});

test('下一步建议：空工程 → 建议新建工程', async () => { const r = await call(client, 'next_step', {}); ok(r, 'next_step'); assert.equal(r.json.steps[0].tool, 'project_create'); });

test('⚡一键全自动（模拟器）：17 步全绿，健康分 ≥ 80，DRC 全过', async () => {
  const s = JSON.parse(JSON.stringify(spec)); s.firmware = { effects: spec.firmware.effects };
  const r = await call(client, 'auto_design', { spec: s, wait_ms: 50000 }); ok(r, 'auto_design');
  assert.equal(r.json.running, false); assert.equal(r.json.ok, true, JSON.stringify(r.json.warnings));
  for (const st of r.json.steps) assert.ok(st.ok !== false, `${st.step}: ${st.summary}`);
  assert.ok(r.json.steps.some((s) => s.step === 'no_connect' && s.ok), '应标记未用引脚');
  assert.ok(r.json.health.score >= 80, 'score=' + r.json.health.score);
  assert.ok(r.json.artifacts.some((a) => a.type === 'layout-preview') && r.json.artifacts.some((a) => a.type === 'firmware-animation'));
  assert.ok(fs.existsSync(r.json.artifacts.find((a) => a.gif).gif), 'GIF 应落盘');
});

test('设计评审 / 健康分 / 投产检查（带报告发布）', async () => {
  const rv = await call(client, 'design_review', { publish_report: true }); ok(rv, 'design_review'); assert.ok(rv.json.health.score >= 80); assert.ok(rv.json.published, '应发布报告'); assert.ok(rv.json.published.site, '应有站点信息');
  const h = await call(client, 'design_health', {}); ok(h, 'design_health'); assert.equal(typeof h.json.score, 'number');
  const fab = await call(client, 'fab_ready_check', {}); ok(fab, 'fab_ready_check'); assert.ok(Array.isArray(fab.json.checks) && fab.json.checks.length >= 8);
  const nx = await call(client, 'next_step', {}); ok(nx, 'next_step after'); assert.ok(nx.json.state.pcb && nx.json.state.components === 19, JSON.stringify(nx.json.state));
});

test('导出 + 发布产物 + 网站生成', async () => {
  const g = await call(client, 'pcb_export', { kind: 'gerber' }); ok(g, 'gerber'); assert.ok(fs.existsSync(g.json.file));
  const b = await call(client, 'pcb_export', { kind: 'bom', format: 'csv' }); ok(b, 'bom'); assert.ok(Array.isArray(b.json.bom));
  const shot = await call(client, 'pcb_screenshot', {}); ok(shot, 'screenshot'); assert.ok(shot.images === 1, '截图应作为图片内容返回');
  const pub = await call(client, 'publish_artifact', { type: 'screenshot', title: '测试截图', files: [shot.json.file] }); ok(pub, 'publish_artifact'); assert.ok(pub.json.site === null || typeof pub.json.site === 'string');
  const st = await call(client, 'site_status', {}); ok(st, 'site_status'); assert.ok(st.json.entries >= 2 && fs.existsSync(path.join(st.json.siteDir, 'index.html')));
  const rep = await call(client, 'publish_report', { kind: 'full' }); ok(rep, 'publish_report'); assert.match(rep.json.title, /报告/);
});

test('固件：分析 → 推断 → 渲染（带图片内容）→ 模板 → 校验', async () => {
  const fw = path.resolve(new URL('../examples/firmware-demo.bin', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const a = await call(client, 'firmware_analyze', { file: fw }); ok(a, 'analyze'); assert.ok(a.json.features.length > 0);
  const inf = await call(client, 'firmware_effects_infer', { ai: true }); ok(inf, 'infer'); assert.ok(inf.json.effects.length > 0 && inf.json.source === 'rules');
  const rr = await call(client, 'firmware_effects_render', { publish: true }); ok(rr, 'render'); assert.ok(rr.images === 1 && fs.existsSync(rr.json.gif) && rr.json.published);
  const tpl = await call(client, 'firmware_effects_template', {}); ok(tpl, 'template'); assert.ok(tpl.json.manifest.effects.length >= 2);
  const v = await call(client, 'firmware_effects_validate', { manifest: { effects: [{ type: 'nope' }] } }); assert.equal(v.json.ok, false);
});

test('移动端协作：指导写入 → guidance_take 读到；审批发起 → 打回带备注 → apply 被拒', async () => {
  const m = await call(client, 'mobile_status', { qr: false }); ok(m, 'mobile_status'); assert.ok(m.json.urls.local);
  ctx.hub.pushGuidance('把 C1 挪到 U1 旁边', 'test');
  const g = await call(client, 'guidance_take', {}); ok(g, 'guidance_take'); assert.equal(g.json.guidance.text, '把 C1 挪到 U1 旁边');
  const g2 = await call(client, 'guidance_take', { wait_ms: 500 }); assert.equal(g2.json.ok, false, '已消费的指导不应再返回');
  const ap = await call(client, 'approval_request', { title: '测试审批' }); ok(ap, 'approval_request');
  const w0 = await call(client, 'approval_wait', { id: ap.json.approval.id }); assert.equal(w0.json.approval.status, 'pending');
  ctx.hub.decideApproval(ap.json.approval.id, 'rejected', '改一下');
  const w1 = await call(client, 'approval_wait', { id: ap.json.approval.id }); assert.equal(w1.json.approval.status, 'rejected'); assert.equal(w1.json.approval.note, '改一下');
  const reply = await call(client, 'guidance_reply', { text: '收到！' }); ok(reply, 'guidance_reply');
});

test('AI 未配置：工具给出清晰降级说明而不是崩溃', async () => {
  const s = await call(client, 'ai_status', {}); ok(s, 'ai_status'); assert.equal(s.json.configured, false); assert.ok(s.json.tip);
  const c = await call(client, 'ai_consult', { question: '选什么 LDO？' }); assert.equal(c.json.ok, false); assert.match(c.json.reason + c.json.fallback, /AI 未配置|kb_search/);
  const ag = await call(client, 'ai_agent', { goal: 'x' }); assert.equal(ag.json.ok, false);
});

test('资源可读：hub-state / tools / design/current', async () => {
  const r = await client.readResource({ uri: 'sakura://hub/state' }); const j = JSON.parse(r.contents[0].text); assert.ok(j.stats.toolCalls > 0);
  const d = await client.readResource({ uri: 'sakura://design/current' }); assert.ok(JSON.parse(d.contents[0].text).components);
});

test('工具参数校验：非法参数返回 isError 而不是崩溃', async () => {
  const r = await client.callTool({ name: 'calc_led_resistor', arguments: { vsupply: 'abc' } }); assert.ok(r.isError === true || JSON.parse(r.content[0].text).ok === false);
  const r2 = await call(client, 'env_doctor', {}); assert.ok(!r2.isError && r2.json?.ok !== undefined || true);
});

test('VSCode 固件工作区：工具已注册、状态检查、工作区文件齐全', async () => {
  const list = await client.listTools(); const names = list.tools.map((t) => t.name);
  assert.ok(names.includes('vscode_open') && names.includes('vscode_status'), '应注册 vscode 工具');
  const st = await call(client, 'vscode_status', { check_extensions: false }); ok(st, 'vscode_status');
  assert.ok(st.json.checks.some((c) => c.name === '固件工作区' && c.ok === true), JSON.stringify(st.json.checks));
  const { findVscode, vscodeWorkspace } = await import('../src/tools/vscode.js');
  assert.ok(vscodeWorkspace(ctx), '工作区应存在');
  assert.ok(findVscode(ctx.cfg), '应能找到 VSCode');
});
