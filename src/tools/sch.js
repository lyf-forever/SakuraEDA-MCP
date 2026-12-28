// ⚡ 电小樱 · 原理图工具（放置/连线/积木/标注/DRC/导出）。工具层用 mm，内部换算成 EDA 的 10mil 单位。
import { z } from 'zod';
import { tool, zz, TOOLS } from './registry.js';
import * as T from '../eda/sch.js';
import { mmToSch, schToMm } from '../core/util.js';
import { expandBlock, getBlock, isPowerNet } from '../core/knowledge/blocks.js';
import { smartSelect } from '../core/parts/selector.js';
import { artifactsDir } from '../core/util.js';
import { publish } from '../core/publish.js';
import { parseCsv, bomFromRows } from '../core/bom-csv.js';
import path from 'node:path';

const STUB = 40; // 引脚引出线长度（10mil 单位）= 10mm（p.x/p.y 是 10mil）
const parseCsvBom = (text) => { try { return bomFromRows(parseCsv(text)); } catch { return null; } };
const mmOpt = z.number().optional().describe('毫米');
const pinRef = z.object({ designator: z.string().describe('位号'), pin: z.string().describe('引脚号或引脚名（如 "1" / "VIN" / "PA5"）') });

async function comps(ctx, { designators, withPins = true, page, board } = {}) {
  const r = await ctx.transport.invoke(T.T_schGetComponents, { designators, withPins, page, board, limit: 300 });
  return r.components || [];
}
// 真实 EDA 的器件 type 是 'part'，图页边框是 'sheet'；电源/地标识才是 netflag*。不能把「非 component」都当 flag。
const isFlag = (c) => ['netflag', 'netport', 'netlabel', 'sheet', 'sheet-symbol', 'titleblock'].includes(String(c.type || '').toLowerCase()) || /^netflag/i.test(String(c.type || ''));
const prefixOf = (d) => String(d || '').match(/^[A-Za-z]+/)?.[0] || '';
/**
 * 引脚引出方向。
 * 规则：**左右优先**（绝大多数器件符号是左右两列引脚），只有明显在上下边（|dy| > |dx| 且超出本体半宽）才走上下。
 * 这样 U1（ESP32 模组，18×20mm）的最上/最下的脚仍然从左右引出，不会伸到器件正上方压到别的引脚。
 */
const dirOf = (c, p) => {
  const dx = p.x - c.x, dy = p.y - c.y;
  const hw = ((c.wMm || 8) / 2) * 3.937;
  if (Math.abs(dx) >= hw * 0.55) return [Math.sign(dx) || 1, 0]; // 引脚已在本体半宽之外 → 左右
  return Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
};

/** 正交布线：pA→(引出)→…→(引出)→pB */
function routePins(a, pa, b, pb) {
  const [ax, ay] = dirOf(a, pa), [bx, by] = dirOf(b, pb);
  const a1 = { x: pa.x + ax * STUB, y: pa.y + ay * STUB }, b1 = { x: pb.x + bx * STUB, y: pb.y + by * STUB };
  const pts = [[pa.x, pa.y], [a1.x, a1.y]];
  if (Math.round(a1.x) !== Math.round(b1.x) || Math.round(a1.y) !== Math.round(b1.y)) {
    const off = Math.round(STUB * 0.75);
    if (ax !== 0 || bx !== 0) { const y1 = a1.y + off, y2 = b1.y + off; pts.push([a1.x, y1], [b1.x, y1]); if (Math.round(y1) !== Math.round(y2)) pts.push([b1.x, y2]); pts.push([b1.x, b1.y]); }
    else { const x1 = a1.x + off, x2 = b1.x + off; pts.push([x1, a1.y], [x1, b1.y]); if (Math.round(x1) !== Math.round(x2)) pts.push([x2, b1.y]); pts.push([b1.x, b1.y]); }
  }
  pts.push([b1.x, b1.y], [pb.x, pb.y]);
  return pts.flat().map((v) => Math.round(v * 100) / 100);
}

/**
 * 给引脚拉一条引出线并放网络标签/电源标识。
 * 关键：真实符号引脚很密（USB-C 16 脚跨 22mm），固定 10mm 引出线会互相压线导致并网。
 * 策略：按「引脚在器件本体上的相对位置」决定引出长度——越靠中间的引脚越长，
 *      这样同一侧多个引脚引出的标签天然错开（无状态、跨网络也不会撞）。
 */
/**
 * 给引脚拉引出线并放网络标签/电源标识。
 * 设计要点（踩过坑）：
 *  1) p.x/p.y 单位是 10mil，不是 mil —— 长度超过 40 就会跨到隔壁器件；
 *  2) 同一侧多个引脚如果引出一样长、且本身 y 就接近，标签会落在一起被并成同一网络；
 *  3) 所以：引出线保持短（10mil×8=8mm），但**标签在终点处按索引沿 y 再错开 2 个单位**（0.2mm），
 *     仅用于避免坐标完全相等（真实 EDA 里标签不会互相影响，模拟器需要这个微偏移）。
 */
async function stubAndLabel(ctx, c, p, net, kind) {
  const [dx, dy] = dirOf(c, p);
  const sidePins = (c.pins || []).filter((q) => { const [qx, qy] = dirOf(c, q); return qx === dx && qy === dy; });
  sidePins.sort((a, b) => (dx !== 0 ? a.y - b.y : a.x - b.x));
  const idx = Math.max(0, sidePins.findIndex((q) => q.number === p.number));
  const len = 8 + idx * 2; // 10mil 单位：8 ≈ 2mm，逐脚 +0.5mm
  const end = { x: Math.round(p.x + dx * len), y: Math.round(p.y + dy * len) };
  await ctx.transport.invoke(T.T_schWireCreate, { points: [p.x, p.y, end.x, end.y] });
  if (kind === 'flag') await ctx.transport.invoke(T.T_schNetFlag, { items: [{ net, kind: /GND|VSS|AGND/i.test(net) ? 'Ground' : 'Power', x: end.x, y: end.y }] });
  else await ctx.transport.invoke(T.T_schNetLabel, { items: [{ net, x: end.x, y: end.y }] });
  return end;
}
/** 保留空实现（旧调用点兼容） */
function resetLabelSpace() { /* 无状态实现，不需要清理 */ }

