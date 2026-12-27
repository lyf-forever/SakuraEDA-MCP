// ⚡ 电小樱 · PCB 模板（在 EDA 内执行）。坐标单位：mil（工具层负责 mm 换算）
import { make } from './build.js';
import { PRELUDE } from './prelude.js';

/** 读取 PCB 器件与焊盘 */
export const T_pcbGetComponents = make('T_pcbGetComponents', `
const c = await ctx();
const o = await openPcb(A, c);
let comps = await eda.pcb_PrimitiveComponent.getAll();
if (Array.isArray(A.designators) && A.designators.length) {
  const want = new Set(A.designators.map((d) => String(d).toUpperCase()));
  comps = comps.filter((x) => want.has(String(x.getState_Designator()).toUpperCase()));
}
const list = [];
for (const comp of comps.slice(0, A.limit || 200)) {
  const b = briefPcbComp(comp);
  if (A.withPads !== false) { try { b.pads = await padsOf(b.id); } catch (e) { b.padsError = errMsg(e); } }
  if (A.withBBox && has(eda.pcb_PrimitiveComponent, 'get3DModelBBoxes')) { try { b.bbox3d = await eda.pcb_PrimitiveComponent.get3DModelBBoxes(b.id); } catch (e) {} }
  list.push(b);
}
out.pcb = o.pcbUuid; out.total = comps.length; out.returned = list.length; out.components = list;
return out;
`);

/** 读取网络 */
export const T_pcbGetNets = make('T_pcbGetNets', `
const c = await ctx();
const o = await openPcb(A, c);
let nets = [];
try { nets = (await eda.pcb_Net.getAllNets()) || []; } catch (e) { try { nets = ((await eda.pcb_Net.getAllNetsName()) || []).map((n) => ({ net: n })); } catch (e2) { out.error = errMsg(e2); } }
out.pcb = o.pcbUuid; out.total = nets.length;
out.nets = nets.map((n) => { const x = { name: n.net || n.name, color: n.color, pads: n.padCount ?? n.pads?.length, length: n.length }; return x; });
return out;
`);

/** 读取走线/过孔/折线(板框) */
export const T_pcbGetTracks = make('T_pcbGetTracks', `
const c = await ctx();
const o = await openPcb(A, c);
const net = A.net || undefined, layer = A.layer === undefined ? undefined : A.layer;
const lines = (await eda.pcb_PrimitiveLine.getAll(net, layer)).map(briefLine);
const vias = (await eda.pcb_PrimitiveVia.getAll(net)).map(briefVia);
const polys = (await eda.pcb_PrimitivePolyline.getAll(undefined, 11)).map((p) => { const b = briefPoly(p); try { b.line = JSON.parse(JSON.stringify(b.line)); } catch (e) {} delete b.polygon; return b; });
out.pcb = o.pcbUuid; out.lines = lines.slice(0, A.limit || 2000); out.vias = vias.slice(0, A.limit || 1000); out.boardOutline = polys;
out.counts = { lines: lines.length, vias: vias.length, outlineSegments: polys.length };
const byLayer = {}; for (const l of lines) byLayer[l.layer] = (byLayer[l.layer] || 0) + 1; out.byLayer = byLayer;
return out;
`);

