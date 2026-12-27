// ⚡ 电小樱 · 智能布局规划器（Auto-Placement Planner）
// 思路（可解释、可复现）：
//   1. 识别器件角色（连接器/IC/电阻/电容/晶振/按键/LED/电源件/安装孔）并估算封装尺寸
//   2. 用“网络亲和度”把器件聚成模块（去耦电容→IC、晶振→MCU、上拉→总线……）
//   3. 模块级摆放（多种候选排布里选半周长线长 HPWL 最小的）
//   4. 模块内精细摆放（IC 居中、去耦贴电源脚、晶振靠近、连接器靠边、LED/按键靠边）
//   5. 重叠消解 + 旋转优化 + 指标计算
// 输出的是“建议位置 + 理由”，真正写入 PCB 由 pcb_auto_place 执行（先出效果图给人/AI 审）。
import { classifyByDesignator } from '../knowledge/pinouts.js';
import { classifyNet } from '../knowledge/rules.js';
import { rng, clamp } from '../util.js';

const FOOTPRINT_SIZES = [ // [regex, wMm, hMm]
  [/0201/, 0.6, 0.3], [/0402/, 1.0, 0.5], [/0603/, 1.6, 0.8], [/0805/, 2.0, 1.25], [/1206/, 3.2, 1.6], [/1210/, 3.2, 2.5], [/2010/, 5.0, 2.5], [/2512/, 6.4, 3.2],
  [/SOT-?23-?6|SOT23-6|TSOT-?23-?6/, 2.9, 1.6], [/SOT-?23-?5|SOT23-5/, 2.9, 1.6], [/SOT-?23$|SOT23$/i, 2.9, 1.3], [/SOT-?89/, 4.5, 2.5], [/SOT-?223/, 6.5, 3.5], [/SOT-?143|SOT-?343/, 2.9, 1.3], [/TO-?252|DPAK/i, 10, 9], [/TO-?263|D2PAK/i, 10, 15],
  [/SOIC-?8|SOP-?8$|SOP8/, 3.9, 4.9], [/SOP-?16|SOIC-?16/, 10.0, 4.0], [/SOP-?10/, 5.0, 4.0], [/MSOP-?8|TSSOP-?8/, 3.0, 3.0], [/TSSOP-?14/, 5.0, 4.4], [/TSSOP-?16/, 5.0, 6.4], [/TSSOP-?20/, 6.5, 6.4], [/TSSOP-?28/, 9.7, 6.4], [/SSOP-?28/, 10.2, 5.3], [/SSOP-?16/, 6.2, 5.3], [/MSOP-?10/, 3.0, 3.0],
  [/LQFP-?32|QFP-?32/, 7, 7], [/LQFP-?48|QFP-?48/, 7, 7], [/LQFP-?64|QFP-?64/, 10, 10], [/LQFP-?100|QFP-?100/, 14, 14], [/LQFP-?144|QFP-?144/, 20, 20], [/QFN-?16/, 3, 3], [/QFN-?20/, 4, 4], [/QFN-?24/, 4, 4], [/QFN-?28/, 5, 5], [/QFN-?32/, 5, 5], [/QFN-?48/, 7, 7], [/QFN-?64/, 9, 9], [/DFN-?8/, 2, 2],
  [/USB-?C|TYPE-?C/i, 9.0, 7.4], [/USB-?A|USB-A/i, 12.0, 13.0], [/USB-?MICRO|MICRO-?USB/i, 8.8, 7.2], [/USB-?MINI/i, 9.0, 7.8],
  [/HDR|HEADER|PIN-?HEADER|1X\d+|2\.54/, 2.54, 2.54], [/XH-?2\.54|XH/, 7.5, 4.0], [/PH-?2\.0/, 4.0, 3.0],
  [/ESP32|WROOM/i, 18, 20], [/MOUNT|HOLE|MH\d/i, 5.6, 5.6], [/HDR-?1X(\d+)/i, 10.2, 2.54],
  [/SW-?3X4|3X4X2|3\*4/, 3.5, 3.0], [/SW-?3X6|3X6/, 4.5, 3.5], [/SW-?6X6|6X6/, 6.0, 6.0], [/KEY/, 4.0, 3.0],
  [/XTAL|CRYSTAL|5032/, 5.0, 3.2], [/3225/, 3.2, 2.5], [/3215/, 3.2, 1.5], [/HC-?49|HC49/i, 11.5, 4.5],
  [/SOD-?123/, 2.7, 1.6], [/SOD-?323/, 1.7, 1.3], [/SMA/, 4.3, 2.6], [/SMB/, 4.6, 3.6], [/SMC/, 7.9, 6.0], [/MELF/, 5.0, 2.0],
  [/LED-?0603|0603/, 1.6, 0.8], [/LED-?0805/, 2.0, 1.25], [/LED-?1206/, 3.2, 1.6],
  [/SD-?CARD|TF-?CARD|MICRO-?SD/i, 14, 15], [/SIM/i, 15, 17], [/RJ45|LAN/i, 16, 21], [/DC-?005|DC-?JACK|DC-?POWER/i, 9, 11],
  [/IND-?CD\d+|CD\d{2,3}|POWER-?INDUCTOR|INDDRR/i, 12, 12], [/2520|4520|5020|6D\d+|SPM/i, 6.0, 6.0],
  [/SOT-?235|SOT-?353/, 2.0, 1.25], [/SOD-?523|DFN-?2|SOD-?923/, 1.0, 0.6],
];