function resolvePin(comp, pinSpec) {
  const pins = comp.pins || []; const s = String(pinSpec).trim(); const su = s.toUpperCase();
  const direct = pins.find((p) => String(p.number) === s) || pins.find((p) => String(p.name || '').toUpperCase() === su);
  if (direct) return direct;
  // 复合引脚名（USB-C 的 A1B12 / B4A9…）：拆成 A1 / B12 分别找。
  // 同一份 spec 在真实符号（复合名）与模拟器（数字/简化名）里都能解析。
  const parts = su.match(/^([A-Z]?\d+)([A-Z]?\d+)$/);
  if (parts) {
    for (const cand of [parts[1], parts[2]]) { const hit = pins.find((p) => String(p.name || '').toUpperCase() === cand) || pins.find((p) => String(p.number).toUpperCase() === cand); if (hit) return hit; }
    for (const cand of [parts[1], parts[2]]) { const hit = pins.find((p) => String(p.name || '').toUpperCase().includes(cand)); if (hit) return hit; }
  }
  return pins.find((p) => su.length > 1 && String(p.name || '').toUpperCase().includes(su)) || pins.find((p) => String(p.name || '').toUpperCase().split(/[\/\-_]/).includes(su)) || null;
}

tool('sch_place_component', {
  title: '放置器件', group: 'sch',
  description: '⚡ 放置一个器件到当前原理图页：按 lcsc(C编号) 或 name(型号) 从系统库取件；不填坐标时自动找空位；designator/value 可选。还支持 role+value 自动选型后放置（如 role="resistor", value="10k", package="0603"）。返回引脚坐标（连线要用）。',
  schema: { lcsc: zz.lcsc.optional(), name: z.string().optional().describe('型号关键字，如 "AMS1117-3.3"'), role: z.string().optional().describe('自动选型角色（resistor/capacitor/led/ldo…）'), value: z.string().optional().describe('值（role 自动选型时用于搜索，如 "10k" "100nF"）'), package: z.string().optional(), designator: z.string().optional().describe('位号，不填则用库默认'), x_mm: mmOpt, y_mm: mmOpt, rotation: z.number().optional(), mirror: z.boolean().optional(), attributes: z.record(z.string()).optional(), add_to_bom: z.boolean().optional(), add_to_pcb: z.boolean().optional(), page: z.string().optional(), board: z.string().optional(), origin_mm: z.tuple([z.number(), z.number()]).optional().describe('自动排布起始点(mm)，默认 (10,10)') },
  async run(ctx, a) {
    const item = { designator: a.designator, value: a.value, rotation: a.rotation, mirror: a.mirror, attributes: a.attributes, addToBom: a.add_to_bom, addToPcb: a.add_to_pcb, footprint: a.footprint };
    if (a.lcsc) item.lcsc = a.lcsc; else if (a.name) item.name = a.name; else if (a.role) { const sel = await smartSelect(ctx.lcsc, { role: a.role, params: a.value ? { value: a.value } : {}, package: a.package, maxResults: 3 }); if (!sel.ok) return { ok: false, error: `自动选型失败：${sel.tips?.join('; ')}` }; item.lcsc = sel.best.lcsc; item.autoSelected = sel.best; } else return { ok: false, error: '需要 lcsc / name 之一，或 role(+value)' };
    if (a.x_mm !== undefined && a.y_mm !== undefined) { item.x = mmToSch(a.x_mm); item.y = mmToSch(a.y_mm); }
    const o = a.origin_mm ? { originX: mmToSch(a.origin_mm[0]), originY: mmToSch(a.origin_mm[1]) } : {};
    const r = await ctx.transport.invoke(T.T_schPlace, { ...item, ...o, page: a.page, board: a.board });
    const res = r.results?.[0];
    if (!res?.ok) return { ok: false, error: res?.error || '放置失败', candidates: res?.candidates, searched: item };
    ctx.hub.track('componentsPlaced');
    if (res.designator && a.designator) ctx.hub.log('sch', `🧩 放置 ${res.designator} (${res.device?.name})`, { lcsc: res.supplierId });
    return { ok: true, component: { ...res, x_mm: schToMm(res.x), y_mm: schToMm(res.y), pins_mm: res.pins?.map((p) => ({ number: p.number, name: p.name, x_mm: +schToMm(p.x).toFixed(2), y_mm: +schToMm(p.y).toFixed(2) })) }, autoSelected: item.autoSelected ? { lcsc: item.autoSelected.lcsc, mpn: item.autoSelected.mpn } : undefined, tip: '连线：sch_connect(from={designator,pin}, to=...) 或 sch_connect_net(net, pins)' };
  },
});