/** 板框/层数等板子信息 */
export const T_pcbBoardInfo = make('T_pcbBoardInfo', `
const c = await ctx();
const o = await openPcb(A, c);
let layers = [];
try { layers = (await eda.pcb_Layer.getAllLayers()) || []; } catch (e) {}
out.layers = layers.map((l) => ({ id: l.id, name: l.name, type: l.type, status: l.layerStatus }));
out.copperLayers = layers.filter((l) => l.type === 'SIGNAL' && l.layerStatus !== 0).map((l) => l.id);
try { out.copperLayers = layers.filter((l) => l.type === 'SIGNAL' && l.layerStatus !== 'NOT_USED').map((l) => l.id); } catch (e) {}
const polys = await eda.pcb_PrimitivePolyline.getAll(undefined, 11);
const pts = [];
for (const p of polys) { const arr = polyPts(p); if (arr) for (let i = 0; i + 1 < arr.length; i += 2) pts.push([arr[i], arr[i + 1]]); }
if (pts.length) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  out.outline = { xMin: Math.min(...xs), yMin: Math.min(...ys), xMax: Math.max(...xs), yMax: Math.max(...ys), widthMil: Math.max(...xs) - Math.min(...xs), heightMil: Math.max(...ys) - Math.min(...ys), segments: polys.length, points: pts };
} else out.outline = null;
const comps = await eda.pcb_PrimitiveComponent.getAll();
out.components = comps.length;
const byLayer = {}; for (const cmp of comps) byLayer[cmp.getState_Layer()] = (byLayer[cmp.getState_Layer()] || 0) + 1; out.componentsByLayer = byLayer;
out.pcb = o.pcbUuid;
return out;
`);

/** 设置矩形/多边形板框（单位 mil）。points: [x,y,x,y,...]（自动闭合）或 width/height/center */
export const T_pcbSetOutline = make('T_pcbSetOutline', `
const c = await ctx();
const o = await openPcb(A, c);
if (A.clear !== false) { try { const old = await eda.pcb_PrimitivePolyline.getAll(undefined, 11); if (old.length) await eda.pcb_PrimitivePolyline.delete(old.map((p) => p.getState_PrimitiveId())); } catch (e) { out.clearError = errMsg(e); } }
let pts;
if (Array.isArray(A.points) && A.points.length >= 6) pts = A.points.map(Number);
else {
  const w = Number(A.width), h = Number(A.height);
  if (!(w > 0 && h > 0)) throw new Error('需要 width/height（mil）或 points');
  const cx = A.x === undefined ? 3000 : Number(A.x), cy = A.y === undefined ? 2000 : Number(A.y);
  pts = [cx, cy, cx + w, cy, cx + w, cy + h, cx, cy + h];
}
const path = [pts[0], pts[1]];
for (let i = 2; i + 1 < pts.length; i += 2) path.push('L', pts[i], pts[i + 1]);
path.push('L', pts[0], pts[1]);
const poly = eda.pcb_MathPolygon.createPolygon(path);
const pl = await eda.pcb_PrimitivePolyline.create('', 11, poly, 10, false);
if (!pl) throw new Error('板框创建失败');
out.created = briefPoly(pl); out.points = pts; out.pcb = o.pcbUuid; out.cleared = 0;
try { if (A.clear !== false && has(eda.pcb_PrimitivePour, 'getAll')) { const old = await eda.pcb_PrimitivePour.getAll() || []; if (old.length && has(eda.pcb_PrimitivePour, 'delete')) { await eda.pcb_PrimitivePour.delete(old.map((p) => p.getState_PrimitiveId ? p.getState_PrimitiveId() : p.id)); out.cleared = old.length; } } } catch (e) {}
return out;
`);

/** 从原理图导入变更到 PCB */
export const T_pcbImport = make('T_pcbImport', `
const c = await ctx();
const o = await openPcb(A, c);
try { await eda.sch_Document.save(); } catch (e) {}
if (has(eda.sch_Document, 'waitForAllDocsConsistent')) { try { await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 30000 }); } catch (e) {} }
let okv;
try { okv = await eda.pcb_Document.importChanges(A.schematicUuid || undefined, true); }
catch (e) { try { okv = await eda.pcb_Document.importChanges(A.schematicUuid || undefined); } catch (e2) { out.ok = false; out.error = errMsg(e2); return out; } }
await sleep(800);
const comps = await eda.pcb_PrimitiveComponent.getAll();
out.imported = !!okv; out.components = comps.length; out.pcb = o.pcbUuid;
out.top = comps.filter((x) => x.getState_Layer() === 1).length; out.bottom = comps.filter((x) => x.getState_Layer() === 2).length;
return out;
`);