/** 估算封装尺寸（mm） */
export function estimateFootprint(name, pads) {
  if (Array.isArray(pads) && pads.length >= 2) {
    const xs = pads.map((p) => p.dxMm ?? p.xMm ?? p.x), ys = pads.map((p) => p.dyMm ?? p.yMm ?? p.y);
    if (xs.every(Number.isFinite) && ys.every(Number.isFinite)) {
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      const pw = Math.max(0.5, ...(pads.map((p) => (p.wMm ?? p.widthMm ?? (p.pad?.width ? p.pad.width / 39.37 : 0.5)))));
      const ph = Math.max(0.5, ...(pads.map((p) => (p.hMm ?? p.heightMm ?? (p.pad?.height ? p.pad.height / 39.37 : 0.5)))));
      if (w > 0.2 || h > 0.2) { const byPads = { wMm: w + pw + 0.3, hMm: h + ph + 0.3 }; const byName = nameSize(name); if (byName) return { wMm: Math.max(byPads.wMm, byName.wMm), hMm: Math.max(byPads.hMm, byName.hMm), source: 'pads+name' }; return { ...byPads, source: 'pads' }; }
    }
  }
  return nameSize(name) || { wMm: 3, hMm: 3, source: 'default' };
}
function nameSize(name) { const s = String(name || '').toUpperCase(); for (const [re, w, h] of FOOTPRINT_SIZES) if (re.test(s)) return { wMm: w, hMm: h, source: 'name' }; return null; }

const ROLE = (type) => ({ connector: 'connector', ic: 'ic', mcu: 'ic', usb_uart: 'ic', interface: 'ic', sensor: 'ic', opamp: 'ic', display: 'connector', resistor: 'passive', capacitor: 'passive', inductor: 'power', diode: 'passive', led: 'edge', transistor: 'passive', crystal: 'crystal', switch: 'edge', fuse: 'power', ferrite: 'passive', testpoint: 'edge', relay: 'power', motor: 'power', buzzer: 'edge', battery: 'power', antenna: 'edge', esd: 'passive', ldo: 'power', buck: 'power', mounting_hole: 'hole' }[type] || 'passive');

function prepare(components, constraints) {
  return components.map((c) => {
    const type = c.type || c.role || classifyByDesignator(c.designator);
    const size = c.wMm && c.hMm ? { wMm: c.wMm, hMm: c.hMm, source: 'given' } : estimateFootprint(c.footprint || c.footprintName || c.package, c.pads);
    const role = constraints.forceRole?.[c.designator] || ROLE(type);
    const isHole = /^(H|MH|MP|HOLE)\d*$/i.test(c.designator) || /MOUNT|HOLE/i.test(c.footprint || '');
    return { ...c, type, role: isHole ? 'hole' : role, wMm: size.wMm, hMm: size.hMm, sizeSource: size.source, area: size.wMm * size.hMm, x: null, y: null, rotation: 0, layer: c.layer === 2 ? 2 : 1, locked: false, reason: '' };
  });
}