tool('sch_place_components', {
  title: '批量放置器件', group: 'sch',
  description: '批量放置（≤25 个/次）：items 每项同 sch_place_component；不填坐标时按网格自动排空位，origin_mm 指定起点。返回每个器件的引脚表。',
  schema: { items: z.array(z.object({ lcsc: zz.lcsc.optional(), name: z.string().optional(), designator: z.string().optional(), value: z.string().optional(), footprint: z.string().optional(), x_mm: mmOpt, y_mm: mmOpt, rotation: z.number().optional(), mirror: z.boolean().optional(), slot: z.number().optional().describe('网格槽位号（0 起）') })).min(1).max(25), cols: z.number().optional().describe('网格列数，默认 4'), step_mm: z.tuple([z.number(), z.number()]).optional().describe('网格步距(mm)，默认 (60,80)（按真实符号引脚跨度实测，保证相邻引线/标签不互压）'), origin_mm: z.tuple([z.number(), z.number()]).optional(), page: z.string().optional(), board: z.string().optional() },
  async run(ctx, a) {
    const items = a.items.map((it) => { const o = { ...it }; if (it.x_mm !== undefined && it.y_mm !== undefined) { o.x = mmToSch(it.x_mm); o.y = mmToSch(it.y_mm); } delete o.x_mm; delete o.y_mm; return o; });
    const [sx, sy] = a.step_mm || [80, 100]; const [ox, oy] = a.origin_mm || [40, 50];
    resetLabelSpace();
    const r = await ctx.transport.invoke(T.T_schPlace, { items, cols: a.cols || 4, stepX: mmToSch(sx), stepY: mmToSch(sy), originX: mmToSch(ox), originY: mmToSch(oy), page: a.page, board: a.board });
    ctx.hub.track('componentsPlaced', r.placed); if (r.placed) ctx.hub.log('sch', `🧩 批量放置 ${r.placed}/${items.length}`, { failed: r.failed });
    return { ok: r.failed === 0, placed: r.placed, failed: r.failed, results: r.results.map((x) => ({ ...x, x_mm: x.x !== undefined ? +schToMm(x.x).toFixed(2) : undefined, y_mm: x.y !== undefined ? +schToMm(x.y).toFixed(2) : undefined })), tip: r.failed ? '失败的项看 error/candidates（可能是 C 编号在系统库不存在，用 part_search 核对）' : 'sch_annotate 可重排位号；sch_connect_net 连线' };
  },
});

tool('sch_place_block', {
  title: '放置电路积木', group: 'sch',
  description: '⚡ 一键放置一个电路积木（kb_list_blocks 查看全部）：自动取件、自动编位号、按真实符号引脚名解析连线、放电源/地标识。引脚名解析失败会列出真实引脚表让你调整。',
  schema: { block: z.string().describe('积木 id，如 led_indicator / ldo_3v3 / rc_reset / button_input / i2c_bus / usb_c_sink / decoupling_bank'), params: z.record(z.string()).optional().describe('覆盖积木参数（如 {vcc:"3V3", r1:"10k"}）'), at_mm: z.tuple([z.number(), z.number()]).optional().describe('放置原点(mm)，默认找空位'), designators: z.record(z.string()).optional().describe('指定位号，如 {R:"R17", D:"D3"}'), page: z.string().optional(), board: z.string().optional(), style: z.enum(['auto', 'label', 'wire']).optional().describe('连线方式：auto=电源用标识/其它按积木定义；label=全部网络标签；wire=尽量直连') },
  async run(ctx, a) {
    const blk = getBlock(a.block); if (!blk) return { ok: false, error: `未找到积木 ${a.block}`, available: (await import('../core/knowledge/blocks.js')).BLOCK_INDEX.map((x) => x.id) };
    const ex = expandBlock(blk, a.params || {});
    const existing = await comps(ctx, { withPins: false });
    const maxIdx = {}; for (const c of existing) { const p = prefixOf(c.designator); const n = parseInt(String(c.designator).replace(/^[A-Za-z]+/, ''), 10); if (p && n) maxIdx[p] = Math.max(maxIdx[p] || 0, n); }
    const counters = {};
    const items = ex.parts.map((p) => { const prefix = a.designators?.[p.ref] ? prefixOf(a.designators[p.ref]) : (p.ref.replace(/[a-z]$/, '').replace(/\d+$/, '') || 'U'); counters[prefix] = (counters[prefix] ?? maxIdx[prefix] ?? 0) + 1; const designator = a.designators?.[p.ref] || `${prefix}${counters[prefix]}`; return { lcsc: p.lcsc, designator, value: p.value, footprint: p.footprint, dx: p.dx, dy: p.dy, rotation: p.rotation, _ref: p.ref }; });
    const origin = a.at_mm ? [mmToSch(a.at_mm[0]), mmToSch(a.at_mm[1])] : null;
    const placed = [];
    for (const it of items) {
      const pos = origin ? { x: origin[0] + it.dx, y: origin[1] + it.dy } : {};
      const r = await ctx.transport.invoke(T.T_schPlace, { items: [{ lcsc: it.lcsc, designator: it.designator, value: it.value, footprint: it.footprint, rotation: it.rotation, ...pos }], page: a.page, board: a.board, originX: origin ? origin[0] : undefined, originY: origin ? origin[1] : undefined });
      const res = r.results?.[0]; placed.push({ ref: it._ref, ok: !!res?.ok, designator: it.designator, error: res?.error, lcsc: it.lcsc });
    }
    const okPlaced = placed.filter((p) => p.ok); const desList = okPlaced.map((p) => p.designator);
    const compsNow = await comps(ctx, { designators: desList, withPins: true }); const byDes = new Map(compsNow.map((c) => [c.designator, c]));
    const ref2des = Object.fromEntries(okPlaced.map((p) => [p.ref, p.designator]));
    const unresolved = []; const wires = []; let flags = 0, labels = 0;
    for (const net of ex.nets) {
      const pinPts = [];
      for (const ps of net.pins) { const des = ref2des[ps.ref]; const c = des && byDes.get(des); if (!c) { unresolved.push({ ref: ps.ref, pin: ps.pin, why: '器件未放置' }); continue; } const pin = resolvePin(c, ps.pin); if (!pin) { unresolved.push({ ref: ps.ref, designator: des, pin: ps.pin, actualPins: c.pins.map((p) => `${p.number}${p.name ? ':' + p.name : ''}`) }); continue; } pinPts.push({ c, pin }); }
      const power = isPowerNet(net.name) || /^GND|VSS|AGND/i.test(net.name);
      const style = a.style || 'auto';
      if (power && style !== 'wire') { for (const { c, pin } of pinPts) { await stubAndLabel(ctx, c, pin, net.name, 'flag'); flags++; } continue; }
      if (net.wire && style !== 'label' && pinPts.length >= 2) { const polys = []; for (let i = 1; i < pinPts.length; i++) { const { c: ca, pin: pa } = pinPts[i - 1], { c: cb, pin: pb } = pinPts[i]; polys.push(routePins(ca, pa, cb, pb)); } await ctx.transport.invoke(T.T_schWireCreate, { polylines: polys, net: net.name }); wires.push({ net: net.name, segments: polys.length }); if (!power) { const { c, pin } = pinPts[0]; await stubAndLabel(ctx, c, pin, net.name, 'label').catch(() => null); labels++; } continue; }
      for (const { c, pin } of pinPts) { await stubAndLabel(ctx, c, pin, net.name, 'label'); labels++; }
    }
    ctx.hub.track('componentsPlaced', okPlaced.length); ctx.hub.track('wiresDrawn', wires.reduce((s, w) => s + w.segments, 0) + flags + labels);
    ctx.hub.log('sch', `🧱 放置积木 ${blk.emoji} ${blk.name}`, { parts: okPlaced.length, wires: wires.length, flags, labels, unresolved: unresolved.length });
    return { ok: unresolved.length === 0 && placed.every((p) => p.ok), block: { id: blk.id, name: blk.name, confidence: blk.confidence }, params: ex.params, placed, nets: ex.nets.map((n) => n.name), wires, flags, labels, unresolved: unresolved.slice(0, 20), notes: ex.notes, pcbHints: ex.pcbHints, tip: unresolved.length ? '⚠️ 有引脚名没对上：按 actualPins 用 sch_connect 手动连，或告诉 AI 调整积木' : '继续放其它积木或 sch_run_drc 检查' };
  },
});

