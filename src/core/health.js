// ⚡ 电小樱 · 设计健康评分（规则引擎，可叠加 AI 评审）
// 维度：原理图完整性 30 / 布局 25 / 布线 25 / 可制造性 10 / 文档 10 → 0~100，等级 S/A/B/C/D
import { classifyByDesignator } from './knowledge/pinouts.js';
import { JLC_CAPABILITY } from './knowledge/rules.js';
import { planLayout } from './layout/planner.js';

export function designHealth(design = {}) {
  const dims = []; const findings = []; let total = 0;
  const add = (key, title, weight, score01, details, tips) => { const s = Math.max(0, Math.min(1, score01)); const pts = Math.round(s * weight); total += pts; dims.push({ key, title, weight, score: pts, ratio: Number(s.toFixed(2)), details, tips }); if (s < 0.6) findings.push({ severity: s < 0.3 ? 'error' : 'warn', title, detail: details, tip: tips?.[0] }); };

  // ── 原理图 ──
  const comps = design.components || []; const nets = design.nets || []; const schDrc = design.schDrc || null;
  {
    let s = 1; const details = []; const tips = [];
    const real = comps.filter((c) => c.type !== 'netflag' && c.type !== 'netport');
    if (!real.length) { s = 0; details.push('没有器件'); }
    if (schDrc && Array.isArray(schDrc.errors)) { const errs = schDrc.errors.filter((e) => e.severity !== 'warn').length; const warns = schDrc.errors.length - errs; if (errs) { s -= Math.min(0.6, errs * 0.1); details.push(`DRC 错误 ${errs} 项`); } if (warns) details.push(`DRC 警告 ${warns} 项`); }
    const icCount = real.filter((c) => classifyByDesignator(c.designator) === 'ic').length; const capCount = real.filter((c) => c.type === 'capacitor' || /^C/.test(c.designator)).length;
    if (icCount && capCount < icCount) { s -= 0.2; details.push(`IC ${icCount} 个但电容仅 ${capCount} 个，去耦可能不足`); tips.push('每个 IC 电源脚放一颗 100nF'); }
    const i2cNets = nets.filter((n) => /^(SDA|SCL)/i.test(n.name));
    const resistorPinsOnI2c = i2cNets.filter((n) => n.pins.some((p) => /^R/.test(p.designator)));
    if (i2cNets.length && resistorPinsOnI2c.length < i2cNets.length) { s -= 0.15; details.push('I2C 总线疑似缺少上拉电阻'); tips.push('SDA/SCL 各加 4.7k 上拉（calc_i2c_pullup）'); }
    const unconnected = real.filter((c) => !(c.pins?.length) || c.pins.every((p) => !p.net));
    if (unconnected.length) { s -= Math.min(0.3, unconnected.length * 0.1); details.push(`${unconnected.length} 个器件没有任何连接`); }
    const powerNet = nets.some((n) => /^(VCC|3V3|5V|VDD|VBUS)/i.test(n.name)); const gndNet = nets.some((n) => /^GND/i.test(n.name));
    if (real.length && (!powerNet || !gndNet)) { s -= 0.3; details.push('缺少电源或地网络'); tips.push('用 sch_place_netflag 放 VCC/GND 标识'); }
    add('schematic', '原理图完整性', 30, s, details, tips);
  }
  // ── 布局 ──
  let plan = null;
  {
    let s = 1; const details = []; const tips = [];
    const pcb = design.pcb; if (!pcb || !pcb.components?.length) { s = 0.2; details.push('PCB 还没有器件（未导入变更）'); tips.push('pcb_import_changes'); }
    else {
      const outline = pcb.outline; if (!outline) { s -= 0.4; details.push('没有板框'); tips.push('pcb_set_board_outline'); }
      const overlaps = pcb.overlaps ?? 0; if (overlaps) { s -= Math.min(0.6, overlaps * 0.1); details.push(`器件重叠 ${overlaps} 处`); tips.push('pcb_auto_place'); }
      const outside = pcb.outside ?? 0; if (outside) { s -= Math.min(0.5, outside * 0.15); details.push(`${outside} 个器件超出板框`); }
      if (outline) { const util = pcb.components.reduce((a, c) => a + (c.wMm || 4) * (c.hMm || 4), 0) / (outline.widthMil / 39.37 * outline.heightMil / 39.37); if (util > 0.6) { s -= 0.2; details.push(`器件面积占比 ${(util * 100).toFixed(0)}%，过于拥挤`); } }
      const connectors = pcb.components.filter((c) => classifyByDesignator(c.designator) === 'connector');
      const edgeConn = connectors.filter((c) => { if (!outline) return true; const m = 39.37 * 3; const x = (c.x - outline.xMin) / 39.37, y = (c.y - outline.yMin) / 39.37; const W = outline.widthMil / 39.37, H = outline.heightMil / 39.37; return Math.min(x, W - x, y, H - y) < 6; });
      if (connectors.length && edgeConn.length < connectors.length) { s -= 0.15; details.push(`${connectors.length - edgeConn.length} 个连接器离板边 >6mm`); tips.push('连接器靠板边（constraints.edges）'); }
    }
    add('layout', '布局质量', 25, s, details, tips);
  }
  // ── 布线 ──
  {
    let s = 1; const details = []; const tips = []; const pcb = design.pcb;
    if (pcb?.components?.length) {
      const routed = pcb.tracks?.lines || 0; const unrouted = pcb.unrouted; const netCount = pcb.nets?.length || design.nets?.length || 0;
      if (unrouted !== undefined && unrouted > 0) { s -= Math.min(0.8, unrouted / Math.max(1, netCount)); details.push(`未布线网络 ${unrouted}`); tips.push('pcb_auto_route'); }
      else if (!routed) { s -= 0.8; details.push('还没有走线'); tips.push('pcb_auto_route'); }
      if (pcb.drc && pcb.drc.count > 0) { s -= Math.min(0.8, pcb.drc.count * 0.1); details.push(`PCB DRC 违规 ${pcb.drc.count} 项`); }
      const minW = pcb.minTraceMil; if (minW !== undefined && minW < JLC_CAPABILITY.minTraceWidthMil) { s -= 0.2; details.push(`最小线宽 ${minW}mil < 工艺 ${JLC_CAPABILITY.minTraceWidthMil}mil`); }
      const vias = pcb.vias || 0; if (!vias && (pcb.tracks?.lines || 0) > 0 && (pcb.layers || 2) === 2 && netCount > 8) details.push('双面板无过孔：可能全走单层，注意交叉');
      if (!pcb.hasGndPour) { s -= 0.1; details.push('没有 GND 覆铜'); tips.push('pcb_copper_pour net=GND'); }
    } else { s = 0; details.push('未开始布线'); }
    add('routing', '布线质量', 25, s, details, tips);
  }
  // ── 可制造性 ──
  {
    let s = 1; const details = []; const tips = []; const pcb = design.pcb;
    if (pcb?.outline) { const w = pcb.outline.widthMil / 39.37, h = pcb.outline.heightMil / 39.37; if (w < JLC_CAPABILITY.minBoardMm || h < JLC_CAPABILITY.minBoardMm || w > JLC_CAPABILITY.maxBoardMm || h > JLC_CAPABILITY.maxBoardMm) { s -= 0.3; details.push(`板尺寸 ${w.toFixed(0)}×${h.toFixed(0)}mm 超出常规范围`); } }
    const holes = (pcb?.components || []).filter((c) => /^(H|MH|MP)/i.test(c.designator)); if (pcb?.components?.length && !holes.length) { s -= 0.15; details.push('没有安装孔'); }
    if (pcb?.silkText === 0) { s -= 0.2; details.push('没有丝印文本'); tips.push('pcb_silkscreen 加版本号/接口说明'); }
    add('manufacturing', '可制造性 (DFM)', 10, s, details, tips);
  }
  // ── 文档/BOM ──
  {
    let s = 1; const details = []; const tips = []; const bom = design.bom || [];
    if (bom.length) { const noLcsc = bom.filter((b) => !b.lcsc).length; if (noLcsc) { s -= Math.min(0.6, noLcsc * 0.2); details.push(`${noLcsc} 项 BOM 没有 C 编号`); tips.push('part_smart_select 选基础库器件'); } }
    else if (design.components?.length) { s -= 0.3; details.push('未导出 BOM'); }
    const tp = (design.components || []).filter((c) => /^TP/i.test(c.designator)).length; if (!tp) { s -= 0.1; details.push('没有测试点'); }
    add('documentation', '文档与 BOM', 10, s, details, tips);
  }
  const score = Math.max(0, Math.min(100, total));
  const grade = score >= 90 ? 'S' : score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  const emoji = { S: '🏆', A: '🥇', B: '👍', C: '🛠️', D: '🌱' }[grade];
  const vibe = { S: '完美得像樱花落在我手心！', A: '稳得很，离满分只差一点点～', B: '不错哦，再打磨几处就能起飞', C: '地基有了，继续加油鸭！', D: '刚发芽，电小樱陪你一步步长成大树 🌸' }[grade];
  return { ok: true, score, grade, emoji, vibe, dimensions: dims, findings, summary: `${emoji} 健康分 ${score}/100（${grade}级）：${vibe}`, recommendations: [...new Set(dims.flatMap((d) => d.tips || []))].slice(0, 8) };
}