/** 构建亲和度矩阵 */
function affinity(comps, netIndex) {
  const idx = new Map(comps.map((c, i) => [c.designator, i]));
  const W = Array.from({ length: comps.length }, () => new Float64Array(comps.length));
  for (const [netName, pins] of netIndex) {
    const info = classifyNet(netName);
    const deg = pins.length;
    let w = 1 / (1 + Math.max(0, deg - 2) * 0.5);
    if (info.role === 'ground') w = 0.15; else if (info.role === 'power') w = 0.3; else if (info.role === 'clock') w = 3; else if (info.differential) w = 1.2; else if (info.role === 'i2c' || info.role === 'spi' || info.role === 'uart') w = 0.8;
    for (let a = 0; a < pins.length; a++) for (let b = a + 1; b < pins.length; b++) {
      const i = idx.get(pins[a].designator), j = idx.get(pins[b].designator);
      if (i === undefined || j === undefined) continue;
      const ci = comps[i], cj = comps[j];
      let ww = w;
      // 去耦电容与 IC 同电源网络：强绑定
      if ((ci.type === 'capacitor' && cj.type !== 'capacitor') || (cj.type === 'capacitor' && ci.type !== 'capacitor')) ww = Math.max(ww, info.role === 'power' || info.role === 'ground' ? 0.6 : 0.5);
      if (ci.type === 'crystal' || cj.type === 'crystal') ww = Math.max(ww, 3);
      if (ci.role === 'hole' || cj.role === 'hole') ww = 0;
      W[i][j] += ww; W[j][i] += ww;
    }
  }
  return { W, idx };
}

/** 聚类：亲和度 ≥ 阈值的连通分量 → 模块；小模块并入最亲和的大模块 */
function cluster(comps, W, idx, { threshold = 0.5, maxModules = 7 } = {}) {
  const n = comps.length; const compId = new Int32Array(n).fill(-1);
  const adj = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (W[i][j] >= threshold) { adj[i].push(j); adj[j].push(i); }
  let id = 0;
  for (let i = 0; i < n; i++) if (compId[i] < 0 && comps[i].role !== 'hole') { const st = [i]; compId[i] = id; while (st.length) { const k = st.pop(); for (const j of adj[k]) if (compId[j] < 0) { compId[j] = id; st.push(j); } } id++; }
  let groups = Array.from({ length: id }, (_, k) => comps.map((_, i) => i).filter((i) => compId[i] === k));
  // 孤立的小模块（<=1 个成员）并入连接最强的大模块
  const big = groups.filter((g) => g.length >= 2);
  for (const g of groups.filter((g) => g.length <= 1)) {
    let best = null, bestW = 0.08;
    for (const b of big) { let s = 0; for (const i of g) for (const j of b) s += W[i][j]; if (s > bestW) { bestW = s; best = b; } }
    if (best) { best.push(...g); g.length = 0; }
  }
  groups = groups.filter((g) => g.length > 0);
  // 模块太多时，按大小排序，把小模块合并到亲和度最高的大模块
  groups.sort((a, b) => b.length - a.length);
  while (groups.length > maxModules) {
    const small = groups.pop();
    let best = groups[0], bestW = -1;
    for (const b of groups) { let s = 0; for (const i of small) for (const j of b) s += W[i][j]; if (s > bestW) { bestW = s; best = b; } }
    best.push(...small);
  }
  return groups;
}

function bboxOf(c, x = c.x, y = c.y, rotation = c.rotation) {
  const rot = ((rotation % 180) + 180) % 180 === 90; const w = rot ? c.hMm : c.wMm, h = rot ? c.wMm : c.hMm;
  return { x1: x - w / 2, y1: y - h / 2, x2: x + w / 2, y2: y + h / 2, w, h };
}
const overlap = (a, b, m = 0) => a.x1 < b.x2 + m && b.x1 < a.x2 + m && a.y1 < b.y2 + m && b.y1 < a.y2 + m;

