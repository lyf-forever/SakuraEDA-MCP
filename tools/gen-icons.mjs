// 生成 PWA 用 PNG 图标（复用 Raster）：粉色渐变圆角方块 + 樱花花瓣 + 闪电
import fs from 'node:fs';
import { Raster } from '../src/core/firmware/render/raster.js';
const out = process.argv[2] || 'src/web/shared/icon-192.png'; const S = 192; const r = new Raster(S, S, '#00000000');
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const corner = (a, b) => Math.hypot(Math.min(x, S - 1 - x) - Math.max(0, 44 - Math.min(x, S - 1 - x)), Math.min(y, S - 1 - y) - Math.max(0, 44 - Math.min(y, S - 1 - y))); const dx = Math.min(x, S - 1 - x), dy = Math.min(y, S - 1 - y); const inside = dx < 44 && dy < 44 ? Math.hypot(44 - dx, 44 - dy) < 44 : true; if (!inside) continue; const t = (x + y) / (2 * S); r.fill(x, y, 1, 1, `rgb(${Math.round(255 - 0 * t)},${Math.round(92 + (124 - 92) * t)},${Math.round(154 + (255 - 154) * t)})`); }
const petal = (cx, cy, rad) => { for (let a = 0; a < 8; a++) { const th = (Math.PI / 4) * a + Math.PI / 8; const px = cx + Math.cos(th) * rad, py = cy + Math.sin(th) * rad; r.circle(Math.round(px), Math.round(py), rad * 0.42, '#ffc9d9'); } r.circle(cx, cy, rad * 0.28, '#fff6a8'); };
petal(S / 2, S / 2, 54);
// 闪电
const pts = [[112, 70], [78, 106], [98, 106], [90, 134], [124, 98], [104, 98]];
for (let i = 0; i < pts.length - 1; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]; for (let t = 0; t <= 1; t += 0.01) r.circle(Math.round(x1 + (x2 - x1) * t), Math.round(y1 + (y2 - y1) * t), 4, '#ffd34d'); }
fs.writeFileSync(out, r.toPng()); console.log('wrote', out);