/** 批量移动/旋转/翻层/锁定。moves: [{designator|id, x, y, rotation, layer, lock}] */
export const T_pcbMove = make('T_pcbMove', `
const c = await ctx();
const o = await openPcb(A, c);
const moves = Array.isArray(A.moves) ? A.moves : [A];
if (!moves.length) throw new Error('没有移动项');
const all = await eda.pcb_PrimitiveComponent.getAll();
const byDes = new Map(all.map((x) => [String(x.getState_Designator()).toUpperCase(), x]));
let group = null;
if (A.commandGroup !== false && has(eda.pcb_Document, 'beginCommandGroup')) { try { group = await eda.pcb_Document.beginCommandGroup('sakra-move'); } catch (e) { group = null; } }
const results = [];
try {
  for (const m of moves.slice(0, 120)) {
    const comp = m.id ? all.find((x) => x.getState_PrimitiveId() === m.id) : byDes.get(String(m.designator).toUpperCase());
    if (!comp) { results.push({ ok: false, designator: m.designator, error: '找不到器件' }); continue; }
    const mod = {};
    for (const k of ['x', 'y', 'rotation', 'layer', 'primitiveLock', 'addIntoBom', 'designator']) if (m[k] !== undefined) mod[k] = m[k];
    if (m.lock !== undefined) mod.primitiveLock = !!m.lock;
    try { await eda.pcb_PrimitiveComponent.modify(comp.getState_PrimitiveId(), mod); results.push({ ok: true, designator: m.designator || comp.getState_Designator(), ...mod }); }
    catch (e) { results.push({ ok: false, designator: m.designator, error: errMsg(e) }); }
  }
  if (group) { try { await eda.pcb_Document.commitCommandGroup(group.groupId); } catch (e) {
    // 真实 EDA 实测：某些编辑器状态（画布未订阅主题消息）提交命令组会报 UNSUPPORTED，
    // 但 modify 已经生效 → 视为成功，只记录警告，不回滚（回滚反而会撤销已移动的器件）。
    out.commandGroupWarning = errMsg(e);
  } }
} catch (e) { if (group) { try { await eda.pcb_Document.rollbackCommandGroup(group.groupId); } catch (e2) {} } out.ok = false; out.error = errMsg(e); }
out.pcb = o.pcbUuid; out.moved = results.filter((x) => x.ok).length; out.results = results;
return out;
`);

/** 创建走线段。segments: [{net, layer, x1,y1,x2,y2, width}] */
export const T_pcbRoute = make('T_pcbRoute', `
const c = await ctx();
const o = await openPcb(A, c);
const segs = Array.isArray(A.segments) ? A.segments : [A];
const results = [];
for (const s of segs) {
  try { const l = await eda.pcb_PrimitiveLine.create(String(s.net || ''), s.layer === undefined ? 1 : s.layer, s.x1, s.y1, s.x2, s.y2, s.width === undefined ? 10 : s.width, !!s.lock); results.push(Object.assign({ ok: true }, l ? briefLine(l) : { warning: '返回空' })); }
  catch (e) { results.push({ ok: false, error: errMsg(e), seg: s }); }
}
out.pcb = o.pcbUuid; out.created = results.filter((x) => x.ok).length; out.results = results;
return out;
`);

/** 创建过孔。vias: [{net, x, y, hole, diameter}] */
export const T_pcbVia = make('T_pcbVia', `
const c = await ctx();
const o = await openPcb(A, c);
const vias = Array.isArray(A.vias) ? A.vias : [A];
const results = [];
for (const v of vias) {
  try { const via = await eda.pcb_PrimitiveVia.create(String(v.net || ''), v.x, v.y, v.hole === undefined ? 12 : v.hole, v.diameter === undefined ? 24 : v.diameter); results.push(Object.assign({ ok: true }, via ? briefVia(via) : { warning: '返回空' })); }
  catch (e) { results.push({ ok: false, error: errMsg(e), via: v }); }
}
out.pcb = o.pcbUuid; out.created = results.filter((x) => x.ok).length; out.results = results;
return out;
`);