/** 主入口 */
export function planLayout(input) {
  const comps = prepare(input.components || [], input.constraints || {});
  const board = { wMm: input.board?.wMm || 60, hMm: input.board?.hMm || 40, marginMm: input.board?.marginMm ?? 2.0 };
  const C = input.constraints || {};
  const seed = input.seed ?? 7;
  const rand = rng(seed);
  const warnings = [];

  // 网络索引
  const netIndex = new Map();
  if (Array.isArray(input.nets)) for (const n of input.nets) if (n.name && n.pins?.length) netIndex.set(n.name, n.pins.map((p) => ({ designator: p.designator, number: String(p.number) })));
  for (const c of comps) if (c.pads) for (const p of c.pads) if (p.net) { if (!netIndex.has(p.net)) netIndex.set(p.net, []); if (!netIndex.get(p.net).some((q) => q.designator === c.designator && q.number === String(p.number))) netIndex.get(p.net).push({ designator: c.designator, number: String(p.number) }); }
  const { W } = affinity(comps, netIndex);

  // 固定/约束
  const byDes = new Map(comps.map((c) => [c.designator.toUpperCase(), c]));
  const fix = (des, x, y, rotation = 0, reason = '固定位置') => { const c = byDes.get(String(des).toUpperCase()); if (c) { c.x = x; c.y = y; c.rotation = rotation; c.locked = true; c.reason = reason; } };
  const holes = comps.filter((c) => c.role === 'hole');
  const m = board.marginMm + 1.5;
  const hm = holes.length ? Math.max(m, ...holes.map((h) => Math.max(h.wMm || 3, h.hMm || 3) / 2 + 0.4)) : m;
  const corner = [[hm, hm], [board.wMm - hm, hm], [board.wMm - hm, board.hMm - hm], [hm, board.hMm - hm]];
  holes.forEach((h, i) => fix(h.designator, ...(corner[i % 4]), 0, '安装孔：板角'));
  for (const [des, p] of Object.entries(C.fixed || {})) fix(des, p.x ?? p.xMm ?? p.x_mm, p.y ?? p.yMm ?? p.y_mm, p.rotation || 0, '用户指定位置');

  const free = comps.filter((c) => !c.locked);
  const groups = cluster(comps, W, null, { threshold: C.threshold ?? 0.5, maxModules: C.maxModules ?? 7 });
  const modules = groups.map((g, k) => {
    const members = g.map((i) => comps[i]);
    const ic = members.filter((x) => x.role === 'ic' || x.role === 'power').sort((a, b) => b.area - a.area)[0] || members.sort((a, b) => b.area - a.area)[0];
    return { id: k, name: ic ? ic.designator : `M${k + 1}`, core: ic, members, x: null, y: null, wMm: 0, hMm: 0 };
  });

  // 模块尺寸估算：主 IC + 并排次 IC + 电容环 + 下方阻容排
  for (const mod of modules) {
    const ms = mod.members; const ics = ms.filter((c) => c.role === 'ic' || c.role === 'power').sort((a, b) => b.area - a.area);
    const primary = ics[0] || ms.slice().sort((a, b) => b.area - a.area)[0]; const secondary = ics.slice(1);
    const rest = ms.filter((c) => c !== primary && !secondary.includes(c) && c.role !== 'connector' && c.role !== 'edge' && c.role !== 'hole' && c.type !== 'capacitor' && c.type !== 'crystal');
    const perRow = Math.max(3, Math.ceil(Math.sqrt(Math.max(1, rest.length) * 1.6))); const rows = Math.max(1, Math.ceil(rest.length / perRow));
    mod.wMm = Math.max(primary.wMm + 4 + secondary.reduce((a, c) => a + c.wMm + 2.5, 0) + (ms.some((c) => c.type === 'crystal') ? 6 : 0), perRow * 2.6 + 2);
    mod.hMm = Math.max(...ics.map((c) => c.hMm + 3), 4) + rows * 2.6 + 3;
  }

  // 模块间亲和度
  const modW = modules.map(() => modules.map(() => 0));
  modules.forEach((ma, ia) => ma.members.forEach((ca) => modules.forEach((mb, ib) => { if (ib <= ia) return; const i = comps.indexOf(ca); for (const cb of mb.members) modW[ia][ib] += W[i][comps.indexOf(cb)]; })));

  // 连接器边约束
  const connectors = free.filter((c) => c.role === 'connector');
  const edgeFor = {};
  const edges = ['left', 'right', 'top', 'bottom'];
  (C.edges ? Object.entries(C.edges) : []).forEach(([d, e]) => (edgeFor[d.toUpperCase()] = e));
  connectors.forEach((c, i) => { if (!edgeFor[c.designator.toUpperCase()]) edgeFor[c.designator.toUpperCase()] = edges[i % 4]; });

  // 候选模块排布：货架式 + 随机重启，选 HPWL 最小
  const inner = { x1: board.marginMm, y1: board.marginMm, x2: board.wMm - board.marginMm, y2: board.hMm - board.marginMm };
  let best = null;
  const tries = C.tries || 24;
  for (let t = 0; t < tries; t++) {
    const order = modules.map((_, i) => i);
    if (t > 0) for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    // 货架摆放：从左侧开始，行满换行
    const shelf = { x: inner.x1, y: inner.y1, rowH: 0 };
    const placed = [];
    for (const k of order) {
      const mod = modules[k];
      if (shelf.x + mod.wMm > inner.x2 && shelf.x > inner.x1) { shelf.x = inner.x1; shelf.y += shelf.rowH + 1; shelf.rowH = 0; }
      mod.x = shelf.x + mod.wMm / 2; mod.y = shelf.y + mod.hMm / 2; shelf.x += mod.wMm + 1; shelf.rowH = Math.max(shelf.rowH, mod.hMm); placed.push(mod);
    }
    // 整体居中
    const xs = placed.map((p) => p.x), ys = placed.map((p) => p.y);
    const dx = (inner.x1 + inner.x2) / 2 - (Math.min(...xs) + Math.max(...xs)) / 2 + (t === 0 ? 0 : (rand() - 0.5) * 2), dy = (inner.y1 + inner.y2) / 2 - (Math.min(...ys) + Math.max(...ys)) / 2 + (t === 0 ? 0 : (rand() - 0.5) * 2);
    for (const p of placed) { p.x = clamp(p.x + dx, inner.x1 + p.wMm / 2, inner.x2 - p.wMm / 2); p.y = clamp(p.y + dy, inner.y1 + p.hMm / 2, inner.y2 - p.hMm / 2); }
    // 代价：模块间亲和 × 距离 + 到中心距离
    let cost = 0;
    for (let a = 0; a < modules.length; a++) for (let b = a + 1; b < modules.length; b++) cost += modW[a][b] * Math.hypot(modules[a].x - modules[b].x, modules[a].y - modules[b].y);
    cost += modules.reduce((s, md) => s + (Math.hypot(md.x - board.wMm / 2, md.y - board.hMm / 2) * 0.02), 0);
    if (!best || cost < best.cost) best = { cost, pos: modules.map((md) => ({ x: md.x, y: md.y })) };
  }
  modules.forEach((md, i) => { md.x = best.pos[i].x; md.y = best.pos[i].y; });

  // 模块内摆放
  const edgeOffset = (c) => Math.min(c.wMm, c.hMm) / 2 + board.marginMm + 0.4;
  const netsCache = new Map();
  const netsOf = (des) => { if (!netsCache.has(des)) { const s = new Set(); for (const [n, pins] of netIndex) if (pins.some((p) => p.designator === des)) s.add(n); netsCache.set(des, s); } return netsCache.get(des); };
  const ringCaps = (caps, ic) => { const n = caps.length; if (!n) return; const hw = ic.wMm / 2 + 1.5, hh = ic.hMm / 2 + 1.5; const per = 2 * (2 * hw + 2 * hh); caps.forEach((c, i) => { let d = ((i + 0.5) / n) * per; let x, y, rot; if (d < 2 * hw) { x = -hw + d; y = hh; rot = 0; } else if ((d -= 2 * hw) < 2 * hh) { x = hw; y = hh - d; rot = 90; } else if ((d -= 2 * hh) < 2 * hw) { x = hw - d; y = -hh; rot = 0; } else { d -= 2 * hw; x = -hw; y = -hh + d; rot = 90; } c.x = ic.x + x; c.y = ic.y + y; c.rotation = rot; c.reason = `去耦/滤波电容贴近 ${ic.designator} 电源脚`; }); };
  for (const mod of modules) {
    const ms = mod.members.filter((c) => !c.locked);
    const ics = ms.filter((c) => c.role === 'ic' || c.role === 'power').sort((a, b) => b.area - a.area);
    const core = ics[0] || ms.slice().sort((a, b) => b.area - a.area)[0];
    if (core) { core.x = mod.x; core.y = mod.y; core.reason = `${mod.name} 模块核心，居中`; }
    const secondary = ics.slice(1);
    secondary.forEach((c, i) => { c.x = core.x - core.wMm / 2 - 2.5 - c.wMm / 2; c.y = core.y + (i - (secondary.length - 1) / 2) * (c.hMm + 2.5); c.reason = `与 ${core.designator} 同模块并排，缩短互连`; });
    const others = ms.filter((c) => c !== core && !secondary.includes(c));
    const caps = others.filter((c) => c.type === 'capacitor');
    const xtal = others.filter((c) => c.type === 'crystal');
    const conns = others.filter((c) => c.role === 'connector');
    const edgey = others.filter((c) => c.role === 'edge');
    const rest = others.filter((c) => !caps.includes(c) && !xtal.includes(c) && !conns.includes(c) && !edgey.includes(c));
    // 电容按共享网络归属到最相关的 IC，环绕放置
    const allIcs = [core, ...secondary].filter(Boolean);
    const assigned = allIcs.map(() => []);
    for (const c of caps) { const cn = netsOf(c.designator); let bi = 0, bs = -1; allIcs.forEach((ic, i) => { let s = 0; for (const n of cn) if (netsOf(ic.designator).has(n)) s++; if (s > bs) { bs = s; bi = i; } }); assigned[bi].push(c); }
    allIcs.forEach((ic, i) => ringCaps(assigned[i], ic));
    // 晶振：主 IC 右侧 3mm
    xtal.forEach((c, i) => { c.x = core.x + core.wMm / 2 + 3.2; c.y = core.y - core.hMm / 2 + 1.5 + i * 3; c.reason = `晶振紧靠 ${core.designator}，下方禁走线`; });
    // 其余阻容：主 IC 下方成排
    const pitchX = Math.max(2.4, ...rest.map((c) => Math.max(c.wMm, c.hMm) + 0.8));
    const perRow = Math.max(3, Math.ceil(Math.sqrt(Math.max(1, rest.length) * 1.6)));
    rest.forEach((c, i) => { const col = i % perRow, row = Math.floor(i / perRow); c.x = core.x - ((perRow - 1) * pitchX) / 2 + col * pitchX; c.y = core.y - core.hMm / 2 - 2.0 - row * pitchX; c.reason = `围绕 ${core.designator} 排列，缩短连线`; });
    // 连接器：板边（按亲和模块最近的边或指定）
    conns.forEach((c) => {
      const e = edgeFor[c.designator.toUpperCase()] || 'left';
      const o = edgeOffset(c);
      if (e === 'left') { c.x = o; c.y = clamp(mod.y, o, board.hMm - o); c.rotation = 270; } else if (e === 'right') { c.x = board.wMm - o; c.y = clamp(mod.y, o, board.hMm - o); c.rotation = 90; } else if (e === 'top') { c.x = clamp(mod.x, o, board.wMm - o); c.y = board.hMm - o; c.rotation = 0; } else { c.x = clamp(mod.x, o, board.wMm - o); c.y = o; c.rotation = 180; }
      c.reason = `连接器放${{ left: '左', right: '右', top: '上', bottom: '下' }[e]}边，靠近 ${mod.name} 模块`;
    });
    // LED/按键/测试点：板边可见
    edgey.forEach((c, i) => { const o = edgeOffset(c); c.x = clamp(mod.x + i * 3, o, board.wMm - o); c.y = o; c.reason = `${{ led: 'LED', switch: '按键', testpoint: '测试点', buzzer: '蜂鸣器' }[c.type] || '指示/操作器件'}靠板边，方便观察/操作`; });
  }
  // 未归模块（安装孔等）兜底 + 全部夹到板内
  for (const c of comps) if (c.x === null) { c.x = board.wMm / 2; c.y = board.marginMm + c.hMm / 2 + 0.5; c.reason = c.reason || '默认位置'; }
  const clampIn = (c) => { if (c.locked) return; const m0 = board.marginMm * 0.6; c.x = clamp(c.x, m0 + c.wMm / 2, board.wMm - m0 - c.wMm / 2); c.y = clamp(c.y, m0 + c.hMm / 2, board.hMm - m0 - c.hMm / 2); };
  comps.forEach(clampIn);

  // 旋转优化：两端器件朝向主连接对象
  const partner = (c) => { const i = comps.indexOf(c); let bj = -1, bw = 0.05; for (let j = 0; j < comps.length; j++) if (j !== i && W[i][j] > bw) { bw = W[i][j]; bj = j; } return bj >= 0 ? comps[bj] : null; };
  for (const c of comps) { if (c.locked || c.role !== 'passive' || c.type === 'capacitor' || !c.pads || c.pads.length !== 2) continue; const p = partner(c); if (!p) continue; const dx = p.x - c.x, dy = p.y - c.y; if (Math.hypot(dx, dy) > 25) continue; c.rotation = Math.abs(dy) > Math.abs(dx) ? 90 : 0; }

  // 重叠消解 + 禁布区 + 板内约束
  const keepouts = (C.keepouts || []).concat(C.edgeKeepoutMm ? [] : []);
  resolveOverlaps(comps, board, keepouts, 400);
  comps.forEach(clampIn);
  resolveOverlaps(comps, board, keepouts, 400);
  comps.forEach(clampIn);
  resolveOverlaps(comps, board, keepouts, 400);
  comps.forEach(clampIn);
  resolveOverlaps(comps, board, keepouts, 400);
  comps.forEach(clampIn);

  // 指标
  const metrics = computeMetrics(comps, netIndex, board);
  if (metrics.overlaps > 0) warnings.push(`仍有 ${metrics.overlaps} 处器件重叠，建议加大板框`);
  if (metrics.outside > 0) warnings.push(`${metrics.outside} 个器件超出板框`);
  const freeArea = board.wMm * board.hMm - comps.reduce((a, c) => a + c.area, 0);
  metrics.utilization = Number((1 - freeArea / (board.wMm * board.hMm)).toFixed(3));
  if (metrics.utilization > 0.6) warnings.push(`器件面积占比 ${(metrics.utilization * 100).toFixed(0)}%，布线空间紧张（建议 <50%）`);
  metrics.routability = Number(clamp(1 - metrics.utilization / 0.7, 0, 1).toFixed(2));

  return {
    ok: true, seed, board, modules: modules.map((md) => ({ id: md.id, name: md.name, members: md.members.map((c) => c.designator), center: { xMm: r1(md.x), yMm: r1(md.y) } })),
    placements: comps.map((c) => ({ designator: c.designator, xMm: r2(c.x), yMm: r2(c.y), rotation: c.rotation, layer: c.layer, wMm: r2(c.wMm), hMm: r2(c.hMm), role: c.role, locked: c.locked, reason: c.reason })),
    metrics, warnings, netIndex: [...netIndex.keys()],
  };
}