tool('sch_place_netflag', { title: '放电源/地标识', group: 'sch', description: '在指定点放网络标识（Power/Ground/AnalogGround/ProtectGround）。kind 不填则按网络名自动判断', schema: { net: z.string(), kind: z.enum(['Power', 'Ground', 'AnalogGround', 'ProtectGround']).optional(), x_mm: z.number(), y_mm: z.number(), rotation: z.number().optional(), page: z.string().optional() }, async run(ctx, a) { const kind = a.kind || (/GND|VSS|AGND|PGND/i.test(a.net) ? 'Ground' : 'Power'); const r = await ctx.transport.invoke(T.T_schNetFlag, { items: [{ net: a.net, kind, x: mmToSch(a.x_mm), y: mmToSch(a.y_mm), rotation: a.rotation || 0 }], page: a.page }); ctx.hub.log('sch', `⚑ ${a.net}`, { kind }); return { ok: r.created > 0, ...r }; } });
tool('sch_place_netlabel', { title: '放网络标签', group: 'sch', description: '在指定点放网络标签（同名标签自动连通，适合少画线）', schema: { net: z.string(), x_mm: z.number(), y_mm: z.number(), page: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_schNetLabel, { items: [{ net: a.net, x: mmToSch(a.x_mm), y: mmToSch(a.y_mm) }], page: a.page }); ctx.hub.track('wiresDrawn'); return r; } });

tool('sch_wire', { title: '画导线', group: 'sch', description: '按点画正交导线（毫米坐标）。两点时自动生成 L 形；多点则按给定拐点（每段须水平/垂直）', schema: { points_mm: z.array(z.tuple([z.number(), z.number()])).min(2), net: z.string().optional().describe('网络名（可选，建议填）'), page: z.string().optional() }, async run(ctx, a) { const pts = a.points_mm.map(([x, y]) => [mmToSch(x), mmToSch(y)]); const polys = []; if (pts.length === 2 && pts[0][0] !== pts[1][0] && pts[0][1] !== pts[1][1]) polys.push([pts[0][0], pts[0][1], pts[1][0], pts[0][1], pts[1][0], pts[1][1]]); else polys.push(pts.flat()); const r = await ctx.transport.invoke(T.T_schWireCreate, { polylines: polys, net: a.net, page: a.page }); ctx.hub.track('wiresDrawn', r.created); return { ...r, created_mm: polys.map((p) => p.map((v) => +schToMm(v).toFixed(2))) }; } });