/** 删除走线/过孔（按 id 或按网络） */
export const T_pcbDeleteTracks = make('T_pcbDeleteTracks', `
const c = await ctx();
const o = await openPcb(A, c);
out.deleted = { lines: 0, vias: 0 };
if (Array.isArray(A.lineIds) && A.lineIds.length) { await eda.pcb_PrimitiveLine.delete(A.lineIds); out.deleted.lines += A.lineIds.length; }
if (Array.isArray(A.viaIds) && A.viaIds.length) { await eda.pcb_PrimitiveVia.delete(A.viaIds); out.deleted.vias += A.viaIds.length; }
if (A.net) {
  const ls = await eda.pcb_PrimitiveLine.getAll(String(A.net));
  if (ls.length) { await eda.pcb_PrimitiveLine.delete(ls.map((l) => l.getState_PrimitiveId())); out.deleted.lines += ls.length; }
  const vs = await eda.pcb_PrimitiveVia.getAll(String(A.net));
  if (vs.length) { await eda.pcb_PrimitiveVia.delete(vs.map((v) => v.getState_PrimitiveId())); out.deleted.vias += vs.length; }
}
if (A.clearRouting && has(eda.pcb_Document, 'clearRouting')) { try { await eda.pcb_Document.clearRouting(); out.clearedAll = true; } catch (e) { out.clearError = errMsg(e); } }
out.pcb = o.pcbUuid;
return out;
`);

/** 覆铜（整板矩形或指定区域） */
export const T_pcbPour = make('T_pcbPour', `
const c = await ctx();
const o = await openPcb(A, c);
if (!A.net) throw new Error('缺少 net');
const layer = A.layer === undefined ? 1 : A.layer;
let pts;
if (Array.isArray(A.points)) pts = A.points.map(Number);
else {
  const polys = await eda.pcb_PrimitivePolyline.getAll(undefined, 11);
  const all = [];
  for (const p of polys) { const arr = polyPts(p); if (arr) for (let i = 0; i + 1 < arr.length; i += 2) all.push([arr[i], arr[i + 1]]); }
  if (!all.length) throw new Error('没有板框：请先设置板框或传入 points');
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const m = A.margin === undefined ? 20 : Number(A.margin);
  const x1 = Math.min(...xs) + m, y1 = Math.min(...ys) + m, x2 = Math.max(...xs) - m, y2 = Math.max(...ys) - m;
  pts = [x1, y1, x2, y1, x2, y2, x1, y2];
}
const path = [pts[0], pts[1]];
for (let i = 2; i + 1 < pts.length; i += 2) path.push('L', pts[i], pts[i + 1]);
path.push('L', pts[0], pts[1]);
const poly = eda.pcb_MathPolygon.createPolygon(path);
const pour = await eda.pcb_PrimitivePour.create(String(A.net), layer, poly, 'solid', false, A.name || ('Sakura_' + A.net), 0, 10, false);
if (!pour) throw new Error('覆铜创建失败');
out.created = { id: pour.getState_PrimitiveId(), net: A.net, layer }; out.pcb = o.pcbUuid;
return out;
`);

/** 禁止区域（keepout）。ruleType: 2=禁元件 5=禁布线 6=禁过孔 7=禁铺铜（按 EPCB_PrimitiveRegionRuleType） */
export const T_pcbKeepout = make('T_pcbKeepout', `
const c = await ctx();
const o = await openPcb(A, c);
const pts = Array.isArray(A.points) ? A.points.map(Number) : null;
if (!pts || pts.length < 6) throw new Error('需要 points（mil，多边形顶点）');
const path = [pts[0], pts[1]];
for (let i = 2; i + 1 < pts.length; i += 2) path.push('L', pts[i], pts[i + 1]);
path.push('L', pts[0], pts[1]);
const rules = Array.isArray(A.rules) ? A.rules : [2, 5];
const layer = A.layer === undefined ? 1 : A.layer;
const region = await eda.pcb_PrimitiveRegion.create(layer, eda.pcb_MathPolygon.createPolygon(path), rules, A.name || 'Sakura_Keepout', 10, false);
if (!region) throw new Error('禁止区域创建失败');
out.created = { id: region.getState_PrimitiveId(), rules, layer, name: A.name }; out.pcb = o.pcbUuid;
return out;
`);

