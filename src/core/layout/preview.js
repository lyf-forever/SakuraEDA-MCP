// ⚡ 电小樱 · 布局效果图渲染（PNG + SVG）
// 把 planLayout() 的结果画成“预期布局效果图”：板框、器件（按角色着色 + 位号）、焊盘、飞线、禁布区、指标、图例。
import { Raster } from '../firmware/render/raster.js';
import { mmToMil } from '../util.js';

const ROLE_COLOR = { ic: '#a78bfa', power: '#fb923c', passive: '#93c5fd', crystal: '#fde68a', connector: '#f472b6', edge: '#86efac', hole: '#6b7280', esd: '#93c5fd' };
const ROLE_LABEL = { ic: 'IC', power: '电源', passive: '阻容', crystal: '晶振', connector: '连接器', edge: '指示/操作', hole: '安装孔' };
const ROLE_LABEL_EN = { ic: 'IC / Module core', power: 'Power', passive: 'R / C', crystal: 'Crystal', connector: 'Connector', edge: 'LED / Switch / TP', hole: 'Mounting hole' };
const ascii = (s) => String(s).replace(/·/g, 'x').replace(/器件/g, 'parts').replace(/预期布局效果图/g, 'EXPECTED LAYOUT PREVIEW').replace(/[^ -~]/g, '');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 渲染为 Raster（可 toPng） */
export function renderPlanRaster(plan, { width = 1280, title = '预期布局效果图', subtitle = '', dark = true } = {}) {
  title = /[一-鿿]/.test(title) ? 'EXPECTED LAYOUT PREVIEW' : ascii(title);
  subtitle = ascii(subtitle || `${board.wMm}x${board.hMm}mm`);
  const board = plan.board;
  const pad = 56, headerH = 86, legendW = 210;
  const innerW = width - pad * 2 - legendW, innerH = Math.round(width * 0.62) - headerH - pad;
  const s = Math.min(innerW / board.wMm, innerH / board.hMm);
  const H = Math.round(headerH + pad + board.hMm * s + (pad + 40));
  const W = width;
  const r = new Raster(W, H, dark ? '#140a1e' : '#fff7fb');
  // 标题
  r.text(pad, 26, 'SAKURA EDA', '#ff8fb8', 1);
  r.text(pad, 40, title, '#ffffff', 2);
  r.text(pad, 60, `${board.wMm}x${board.hMm}mm  ${plan.placements.length} parts  HPWL ${plan.metrics.hpwlMm}mm  ${ascii(subtitle)}`, dark ? '#c4b5fd' : '#7c3aed', 1);
  // 板子
  const ox = pad, oy = headerH + pad + (innerH - board.hMm * s) / 2;
  const X = (xmm) => Math.round(ox + xmm * s), Y = (ymm) => Math.round(oy + (board.hMm - ymm) * s);
  r.roundRect(X(0) - 6, Y(board.hMm) - 6, board.wMm * s + 12, board.hMm * s + 12, 10, '#3b1d4f');
  r.fill(X(0), Y(board.hMm), board.wMm * s, board.hMm * s, '#0b3d2e');
  // 网格 5mm
  for (let gx = 5; gx < board.wMm; gx += 5) for (let gy = 0; gy < board.hMm * s; gy += 6) r.set(X(gx), Y(board.hMm) + gy, [255, 255, 255, 18]);
  for (let gy = 5; gy < board.hMm; gy += 5) for (let gx = 0; gx < board.wMm * s; gx += 6) r.set(X(0) + gx, Y(gy), [255, 255, 255, 18]);
  // 禁布区
  for (const k of plan.constraints?.keepouts || []) { r.fill(X(k.x), Y(k.y + (k.hMm || k.h)), (k.wMm || k.w) * s, (k.hMm || k.h) * s, [239, 68, 68, 90]); r.rect(X(k.x), Y(k.y + (k.hMm || k.h)), (k.wMm || k.w) * s, (k.hMm || k.h) * s, '#f87171', 1); }
  // 飞线（HPWL 骨架）
  const byDes = new Map(plan.placements.map((p) => [p.designator, p]));
  for (const name of plan.netIndex || []) {
    const pins = (plan._netPins?.get(name)) || [];
    const pts = pins.map((p) => byDes.get(p.designator)).filter(Boolean); if (pts.length < 2) continue;
    const xs = pts.map((p) => p.xMm), ys = pts.map((p) => p.yMm);
    const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    for (const p of pts) { r.line(X(p.xMm), Y(p.yMm), X(x1), Y(p.yMm), '#fca5a5', 1); r.line(X(p.xMm), Y(p.yMm), X(x2), Y(p.yMm), '#fca5a5', 1); }
    r.line(X(x1), Y(y1), X(x2), Y(y1), '#fca5a5', 1); r.line(X(x1), Y(y2), X(x2), Y(y2), '#fca5a5', 1);
  }
  // 器件
  for (const p of plan.placements) {
    const col = ROLE_COLOR[p.role] || '#cbd5e1';
    const rot = p.rotation % 180 === 90; const w = (rot ? p.hMm : p.wMm) * s, h = (rot ? p.wMm : p.hMm) * s;
    const cx = X(p.xMm), cy = Y(p.yMm);
    if (p.role === 'hole') { r.circle(cx, cy, Math.max(3, (p.wMm / 2) * s), '#d1d5db'); r.circle(cx, cy, Math.max(2, (p.wMm / 2) * s * 0.55), '#140a1e'); continue; }
    r.roundRect(cx - w / 2, cy - h / 2, w, h, Math.min(3, h / 3), p.layer === 2 ? '#64748b' : col);
    r.rect(cx - w / 2, cy - h / 2, w, h, '#ffffff', 1);
    // 1 脚标记
    r.circle(cx - w / 2 + 2, cy + h / 2 - 2, 1.5, '#111827');
    const scale = Math.max(1, Math.min(2, Math.floor(w / (6 * String(p.designator).length + 4))));
    if (w > 14 && h > 8) r.text(cx, cy, p.designator, '#0f172a', 1, 'cc');
    else r.text(cx, cy - h / 2 - 2, p.designator, '#ffffff', 1, 'cb');
  }
  // 图例
  const lx = W - legendW - pad + 10; let ly = headerH + 10;
  r.text(lx, ly, 'LEGEND', '#ff8fb8', 1); ly += 16;
  for (const [role, label] of Object.entries(ROLE_LABEL_EN)) { if (!plan.placements.some((p) => p.role === role)) continue; r.fill(lx, ly, 10, 8, ROLE_COLOR[role]); r.text(lx + 16, ly + 1, label, dark ? '#e5e7eb' : '#111827', 1); ly += 14; }
  ly += 8; r.text(lx, ly, 'METRICS', '#ff8fb8', 1); ly += 16;
  const m = plan.metrics;
  for (const line of [`HPWL ${m.hpwlMm} mm`, `Avg net ${m.avgNetLenMm} mm`, `Util ${(m.utilization * 100).toFixed(0)} %`, `Overlaps ${m.overlaps}`, `Routability ${(m.routability * 100).toFixed(0)} %`]) { r.text(lx, ly, ascii(line), dark ? '#c4b5fd' : '#6d28d9', 1); ly += 14; }
  ly += 8; r.text(lx, ly, 'MODULES', '#ff8fb8', 1); ly += 16;
  for (const md of plan.modules || []) { r.text(lx, ly, `${md.name} (${md.members.length})`, dark ? '#e5e7eb' : '#111827', 1); ly += 14; if (ly > H - 60) break; }
  // 页脚
  r.text(pad, H - 28, 'GENERATED BY SAKURA EDA MCP - PREVIEW ONLY, NOT YET APPLIED', dark ? '#6b7280' : '#9ca3af', 1);
  return r;
}