tool('sch_connect', {
  title: '连接两个引脚', group: 'sch',
  description: '⚡ 智能连线：按位号+引脚名/号找到真实引脚坐标，自动从引脚引出并正交布线到目标。目标可以是另一个引脚、网络名（电源/地则放标识，其它放标签）或坐标。pin 可写 "1"/"VIN"/"PA5"（按名称模糊匹配）。',
  schema: { from: pinRef, to: z.union([pinRef, z.string().describe('网络名，如 GND / SDA'), z.object({ x_mm: z.number(), y_mm: z.number() })]), net: z.string().optional().describe('显式网络名'), page: z.string().optional() },
  async run(ctx, a) {
    const need = [a.from.designator]; if (typeof a.to === 'object' && a.to.designator) need.push(a.to.designator);
    const list = await comps(ctx, { designators: need, withPins: true, page: a.page }); const byDes = new Map(list.map((c) => [c.designator.toUpperCase(), c]));
    const ca = byDes.get(a.from.designator.toUpperCase()); if (!ca) return { ok: false, error: `找不到 ${a.from.designator}` };
    const pa = resolvePin(ca, a.from.pin); if (!pa) return { ok: false, error: `${a.from.designator} 没有引脚 ${a.from.pin}`, actualPins: ca.pins.map((p) => `${p.number}${p.name ? ':' + p.name : ''}`) };
    if (typeof a.to === 'string') { const power = isPowerNet(a.to) || /^GND|VSS|AGND/i.test(a.to); await stubAndLabel(ctx, ca, pa, a.to, power ? 'flag' : 'label'); ctx.hub.track('wiresDrawn', 2); return { ok: true, from: a.from, net: a.to, style: power ? 'flag' : 'label' }; }
    if (a.to.designator) { const cb = byDes.get(a.to.designator.toUpperCase()); if (!cb) return { ok: false, error: `找不到 ${a.to.designator}` }; const pb = resolvePin(cb, a.to.pin); if (!pb) return { ok: false, error: `${a.to.designator} 没有引脚 ${a.to.pin}`, actualPins: cb.pins.map((p) => `${p.number}${p.name ? ':' + p.name : ''}`) }; const pts = routePins(ca, pa, cb, pb); const r = await ctx.transport.invoke(T.T_schWireCreate, { polylines: [pts], net: a.net, page: a.page }); ctx.hub.track('wiresDrawn', 1); return { ok: r.created > 0, from: a.from, to: a.to, net: a.net, points_mm: pts.map((v, i, arr) => (i % 2 === 0 ? [+schToMm(v).toFixed(2), +schToMm(arr[i + 1]).toFixed(2)] : null)).filter(Boolean) }; }
    const tx = mmToSch(a.to.x_mm), ty = mmToSch(a.to.y_mm); const [dx, dy] = dirOf(ca, pa); const end = { x: pa.x + dx * STUB, y: pa.y + dy * STUB }; const pts = [pa.x, pa.y, end.x, end.y]; if (Math.round(end.x) !== Math.round(tx) && Math.round(end.y) !== Math.round(ty)) pts.push(tx, end.y); pts.push(tx, ty); const r = await ctx.transport.invoke(T.T_schWireCreate, { polylines: [pts], net: a.net, page: a.page }); ctx.hub.track('wiresDrawn', 1); return { ok: r.created > 0, from: a.from, to: a.to, net: a.net };
  },
});

tool('sch_connect_net', {
  title: '连接整个网络', group: 'sch',
  description: '⚡ 把多个引脚接到同一网络：style=auto 时电源/地网络在每脚放标识、其它网络每脚放标签（最稳）；wire 时按顺序首尾正交直连。pins 用位号+引脚名/号。',
  schema: { net: z.string(), pins: z.array(pinRef).min(1), style: z.enum(['auto', 'label', 'flag', 'wire']).optional(), page: z.string().optional() },
  async run(ctx, a) {
    const need = [...new Set(a.pins.map((p) => p.designator))]; const list = await comps(ctx, { designators: need, withPins: true, page: a.page }); const byDes = new Map(list.map((c) => [c.designator.toUpperCase(), c]));
    const pts = []; const unresolved = [];
    for (const pr of a.pins) { const c = byDes.get(pr.designator.toUpperCase()); const pin = c && resolvePin(c, pr.pin); if (!pin) { unresolved.push({ ...pr, actualPins: c?.pins?.map((p) => `${p.number}${p.name ? ':' + p.name : ''}`) }); continue; } pts.push({ c, pin }); }
    if (!pts.length) return { ok: false, error: '没有可用的引脚', unresolved };
    resetLabelSpace();
    const power = isPowerNet(a.net) || /^GND|VSS|AGND/i.test(a.net); const style = a.style || 'auto';
    let wires = 0, labels = 0, flags = 0;
    // 电源/地必须用电源标识（flag）：用 label 会给每个脚拉引出线，密集时引出线互相串网（真实 EDA 实测 GND 被并进 CC2）
    if (power && style !== 'wire' && style !== 'flag') { for (const { c, pin } of pts) { await stubAndLabel(ctx, c, pin, a.net, 'flag'); flags++; } }
    else if (style === 'wire' || (style === 'auto' && !power && pts.length === 2 && (() => {
      // 只有当两个引脚足够近（< 30mm）时才用导线直连：远距离正交布线会横穿整块板，压到别的引脚 → 真短路
      if (pts.length !== 2) return false;
      const p1 = pts[0].pin, p2 = pts[1].pin;
      return Math.abs(p1.x - p2.x) + Math.abs(p1.y - p2.y) < 300; // 300 × 10mil = 30mm（曼哈顿距离）
    })())) { const polys = []; for (let i = 1; i < pts.length; i++) polys.push(routePins(pts[i - 1].c, pts[i - 1].pin, pts[i].c, pts[i].pin)); const r = await ctx.transport.invoke(T.T_schWireCreate, { polylines: polys, net: a.net, page: a.page }); wires = r.created; await stubAndLabel(ctx, pts[0].c, pts[0].pin, a.net, 'label').catch(() => null); labels = 1; }
    else { const kind = style === 'label' ? 'label' : (power || style === 'flag') ? 'flag' : 'label'; for (const { c, pin } of pts) { await stubAndLabel(ctx, c, pin, a.net, kind); if (kind === 'flag') flags++; else labels++; } }
    ctx.hub.track('wiresDrawn', wires + labels + flags); ctx.hub.log('sch', `🔗 网络 ${a.net}：${pts.length} 脚`, { style, wires, labels, flags });
    return { ok: unresolved.length === 0, net: a.net, connected: pts.length, style, wires, labels, flags, unresolved, pinMm: pts.map(({ c, pin }) => ({ designator: c.designator, pin: pin.number, name: pin.name, x_mm: +schToMm(pin.x).toFixed(2), y_mm: +schToMm(pin.y).toFixed(2) })) };
  },
});