/** 丝印文本 */
export const T_pcbSilk = make('T_pcbSilk', `
const c = await ctx();
const o = await openPcb(A, c);
const items = Array.isArray(A.items) ? A.items : [A];
const results = [];
for (const it of items) {
  try { const t = await eda.pcb_PrimitiveString.create(it.layer === undefined ? 3 : it.layer, it.x, it.y, String(it.text), 'default', it.size || 45, it.lineWidth || 6, it.align === undefined ? 3 : it.align, it.rotation || 0, false, 0, false, false); results.push({ ok: true, id: t ? t.getState_PrimitiveId() : null }); }
  catch (e) { results.push({ ok: false, error: errMsg(e) }); }
}
out.pcb = o.pcbUuid; out.created = results.filter((x) => x.ok).length; out.results = results;
return out;
`);

/** 读取丝印文本 */
export const T_pcbGetSilk = make('T_pcbGetSilk', `
const c = await ctx();
const o = await openPcb(A, c);
const all = await eda.pcb_PrimitiveString.getAll();
out.pcb = o.pcbUuid; out.total = all.length; out.items = all.slice(0, A.limit || 500).map((t) => ({ id: t.getState_PrimitiveId(), layer: t.getState_Layer(), x: t.getState_X(), y: t.getState_Y(), text: t.getState_Text(), size: safe(() => t.getState_FontSize()), rotation: safe(() => t.getState_Rotation()) }));
return out;
`);