export function renderPlanPng(plan, opts) { return renderPlanRaster(plan, opts).toPng(); }

/** 渲染为 SVG（网站/手机用，体积小可缩放） */
export function renderPlanSvg(plan, { title = '预期布局效果图', width = 960 } = {}) {
  const board = plan.board; const s = (width - 260) / board.wMm; const H = Math.round(board.hMm * s + 150);
  const X = (x) => (40 + x * s).toFixed(2), Y = (y) => (90 + (board.hMm - y) * s).toFixed(2);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" font-family="ui-sans-serif,system-ui,Segoe UI,PingFang SC,Microsoft YaHei,sans-serif">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a1024"/><stop offset="1" stop-color="#2b1b2e"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
<text x="40" y="34" fill="#ff8fb8" font-size="12" letter-spacing="2">SAKURA EDA</text>
<text x="40" y="60" fill="#fff" font-size="22" font-weight="700">${esc(title)}</text>
<text x="40" y="78" fill="#c4b5fd" font-size="12">${esc(`${board.wMm}×${board.hMm}mm · ${plan.placements.length} 器件 · HPWL ${plan.metrics.hpwlMm}mm · 利用率 ${(plan.metrics.utilization * 100).toFixed(0)}%`)}</text>
<rect x="${X(0) - 6}" y="${(+Y(board.hMm) - 6).toFixed(2)}" width="${(board.wMm * s + 12).toFixed(2)}" height="${(board.hMm * s + 12).toFixed(2)}" rx="10" fill="#3b1d4f"/>
<rect x="${X(0)}" y="${Y(board.hMm)}" width="${(board.wMm * s).toFixed(2)}" height="${(board.hMm * s).toFixed(2)}" fill="#0b3d2e"/>`;
  const byDes = new Map(plan.placements.map((p) => [p.designator, p]));
  for (const name of plan.netIndex || []) {
    const pins = plan._netPins?.get(name) || []; const pts = pins.map((p) => byDes.get(p.designator)).filter(Boolean); if (pts.length < 2) continue;
    const xs = pts.map((p) => p.xMm), ys = pts.map((p) => p.yMm); const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    for (const p of pts) out += `<line x1="${X(p.xMm)}" y1="${Y(p.yMm)}" x2="${X(x1)}" y2="${Y(p.yMm)}" stroke="#fca5a5" stroke-opacity=".35" stroke-width="1"/><line x1="${X(p.xMm)}" y1="${Y(p.yMm)}" x2="${X(x2)}" y2="${Y(p.yMm)}" stroke="#fca5a5" stroke-opacity=".35" stroke-width="1"/>`;
    out += `<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y1)}" stroke="#fca5a5" stroke-opacity=".35" stroke-width="1"/><line x1="${X(x1)}" y1="${Y(y2)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="#fca5a5" stroke-opacity=".35" stroke-width="1"/>`;
  }
  for (const p of plan.placements) {
    const col = p.layer === 2 ? '#64748b' : ROLE_COLOR[p.role] || '#cbd5e1';
    const rot = p.rotation % 180 === 90; const w = (rot ? p.hMm : p.wMm) * s, h = (rot ? p.wMm : p.hMm) * s; const cx = +X(p.xMm), cy = +Y(p.yMm);
    if (p.role === 'hole') { out += `<circle cx="${cx}" cy="${cy}" r="${Math.max(3, (p.wMm / 2) * s)}" fill="#d1d5db"/><circle cx="${cx}" cy="${cy}" r="${Math.max(2, (p.wMm / 2) * s * 0.55)}" fill="#140a1e"/>`; continue; }
    out += `<g><rect x="${(cx - w / 2).toFixed(2)}" y="${(cy - h / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${Math.min(3, h / 3).toFixed(2)}" fill="${col}" stroke="#fff" stroke-width="1"><title>${esc(`${p.designator} ${p.role} · ${p.reason || ''}`)}</title></rect>`;
    if (w > 14 && h > 8) out += `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-size="${Math.max(8, Math.min(12, w / (p.designator.length + 1))).toFixed(1)}" fill="#0f172a" font-weight="700">${esc(p.designator)}</text></g>`;
    else out += `</g><text x="${cx}" y="${(cy - h / 2 - 2).toFixed(2)}" text-anchor="middle" font-size="9" fill="#fff" font-weight="700">${esc(p.designator)}</text>`;
  }
  let ly = 110;
  out += `<text x="${width - 200}" y="${ly}" fill="#ff8fb8" font-size="12" letter-spacing="2">LEGEND</text>`; ly += 18;
  for (const [role, label] of Object.entries(ROLE_LABEL)) { if (!plan.placements.some((p) => p.role === role)) continue; out += `<rect x="${width - 200}" y="${ly - 8}" width="10" height="8" fill="${ROLE_COLOR[role]}"/><text x="${width - 184}" y="${ly}" fill="#e5e7eb" font-size="11">${label}</text>`; ly += 16; }
  ly += 10; out += `<text x="${width - 200}" y="${ly}" fill="#ff8fb8" font-size="12" letter-spacing="2">METRICS</text>`; ly += 18;
  const m = plan.metrics;
  for (const line of [`HPWL ${m.hpwlMm} mm`, `Avg net ${m.avgNetLenMm} mm`, `Utilization ${(m.utilization * 100).toFixed(0)} %`, `Overlaps ${m.overlaps}`, `Routability ${(m.routability * 100).toFixed(0)} %`]) { out += `<text x="${width - 200}" y="${ly}" fill="#c4b5fd" font-size="11">${line}</text>`; ly += 15; }
  ly += 10; out += `<text x="${width - 200}" y="${ly}" fill="#ff8fb8" font-size="12" letter-spacing="2">MODULES</text>`; ly += 18;
  for (const md of plan.modules || []) { out += `<text x="${width - 200}" y="${ly}" fill="#e5e7eb" font-size="11">${esc(md.name)} (${md.members.length})</text>`; ly += 15; if (ly > H - 50) break; }
  out += `<text x="40" y="${H - 24}" fill="#6b7280" font-size="10">GENERATED BY SAKURA EDA MCP · PREVIEW ONLY · NOT YET APPLIED</text></svg>`;
  return out;
}

/** 从 mil 坐标的真实 PCB 数据渲染“当前布局”图（与 plan 同样式） */
export function renderCurrentPcb(components, boardMil, opts = {}) {
  const wMm = boardMil.w / mmToMil(1), hMm = boardMil.h / mmToMil(1);
  const placements = components.map((c) => { const rot = c.rotation % 180 === 90; const fp = c.pads?.length ? null : null; return { designator: c.designator, xMm: (c.x - boardMil.x) / mmToMil(1), yMm: hMm - (c.y - boardMil.y) / mmToMil(1), rotation: c.rotation, layer: c.layer, wMm: fp?.wMm || 3, hMm: fp?.hMm || 3, role: 'ic', reason: '' }; });
  return { board: { wMm, hMm, marginMm: 1 }, placements, metrics: { hpwlMm: 0, avgNetLenMm: 0, utilization: 0, overlaps: 0, routability: 1 }, modules: [], netIndex: [] };
}