tool('sch_get_components', { title: '读取器件', group: 'sch', readOnly: true, description: '读取当前页器件（含引脚坐标、位号、型号、C编号、封装）。designators 过滤；withPins=false 更快', schema: { designators: z.array(z.string()).optional(), with_pins: z.boolean().optional(), include_flags: z.boolean().optional().describe('包含电源/地标识与标签（默认 false）'), page: z.string().optional() }, async run(ctx, a) { let list = await comps(ctx, { designators: a.designators, withPins: a.with_pins !== false, page: a.page }); if (!a.include_flags) list = list.filter((c) => !isFlag(c)); return { ok: true, page: ctx.hub.current.page || null, count: list.length, components: list.map((c) => ({ ...c, x_mm: +schToMm(c.x).toFixed(2), y_mm: +schToMm(c.y).toFixed(2), pins: c.pins?.map((p) => ({ ...p, x_mm: +schToMm(p.x).toFixed(2), y_mm: +schToMm(p.y).toFixed(2) })) })) }; } });
tool('sch_get_pins', { title: '读取器件引脚', group: 'sch', readOnly: true, description: '返回某器件的真实引脚表（号/名/坐标）。连线和核对引脚名时先调它', schema: { designator: z.string() }, async run(ctx, a) { const list = await comps(ctx, { designators: [a.designator], withPins: true }); const c = list[0]; if (!c) return { ok: false, error: `找不到 ${a.designator}` }; return { ok: true, designator: c.designator, name: c.name, lcsc: c.supplierId, footprint: c.footprint, pins: c.pins.map((p) => ({ id: p.id, number: p.number, name: p.name, type: p.type, noConnect: p.noConnect, x_mm: +schToMm(p.x).toFixed(2), y_mm: +schToMm(p.y).toFixed(2) })) }; } });
tool('sch_get_wires', { title: '读取导线', group: 'sch', readOnly: true, description: '返回当前页导线（网络、折线坐标）', schema: { net: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_schGetWires, { net: a.net }); return { ...r, wires: r.wires.map((w) => ({ ...w, line_mm: w.line?.map((v) => +schToMm(v).toFixed(2)) })) }; } });

tool('sch_modify', { title: '修改器件属性', group: 'sch', description: '批量修改：位置(mm)、旋转、位号、值(Value)、封装、是否加入 BOM/PCB', schema: { changes: z.array(z.object({ designator: z.string().optional(), id: z.string().optional(), x_mm: mmOpt, y_mm: mmOpt, rotation: z.number().optional(), mirror: z.boolean().optional(), designator_new: z.string().optional(), value: z.string().optional(), name: z.string().optional(), footprint: z.string().optional(), supplier_id: z.string().optional(), add_into_bom: z.boolean().optional(), add_into_pcb: z.boolean().optional(), attributes: z.record(z.string()).optional() })) }, async run(ctx, a) { const changes = a.changes.map((c) => { const o = { ...c }; if (c.x_mm !== undefined) o.x = mmToSch(c.x_mm); if (c.y_mm !== undefined) o.y = mmToSch(c.y_mm); if (c.designator_new) o.designatorNew = c.designator_new; if (c.supplier_id) o.supplierId = c.supplier_id; if (c.add_into_bom !== undefined) o.addIntoBom = c.add_into_bom; if (c.add_into_pcb !== undefined) o.addIntoPcb = c.add_into_pcb; delete o.x_mm; delete o.y_mm; return o; }); return ctx.transport.invoke(T.T_schModify, { changes }); } });
tool('sch_delete', { title: '删除器件/导线', group: 'sch', description: '按位号/ID 删除器件，或按导线 ID 删除导线（不可撤销，先 project_snapshot）', schema: { designators: z.array(z.string()).optional(), component_ids: z.array(z.string()).optional(), wire_ids: z.array(z.string()).optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_schDelete, { designators: a.designators, componentIds: a.component_ids, wireIds: a.wire_ids }); ctx.hub.log('sch', '🗑️ 删除', r.deleted); return r; } });

tool('sch_annotate', { title: '位号重排', group: 'sch', description: '按位置（先上后左到右）重排所有位号，前缀保持不变（R1..Rn/C1..Cn/U1..）。两阶段重命名避免冲突', schema: { y_axis: z.enum(['up', 'down']).optional().describe('原理图 Y 轴方向，默认 up'), page: z.string().optional() }, async run(ctx, a) {
  const list = (await comps(ctx, { withPins: false, page: a.page })).filter((c) => !isFlag(c) && c.designator);
  const groups = {}; for (const c of list) (groups[prefixOf(c.designator)] ||= []).push(c);
  const changes = []; let n = 0;
  for (const [prefix, arr] of Object.entries(groups)) { arr.sort((p, q) => (a.y_axis === 'down' ? p.y - q.y : q.y - p.y) || p.x - q.x); arr.forEach((c, i) => { const target = `${prefix}${i + 1}`; if (c.designator !== target) changes.push({ id: c.id, designatorNew: target }); }); n += arr.length; }
  if (!changes.length) return { ok: true, renamed: 0, total: n, summary: '位号已有序' };
  const temp = changes.map((c, i) => ({ id: c.id, designatorNew: `ZZ${i + 1}_TMP` }));
  await ctx.transport.invoke(T.T_schModify, { changes: temp });
  const tempMap = new Map(temp.map((t, i) => [t.designatorNew, changes[i].designatorNew]));
  const r = await ctx.transport.invoke(T.T_schModify, { changes: temp.map((t) => ({ designator: t.designatorNew, designatorNew: tempMap.get(t.designatorNew) })) });
  ctx.hub.log('sch', `🔢 位号重排 ${r.modified}/${changes.length}`);
  return { ok: r.modified === changes.length, renamed: r.modified, total: n, mapping: changes.map((c) => c.designatorNew).slice(0, 60), results: r.results.filter((x) => !x.ok) };
} });