/** 官方自动布线（作业模型 + 轮询）。A.props: IPCB_AutoRoutingProps；A.pollMs */
export const T_pcbAutoRoute = make('T_pcbAutoRoute', `
const c = await ctx();
const o = await openPcb(A, c);
if (!has(eda.pcb_Document, 'startAutoRouting')) throw new Error('当前版本没有 startAutoRouting（需 ≥4.1.79），请升级客户端');
const t0 = Date.now();
const props = A.props || {};
if (A.optimization === 'ultra' || A.ultra) {
  // ⚠ 真实 EDA 实测：显式传 optimization（ULTRA_FAST=2）会让极速引擎直接返回 0 走线！
  // 不传时引擎默认走同一套极速算法，实测 138 线/31s。所以这里什么都不加。
  // ⚠ 真实 EDA 实测：手动注入 engineConfig.layers 会让布线器「completed 但 0 走线」。
  // 只在调用方明确传了 layers 时才注入；默认交给引擎自己决定。
  if (A.layers && !props.engineConfig) props.engineConfig = { layers: A.layers };
  // ⚠ 不要默认设 existingPrimitiveMode=KEEP：真实 EDA 实测该值会让引擎直接返回 0 走线。交给默认值（REMOVE/RIPUP）即可。
}
if (A.widthByClass && props.engineConfig && Array.isArray(props.engineConfig.classes)) {
  for (const cl of props.engineConfig.classes) { const w = A.widthByClass[cl.name]; if (w !== undefined && w !== null) cl.width = w; }
}
// 真实 EDA 实测：已有覆铜会成为布线障碍，引擎直接 0 走线。默认先清覆铜（可 A.keepPours=true 关闭）。
out.clearedPours = 0;
if (A.keepPours !== true && has(eda.pcb_PrimitivePour, 'getAll')) {
  try { const old = await eda.pcb_PrimitivePour.getAll() || []; if (old.length && has(eda.pcb_PrimitivePour, 'delete')) { await eda.pcb_PrimitivePour.delete(old.map((p) => (p.getState_PrimitiveId ? p.getState_PrimitiveId() : p.id))); out.clearedPours = old.length; } } catch (e) { out.clearPoursError = errMsg(e); }
}
let job;
try { job = await eda.pcb_Document.startAutoRouting(props); } catch (e) { out.ok = false; out.error = errMsg(e); return out; }
const jobId = job && job.jobId !== undefined ? job.jobId : job;
const pollMs = A.pollMs || 1000;
const maxMs = A.timeoutMs || 1200000;
let status = null;
for (;;) {
  status = await eda.pcb_Document.getAutoJobStatus(jobId);
  if (!status) throw new Error('auto job ' + jobId + ' not found');
  const state = typeof status === 'string' ? status : status.state;
  const progress = status && typeof status === 'object' ? (status.progress || 0) : 0;
  // ⚠ 真实 EDA 实测：布线器会跑 30 轮迭代（每轮 ~1s），state 在迭代过程中一直是 running，
  // 中途还可能短暂显示 completed（此时 progress 远小于 100，几何未落盘）。必须等 progress>=100。
  if (['failed', 'canceled', 'cancelled'].includes(state)) break;
  if (['completed', 'done'].includes(state) && progress >= 100) break;
  if (Date.now() - t0 > maxMs) { try { await eda.pcb_Document.cancelAutoJob(jobId); } catch (e) {} out.ok = false; out.error = '自动布线超时，已取消（未保留几何）'; return out; }
  await new Promise((res, rej) => { if (has(eda.sys_Timer, 'setTimeoutTimer')) { if (!eda.sys_Timer.setTimeoutTimer('poll-' + jobId, pollMs, res)) rej(new Error('failed to schedule poll')); } else setTimeout(res, pollMs); });
}
let log = null;
try { log = await eda.pcb_Document.getAutoJobLog(jobId); } catch (e) {}
// ⚠ 真实 EDA 实测：布线几何是「任务完成后异步分批落盘」的（completed 后还会继续增长到稳定）。
// 必须等走线数量连续 3 次不变，否则上层读到 0/部分几何，甚至会冲掉后续操作。
let prev = -1, stable = 0, lines = 0;
for (let i = 0; i < 60; i++) {
  lines = (await eda.pcb_PrimitiveLine.getAll()).length;
  if (lines === prev) stable++; else stable = 0;
  prev = lines;
  if (stable >= 3) break;
  await new Promise((res) => setTimeout(res, 400));
}
const vias = (await eda.pcb_PrimitiveVia.getAll()).length;
const state = typeof status === 'string' ? status : status.state;
const _progress = status && typeof status === 'object' ? (status.progress || 0) : 100;
out.jobId = jobId; out.state = state; out.completed = (state === 'completed' || state === 'done') && _progress >= 100; out.progress = _progress;
out.status = JSON.parse(JSON.stringify(status)); out.log = log ? JSON.parse(JSON.stringify(log)) : null;
out.result = { lines, vias, durationMs: Date.now() - t0 }; out.pcb = o.pcbUuid;
if (!out.completed) out.ok = false, out.error = '布线作业结束状态: ' + state + '（几何未提交）';
return out;
`);