function resolveOverlaps(comps, board, keepouts, iters) {
  const margin = board.marginMm * 0.6, clr = 0.8; // 0.8mm：真实 EDA 的默认间距规则是 0.4mm，留 2 倍余量避免焊盘被封死
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let i = 0; i < comps.length; i++) {
      const a = comps[i];
      for (let j = i + 1; j < comps.length; j++) {
        const b = comps[j];
        const ba = bboxOf(a), bb = bboxOf(b);
        if (!overlap(ba, bb, clr)) continue;
        moved = true;
        const px = Math.min(ba.x2 + clr - bb.x1, bb.x2 + clr - ba.x1), py = Math.min(ba.y2 + clr - bb.y1, bb.y2 + clr - ba.y1);
        const total = a.area + b.area; const fa = b.locked ? 1 : a.locked ? 0 : b.area / total, fb = 1 - fa;
        const dirx = (a.x <= b.x ? -1 : 1), diry = (a.y <= b.y ? -1 : 1);
        if (px < py) { a.x += dirx * px * fa; b.x -= dirx * px * fb; } else { a.y += diry * py * fa; b.y -= diry * py * fb; a.x += dirx * 0.15 * fa; b.x -= dirx * 0.15 * fb; }
        // 连接器/板边器件只沿板边滑动
        for (const c of [a, b]) { if (c.locked) continue; c.x = clamp(c.x, margin + c.wMm / 2, board.wMm - margin - c.wMm / 2); c.y = clamp(c.y, margin + c.hMm / 2, board.hMm - margin - c.hMm / 2); }
      }
      // 禁布区：推出
      for (const k of keepouts) { const ba = bboxOf(a); const kb = { x1: k.x, y1: k.y, x2: k.x + (k.wMm || k.w), y2: k.y + (k.hMm || k.h) }; if (overlap(ba, kb, 0.2)) { const push = [kb.x2 + a.wMm / 2 - a.x, kb.x1 - a.wMm / 2 - a.x, kb.y2 + a.hMm / 2 - a.y, kb.y1 - a.hMm / 2 - a.y]; const best = push.reduce((m, v) => (Math.abs(v) < Math.abs(m) ? v : m)); const idxMin = push.indexOf(best); if (idxMin < 2) a.x += best; else a.y += best; moved = true; } }
    }
    if (!moved) break;
  }
}