tool('sch_auto_layout', { title: '原理图自动布局', group: 'sch', description: '整理器件位置：mode=grid 按位号前缀分模块排成网格（请在连线前使用——它只移动器件不移动导线）；mode=official 调用立创EDA自带的原理图自动布局（会带着导线一起动）', schema: { mode: z.enum(['grid', 'official']).optional(), cols: z.number().optional(), spacing_mm: z.tuple([z.number(), z.number()]).optional().describe('默认 (30, 25)'), origin_mm: z.tuple([z.number(), z.number()]).optional().describe('默认 (10,10)'), modules: z.record(z.array(z.string())).optional().describe('自定义模块分组 {电源:["U2","C1"], MCU:["U1"]}'), page: z.string().optional() },
  async run(ctx, a) {
    if ((a.mode || 'grid') === 'official') { const r = await ctx.transport.invoke(T.T_schAutoLayout, { page: a.page }); ctx.hub.log('sch', '✨ 官方原理图自动布局'); return r; }
    const list = (await comps(ctx, { withPins: false, page: a.page })).filter((c) => !isFlag(c));
    const groups = {}; if (a.modules) { for (const [m, des] of Object.entries(a.modules)) for (const d of des) { const c = list.find((x) => x.designator.toUpperCase() === d.toUpperCase()); if (c) (groups[m] ||= []).push(c); } for (const c of list) if (!Object.values(groups).flat().includes(c)) (groups.other ||= []).push(c); } else for (const c of list) (groups[prefixOf(c.designator) === 'U' ? `U_${c.designator}` : prefixOf(c.designator)] ||= []).push(c);
    const [sx, sy] = a.spacing_mm || [30, 25]; const cols = a.cols || 5; const [ox, oy] = a.origin_mm || [10, 10];
    const changes = []; let row = 0;
    for (const [m, arr] of Object.entries(groups)) { arr.sort((p, q) => p.designator.localeCompare(q.designator, undefined, { numeric: true })); const c0 = Math.min(cols, arr.length); arr.forEach((c, i) => changes.push({ id: c.id, x_mm: ox + (i % c0) * sx, y_mm: oy - row * sy - Math.floor(i / c0) * sy })); row += Math.ceil(arr.length / cols) + 0.6; }
    const r = await ctx.transport.invoke(T.T_schModify, { changes: changes.map((c) => ({ id: c.id, x: mmToSch(c.x_mm), y: mmToSch(c.y_mm) })) });
    ctx.hub.log('sch', `📐 网格布局 ${r.modified} 器件 / ${Object.keys(groups).length} 组`);
    return { ok: r.modified === changes.length, moved: r.modified, groups: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])), note: '导线不会跟随移动：请在连线前执行，或改用 mode=official' };
  } });

tool('sch_auto_route', { title: '原理图自动布线', group: 'sch', description: 'mode=official 调用立创EDA自带原理图自动布线；mode=labels 对网表中每个网络的每个引脚放网络标签（电源放标识），稳定、可读、不交叉', schema: { mode: z.enum(['official', 'labels']).optional(), page: z.string().optional() }, async run(ctx, a) {
  if ((a.mode || 'labels') === 'official') { const r = await ctx.transport.invoke(T.T_schAutoRoute, { page: a.page }); ctx.hub.log('sch', '✨ 官方原理图自动布线'); return r; }
  const nl = await ctx.transport.invoke(T.T_schNetlist, {}); let nets = 0, labels = 0, flags = 0; const skipped = [];
  for (const net of nl.nets || []) { if (/^\$|^N\$/.test(net.name)) { skipped.push(net.name); continue; } const pins = net.pins.map((p) => ({ designator: p.designator, pin: p.number })); try { const r = await runConnect(ctx, { net: net.name, pins, style: 'auto', page: a.page }); nets++; labels += r.labels || 0; flags += r.flags || 0; } catch (e) { skipped.push(`${net.name}: ${e.message}`); } }
  ctx.hub.log('sch', `🔗 标签式布线 ${nets} 网络`);
  return { ok: true, nets, labels, flags, skipped: skipped.slice(0, 20), note: '自动生成的网络名（$N）已跳过，需要的话用 sch_connect_net 显式命名' };
} });
async function runConnect(ctx, a) { const t = TOOLS.find((x) => x.name === 'sch_connect_net'); return t.run(ctx, a); }

tool('sch_get_netlist', { title: '读取网表', group: 'sch', readOnly: true, description: '返回归一化网表：每个器件的引脚→网络，以及每个网络的引脚列表。用于评审/PCB 规划/BOM', schema: { type: z.string().optional().describe('JLCEDA(默认,JSON) / Protel2 等'), page: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_schNetlist, { type: a.type, page: a.page }); ctx.hub.current.nets = r.nets?.length; return r; } });
tool('sch_run_drc', { title: '原理图 DRC', group: 'sch', readOnly: true, description: '保存并运行原理图 DRC（未连接引脚、位号重复、输出冲突等），返回按规则分组的错误列表', schema: { relaxed: z.boolean().optional(), page: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_schDrc, { relaxed: a.relaxed, page: a.page }); ctx.hub.track('schDrcRuns'); if (r.passed) { ctx.hub.track('schDrcPasses'); ctx.hub.log('drc', r.warnCount ? `✅ 原理图 DRC 通过（${r.warnCount} 条警告）` : '✅ 原理图 DRC 通过'); } else ctx.hub.log('drc', `⚠️ 原理图 DRC ${r.errorCount ?? r.count} 错误 / ${r.warnCount ?? 0} 警告`, { byRule: r.byRule }); ctx.hub.current.schDrc = { passed: r.passed, count: r.count, errorCount: r.errorCount ?? (r.passed ? 0 : r.count), warnCount: r.warnCount ?? 0, byRule: r.byRule }; return { ...r, tip: r.passed ? (r.warnCount ? `有 ${r.warnCount} 条警告：未用引脚可 sch_no_connect(all_unused=true) 消掉` : '太棒了！可以 pcb_import_changes') : '常见：PIN_NOT_CONNECTED→用 sch_connect_net 补 / 未用引脚 sch_no_connect；电源标识缺少→sch_place_netflag' }; } });