/** PCB DRC（可选详细模式） */
export const T_pcbDrc = make('T_pcbDrc', `
const c = await ctx();
const o = await openPcb(A, c);
try { await eda.pcb_Document.save(); } catch (e) {}
let list = []; let detail = null;
// 真实 EDA（≥4.1.93）推荐 checkDetailed()：带 obj1/obj2/minDistance/clearance，能直接用于自动修复
try {
  if (has(eda.pcb_Drc, 'checkDetailed')) { detail = await eda.pcb_Drc.checkDetailed(A.options || undefined); if (detail && Array.isArray(detail.violations)) list = detail.violations; }
  if (!list.length) { const res = await eda.pcb_Drc.check(true, false, true); if (Array.isArray(res)) list = res; else if (typeof res === 'boolean' && res === false) list = [{ explanation: 'DRC 未通过（无详细项）', globalIndex: '0' }]; }
} catch (e) { out.ok = false; out.error = errMsg(e); return out; }
const violations = list.map((v) => ({ index: v.globalIndex, rule: v.ruleName || v.rule || v.ruleKey || v.type || v.errorType, message: v.explanation || v.message || v.description, minDistance: v.minDistance, clearance: v.clearance, nets: [v.obj1, v.obj2].filter(Boolean), obj1: v.obj1, obj2: v.obj2, obj1Type: v.obj1Type, obj2Type: v.obj2Type, position: v.position, net: v.net || (v.primitives && v.primitives[0] && v.primitives[0].net), primitives: (v.primitives || []).map((p) => ({ id: p.primitiveId || p.id, type: p.primitiveType || p.type, designator: p.designator, layer: p.layer, x: p.x, y: p.y })) }));
// 分类：真实 EDA 把「未布线的焊盘」也作为 DRC 违规（ruleName=Common / errorType=No Connection）。
// 这不是设计错误，只是还没布线 → 单独统计为 noConnection，不参与 passed 判定。
const isNC = (v) => /^common$/i.test(String(v.rule || '')) || /no connection/i.test(String(v.message || '')) || /no connection/i.test(String(v.errorType || ''));
const realV = violations.filter((v) => !isNC(v)); const ncV = violations.filter(isNC);
const byRule = {}; for (const v of realV) byRule[v.rule || 'UNKNOWN'] = (byRule[v.rule || 'UNKNOWN'] || 0) + 1;
out.noConnection = ncV.length; out.allCount = violations.length;
if (detail) { out.detailed = { state: detail.state, totalCount: detail.totalCount, failedItems: detail.failedItems, checkedAt: detail.checkedAt }; }
out.passed = realV.length === 0; out.count = realV.length; out.violations = realV.slice(0, A.limit || 500); out.byRule = byRule; out.pcb = o.pcbUuid;
return out;
`);

/** 批量扇出（BGA/QFN 密脚） */
export const T_pcbFanout = make('T_pcbFanout', `
const c = await ctx();
const o = await openPcb(A, c);
if (!has(eda.pcb_Document, 'fanout')) throw new Error('当前版本不支持 fanout（需 ≥4.1.93）');
try { out.result = JSON.parse(JSON.stringify(await eda.pcb_Document.fanout(A.options || {}))); } catch (e) { out.ok = false; out.error = errMsg(e); }
out.pcb = o.pcbUuid;
return out;
`);

/** 飞线（未连接）统计 */
export const T_pcbRatlines = make('T_pcbRatlines', `
const c = await ctx();
const o = await openPcb(A, c);
if (!has(eda.pcb_Document, 'getRatlines')) { out.supported = false; out.pcb = o.pcbUuid; return out; }
const pageSize = A.pageSize || 1000;
let pageNo = 1, all = [], total = 0;
for (;;) {
  const page = await eda.pcb_Document.getRatlines({ pageNo, pageSize });
  const items = (page && (page.list || page.items || page.data)) || [];
  total = (page && (page.total !== undefined ? page.total : (page.totalCount !== undefined ? page.totalCount : items.length))) || items.length;
  all = all.concat(items);
  if (items.length < pageSize || all.length >= total || pageNo > 50) break;
  pageNo++;
}
const byNet = {};
for (const rl of all) { const n = rl.net || rl.netName || (rl.primitives && rl.primitives[0] && rl.primitives[0].net) || '?'; byNet[n] = (byNet[n] || 0) + 1; }
out.pcb = o.pcbUuid; out.total = total; out.byNet = byNet; out.sample = JSON.parse(JSON.stringify(all.slice(0, A.limit || 50)));
return out;
`);

/** 官方自动布局（阻塞版/作业版） */
export const T_pcbAutoLayoutOfficial = make('T_pcbAutoLayoutOfficial', `
const c = await ctx();
const o = await openPcb(A, c);
if (has(eda.pcb_Document, 'autoLayout')) { try { out.result = JSON.parse(JSON.stringify(await eda.pcb_Document.autoLayout())); out.mode = 'blocking'; } catch (e) { out.ok = false; out.error = errMsg(e); } }
else throw new Error('当前版本不支持 PCB 自动布局');
out.pcb = o.pcbUuid;
return out;
`);