function computeMetrics(comps, netIndex, board) {
  const byDes = new Map(comps.map((c) => [c.designator, c]));
  let hpwl = 0, maxLen = 0, nets = 0;
  for (const pins of netIndex.values()) {
    const pts = pins.map((p) => byDes.get(p.designator)).filter(Boolean); if (pts.length < 2) continue; nets++;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); const len = Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
    hpwl += len; maxLen = Math.max(maxLen, len);
  }
  let overlaps = 0, outside = 0;
  for (let i = 0; i < comps.length; i++) { const a = bboxOf(comps[i]); if (a.x1 < 0 || a.y1 < 0 || a.x2 > board.wMm || a.y2 > board.hMm) outside++; for (let j = i + 1; j < comps.length; j++) if (overlap(a, bboxOf(comps[j]), 0.1)) overlaps++; }
  return { hpwlMm: r1(hpwl), avgNetLenMm: nets ? r1(hpwl / nets) : 0, maxNetLenMm: r1(maxLen), nets, overlaps, outside };
}
const r1 = (v) => Math.round(v * 10) / 10; const r2 = (v) => Math.round(v * 100) / 100;

/** 由真实 PCB 数据（pcb_get_components）生成规划器输入 */
export function fromPcbComponents(components, { wMm, hMm, marginMm } = {}) {
  const comps = components.map((c) => ({ designator: c.designator, footprint: c.footprint, pads: (c.pads || []).map((p) => ({ number: p.number, net: p.net, dxMm: (p.x - c.x) / 39.37, dyMm: (p.y - c.y) / 39.37, wMm: p.pad?.width ? p.pad.width / 39.37 : undefined, hMm: p.pad?.height ? p.pad.height / 39.37 : undefined })), layer: c.layer }));
  const nets = new Map();
  for (const c of components) for (const p of c.pads || []) if (p.net) { if (!nets.has(p.net)) nets.set(p.net, []); nets.get(p.net).push({ designator: c.designator, number: p.number }); }
  return { components: comps, nets: [...nets].map(([name, pins]) => ({ name, pins })), board: { wMm, hMm, marginMm } };
}