/** 从 PCB 组件（mil）计算重叠/超板等布局指标（供 health 与 autofix 用） */
export function analyzePcbLayout(components, outline) {
  const box = (c) => { const rot = c.rotation % 180 === 90; const wMm = c.wMm || 3, hMm = c.hMm || 2; const w = (rot ? hMm : wMm) * 39.37, h = (rot ? wMm : hMm) * 39.37; return { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 }; };
  let overlaps = 0, outside = 0; const pairs = [];
  for (let i = 0; i < components.length; i++) { const a = box(components[i]); if (outline && (a.x1 < outline.xMin || a.y1 < outline.yMin || a.x2 > outline.xMax || a.y2 > outline.yMax)) outside++; for (let j = i + 1; j < components.length; j++) { if (components[i].layer !== components[j].layer) continue; const b = box(components[j]); if (a.x1 < b.x2 - 2 && b.x1 < a.x2 - 2 && a.y1 < b.y2 - 2 && b.y1 < a.y2 - 2) { overlaps++; pairs.push([components[i].designator, components[j].designator]); } } }
  return { overlaps, outside, pairs };
}

/** 由封装尺寸估算（mil→mm）补齐 wMm/hMm */
export function withSizes(components) { return components.map((c) => { if (c.wMm && c.hMm) return c; const fp = String(c.footprint || ''); const m = fp.match(/(0201|0402|0603|0805|1206|1210)/); const sz = { '0201': [0.6, 0.3], '0402': [1.0, 0.5], '0603': [1.6, 0.8], '0805': [2.0, 1.25], '1206': [3.2, 1.6], '1210': [3.2, 2.5] }[m?.[1]] || (/SOT-223/.test(fp) ? [6.5, 3.5] : /SOT-23/.test(fp) ? [2.9, 1.3] : /LQFP-?48|QFP-?48/.test(fp) ? [7, 7] : /SOP-?16/.test(fp) ? [10, 4] : /SOP-?8/.test(fp) ? [3.9, 4.9] : /USB/i.test(fp) ? [9, 7.4] : /ESP32|WROOM/i.test(fp) ? [18, 20] : /MOUNT|HOLE/i.test(fp) ? [5.6, 5.6] : /HDR/i.test(fp) ? [10.2, 2.54] : [4, 3]); return { ...c, wMm: sz[0], hMm: sz[1] }; }); }