/** 画布截图 → base64 */
export const T_pcbScreenshot = make('T_pcbScreenshot', `
const c = await ctx();
const o = await openPcb(A, c);
try { if (A.zoomToBoard !== false) await eda.pcb_Document.zoomToBoardOutline(); } catch (e) {}
await sleep(400);
const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage(o.tabId);
if (!img) throw new Error('截图失败');
out.image = await b64(img); out.mime = img.type || 'image/png'; out.size = img.size; out.pcb = o.pcbUuid;
return out;
`);

/** 导出 PCB 生产文件 → base64 */
export const T_pcbExport = make('T_pcbExport', `
const c = await ctx();
const o = await openPcb(A, c);
const kind = A.kind || 'gerber';
const name = A.fileName || (c.projectName + '_pcb');
const md = eda.pcb_ManufactureData;
let file;
try {
  if (kind === 'gerber') file = await md.getGerberFile(name);
  else if (kind === 'bom') file = await md.getBomFile(name, A.format === 'csv' ? 'csv' : 'xlsx');
  else if (kind === 'pickplace' || kind === 'cpl') file = await md.getPickAndPlaceFile(name, A.format || 'csv');
  else if (kind === 'step' || kind === '3d') file = await md.get3DFile(name, 'step', ['Component Model'], 'Outfit', true);
  else if (kind === 'pdf') file = await md.getPdfFile(name);
  else if (kind === 'png') file = await md.getPngFile(name, A.width ? { width: A.width } : undefined);
  else if (kind === 'ibom') file = await md.getInteractiveBomFile(name);
  else if (kind === 'dxf') file = await md.getDxfFile(name);
  else if (kind === 'altium') file = await md.getAltiumDesignerFile(name);
  else if (kind === 'pads') file = await md.getPadsFile(name);
  else if (kind === 'odb') file = await md.getOpenDatabaseDoublePlusFile(name);
  else if (kind === 'ipc2581') file = await md.getIpc2581CFile(name);
  else if (kind === 'netlist') file = await md.getNetlistFile(name, A.format || 'Protel2');
  else if (kind === 'testpoints' || kind === 'probe') file = await md.getFlyingProbeTestFile(name);
  else throw new Error('不支持的导出类型: ' + kind);
} catch (e) { out.ok = false; out.error = errMsg(e); return out; }
if (!file) { out.ok = false; out.error = '导出返回空'; return out; }
out.kind = kind; out.size = file.size; out.mime = file.type || 'application/octet-stream';
// 真实 EDA 的 File.name 往往不含扩展名（gerber 是 zip、bom 是 csv/xlsx）→ 按 mime/类型补全
const _mime = String(out.mime || '').toLowerCase();
let _fn = file.name || name;
const _wantExt = _mime.includes('zip') ? '.zip' : _mime.includes('csv') ? '.csv' : _mime.includes('spreadsheet') ? '.xlsx' : _mime.includes('pdf') ? '.pdf' : _mime.includes('png') ? '.png' : _mime.includes('html') ? '.html' : _mime.includes('json') ? '.json' : _mime.includes('step') ? '.step' : '';
if (_wantExt && !_fn.toLowerCase().endsWith(_wantExt)) _fn += _wantExt;
out.fileName = _fn;
out.data = await b64(file);
if (A.saveDir) out.saved = await saveBlob(file, A.saveDir, out.fileName);
return out;
`);
/** 下单链接（静默生成，不会真正下单） */
export const T_orderUrls = make('T_orderUrls', `
const md = eda.pcb_ManufactureData;
const g = async (fn) => { try { const v = await md[fn](); return v === undefined ? null : v; } catch (e) { return 'ERR: ' + errMsg(e); } };
out.pcb = await g('getPcbOrderUrl'); out.smt = await g('getSmtComponentsOrderUrl'); out.components = await g('getComponentsOrderUrl'); out.layout = await g('getLayoutOrderUrl'); out.shell3d = await g('get3DShellOrderUrl');
out.note = '这些链接只用于生成订单草稿，不会自动下单；请用户在浏览器中确认后再支付。';
return out;
`);