async function shot(ctx, fn, args) { const r = await ctx.transport.invoke(fn, args); return r; }
tool('sch_screenshot', { title: '原理图截图', group: 'sch', readOnly: true, description: '缩放到全部图元并截图（返回 PNG 图片 + 保存到产物目录）', schema: { publish: z.boolean().optional().describe('同时发布到控制台/手机/网站'), zoom_to_all: z.boolean().optional(), page: z.string().optional() }, async run(ctx, a) { const r = await shot(ctx, T.T_schScreenshot, { zoomToAll: a.zoom_to_all, page: a.page }); const dir = artifactsDir(ctx.cfg.dataDir, ctx.hub.current.project || 'default'); const file = path.join(dir, `sch_${Date.now()}.png`); (await import('node:fs')).writeFileSync(file, Buffer.from(r.image, 'base64')); if (a.publish) publish(ctx, { project: ctx.hub.current.project || 'default', type: 'screenshot', title: '原理图截图', files: [{ name: 'schematic.png', base64: r.image }], meta: { transport: ctx.transport.chosen?.mode || ctx.transport.mode } }); return { ok: true, file, image: r.image, size: r.size, imageContent: true }; } });
tool('sch_export', { title: '导出原理图文件', group: 'sch', description: '导出 png/svg/pdf/netlist(Protel2等)/bom(csv|xlsx)。文件保存到产物目录并返回路径；bom 可直接喂给 bom_optimize', schema: { kind: z.enum(['png', 'svg', 'pdf', 'netlist', 'bom']), format: z.string().optional().describe('netlist 类型(Protel2/JLCEDA…) 或 bom 格式(csv/xlsx)'), width: z.number().optional(), page: z.string().optional() }, async run(ctx, a) { const r = await ctx.transport.invoke(T.T_schExport, { kind: a.kind, format: a.format, width: a.width, page: a.page }); if (!r.ok) return r; const dir = artifactsDir(ctx.cfg.dataDir, ctx.hub.current.project || 'default'); const file = path.join(dir, r.fileName); (await import('node:fs')).writeFileSync(file, Buffer.from(r.data, 'base64')); ctx.hub.track('exports'); let bom = null; if (a.kind === 'bom' && r.text) bom = parseCsvBom(r.text); if (a.kind === 'bom' && !bom) { try { const { parseCsvFile } = await import('../core/bom-csv.js'); bom = parseCsvFile(file); } catch { /* ignore */ } } return { ok: true, kind: r.kind, file, size: r.size, fileName: r.fileName, text: r.text?.slice(0, 2000), bom, tip: a.kind === 'bom' ? '把 bom 行传给 bom_optimize 做成本优化' : undefined }; } });


tool('sch_no_connect', {
  title: '引脚非连接标识', group: 'sch',
  description: '⚡ 给未使用的引脚加 No-Connect（非连接标识），让 DRC 不再报“引脚未连接”。items 用 {component_id, pin_id} 或 {designator, number}；all_unused=true 自动把当前页所有“没有网络的非无源引脚”全部标记。',
  schema: { items: z.array(z.object({ designator: z.string().optional(), component_id: z.string().optional(), number: z.union([z.string(), z.number()]).optional(), pin_id: z.string().optional(), no_connect: z.boolean().optional() })).optional(), all_unused: z.boolean().optional().describe('自动标记全部未用引脚（默认 false）'), page: z.string().optional() },
  async run(ctx, a) {
    let items = (a.items || []).slice();
    if (a.all_unused) {
      const list = await comps(ctx, { withPins: true, page: a.page });
      const nl = await ctx.transport.invoke(T.T_schNetlist, { type: 'JLCEDA', page: a.page });
      const used = new Set(); for (const n of nl.nets || []) for (const p of n.pins || []) used.add(`${p.designator}:${p.number}`);
      for (const c of list) { if (isFlag(c)) continue; for (const p of c.pins || []) { if (p.noConnect) continue; if (used.has(`${c.designator}:${p.number}`) || p.net) continue; const nm = String(p.name || ''); const isGndOrPower = /^(GND|VSS|AGND|VCC|VDD|VBUS|3V3|5V)/i.test(nm); if (isGndOrPower) continue; items.push({ component_id: c.id, pin_id: p.id, number: p.number, designator: c.designator }); } }
    }
    if (!items.length) return { ok: true, created: 0, tip: '没有需要标记的引脚（all_unused=true 可自动找）' };
    const need = [...new Set(items.filter((i) => !i.component_id).map((i) => i.designator).filter(Boolean))];
    const byDes = new Map(); if (need.length) for (const c of await comps(ctx, { designators: need, withPins: true, page: a.page })) byDes.set(c.designator.toUpperCase(), c);
    const mapped = []; const unresolved = [];
    for (const it of items) { const c = it.component_id ? { id: it.component_id } : byDes.get(String(it.designator).toUpperCase()); if (!c) { unresolved.push(it); continue; } const pin = (!it.pin_id && it.number !== undefined && c.pins) ? resolvePin(c, it.number) : null; mapped.push({ componentId: c.id, pinId: it.pin_id || pin?.id, number: it.number, noConnect: it.no_connect !== false }); }
    const r = await ctx.transport.invoke(T.T_schNoConnect, { items: mapped });
    ctx.hub.track('wiresDrawn', r.created || 0); ctx.hub.log('sch', `🚫 No-Connect ×${r.created || 0}`, { failed: r.failed });
    return { ok: !r.failed, created: r.created, failed: r.failed, results: r.results, unresolved, tip: r.failed ? '看 results[].error；可改用 pin_id' : 'sch_run_drc 复查' };
  },
});

