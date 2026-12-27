// ⚡ 电小樱 · 零依赖光栅渲染器（矩形/圆/线/点阵文字 → RGBA → PNG/GIF）
import { encodePng } from './png.js';

/** 5x7 点阵字体（ASCII 32~126），每字符 5 列，每列 7 位（低位在上） */
const FONT = {
  ' ': [0, 0, 0, 0, 0], '!': [0, 0, 0x5f, 0, 0], '"': [0, 0x07, 0, 0x07, 0], '#': [0x14, 0x7f, 0x14, 0x7f, 0x14], '$': [0x24, 0x2a, 0x7f, 0x2a, 0x12], '%': [0x23, 0x13, 0x08, 0x64, 0x62], '&': [0x36, 0x49, 0x55, 0x22, 0x50], "'": [0, 0x05, 0x03, 0, 0], '(': [0, 0x1c, 0x22, 0x41, 0], ')': [0, 0x41, 0x22, 0x1c, 0], '*': [0x14, 0x08, 0x3e, 0x08, 0x14], '+': [0x08, 0x08, 0x3e, 0x08, 0x08], ',': [0, 0x50, 0x30, 0, 0], '-': [0x08, 0x08, 0x08, 0x08, 0x08], '.': [0, 0x60, 0x60, 0, 0], '/': [0x20, 0x10, 0x08, 0x04, 0x02],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e], '1': [0, 0x42, 0x7f, 0x40, 0], '2': [0x42, 0x61, 0x51, 0x49, 0x46], '3': [0x21, 0x41, 0x45, 0x4b, 0x31], '4': [0x18, 0x14, 0x12, 0x7f, 0x10], '5': [0x27, 0x45, 0x45, 0x45, 0x39], '6': [0x3c, 0x4a, 0x49, 0x49, 0x30], '7': [0x01, 0x71, 0x09, 0x05, 0x03], '8': [0x36, 0x49, 0x49, 0x49, 0x36], '9': [0x06, 0x49, 0x49, 0x29, 0x1e], ':': [0, 0x36, 0x36, 0, 0], ';': [0, 0x56, 0x36, 0, 0], '<': [0x08, 0x14, 0x22, 0x41, 0], '=': [0x14, 0x14, 0x14, 0x14, 0x14], '>': [0, 0x41, 0x22, 0x14, 0x08], '?': [0x02, 0x01, 0x51, 0x09, 0x06], '@': [0x32, 0x49, 0x79, 0x41, 0x3e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e], B: [0x7f, 0x49, 0x49, 0x49, 0x36], C: [0x3e, 0x41, 0x41, 0x41, 0x22], D: [0x7f, 0x41, 0x41, 0x22, 0x1c], E: [0x7f, 0x49, 0x49, 0x49, 0x41], F: [0x7f, 0x09, 0x09, 0x09, 0x01], G: [0x3e, 0x41, 0x49, 0x49, 0x7a], H: [0x7f, 0x08, 0x08, 0x08, 0x7f], I: [0, 0x41, 0x7f, 0x41, 0], J: [0x20, 0x40, 0x41, 0x3f, 0x01], K: [0x7f, 0x08, 0x14, 0x22, 0x41], L: [0x7f, 0x40, 0x40, 0x40, 0x40], M: [0x7f, 0x02, 0x0c, 0x02, 0x7f], N: [0x7f, 0x04, 0x08, 0x10, 0x7f], O: [0x3e, 0x41, 0x41, 0x41, 0x3e], P: [0x7f, 0x09, 0x09, 0x09, 0x06], Q: [0x3e, 0x41, 0x51, 0x21, 0x5e], R: [0x7f, 0x09, 0x19, 0x29, 0x46], S: [0x46, 0x49, 0x49, 0x49, 0x31], T: [0x01, 0x01, 0x7f, 0x01, 0x01], U: [0x3f, 0x40, 0x40, 0x40, 0x3f], V: [0x1f, 0x20, 0x40, 0x20, 0x1f], W: [0x3f, 0x40, 0x38, 0x40, 0x3f], X: [0x63, 0x14, 0x08, 0x14, 0x63], Y: [0x07, 0x08, 0x70, 0x08, 0x07], Z: [0x61, 0x51, 0x49, 0x45, 0x43],
  '[': [0, 0x7f, 0x41, 0x41, 0], '\\': [0x02, 0x04, 0x08, 0x10, 0x20], ']': [0, 0x41, 0x41, 0x7f, 0], '^': [0x04, 0x02, 0x01, 0x02, 0x04], '_': [0x40, 0x40, 0x40, 0x40, 0x40], '`': [0, 0x01, 0x02, 0x04, 0], a: [0x20, 0x54, 0x54, 0x54, 0x78], b: [0x7f, 0x48, 0x44, 0x44, 0x38], c: [0x38, 0x44, 0x44, 0x44, 0x20], d: [0x38, 0x44, 0x44, 0x48, 0x7f], e: [0x38, 0x54, 0x54, 0x54, 0x18], f: [0x08, 0x7e, 0x09, 0x01, 0x02], g: [0x0c, 0x52, 0x52, 0x52, 0x5e], h: [0x7f, 0x08, 0x04, 0x04, 0x78], i: [0, 0x44, 0x7d, 0x40, 0], j: [0x20, 0x40, 0x44, 0x3d, 0], k: [0x7f, 0x10, 0x28, 0x44, 0], l: [0, 0x41, 0x7f, 0x40, 0], m: [0x7c, 0x04, 0x18, 0x04, 0x78], n: [0x7c, 0x08, 0x04, 0x04, 0x78], o: [0x38, 0x44, 0x44, 0x44, 0x38], p: [0x7c, 0x14, 0x14, 0x14, 0x08], q: [0x08, 0x14, 0x14, 0x18, 0x7c], r: [0x7c, 0x08, 0x04, 0x04, 0x08], s: [0x48, 0x54, 0x54, 0x54, 0x20], t: [0x04, 0x3f, 0x44, 0x40, 0x20], u: [0x3c, 0x40, 0x40, 0x38, 0x7c], v: [0x1c, 0x20, 0x40, 0x20, 0x1c], w: [0x3c, 0x40, 0x30, 0x40, 0x3c], x: [0x44, 0x28, 0x10, 0x28, 0x44], y: [0x0c, 0x50, 0x50, 0x50, 0x3c], z: [0x44, 0x64, 0x54, 0x4c, 0x44], '{': [0, 0x08, 0x36, 0x41, 0], '|': [0, 0, 0x7f, 0, 0], '}': [0, 0x41, 0x36, 0x08, 0], '~': [0x08, 0x04, 0x08, 0x10, 0x08],
};

export const hexToRgb = (hex) => { const h = String(hex || '#000000').replace('#', ''); const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0'); return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)]; };
export const rgba = (hex, a = 255) => { const [r, g, b] = hexToRgb(hex); return [r, g, b, a]; };
export const mix = (c1, c2, t) => [Math.round(c1[0] + (c2[0] - c1[0]) * t), Math.round(c1[1] + (c2[1] - c1[1]) * t), Math.round(c1[2] + (c2[2] - c1[2]) * t), 255];

export class Raster {
  constructor(w, h, bg = '#ffffff') {
    this.w = w; this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
    if (bg) this.clear(bg);
  }
  clear(color = '#ffffff') { const c = rgba(color); for (let i = 0; i < this.data.length; i += 4) { this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = c[3]; } }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const i = (y * this.w + x) * 4; const a = (c[3] ?? 255) / 255; if (a >= 1) { this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = 255; } else { this.data[i] = Math.round(this.data[i] * (1 - a) + c[0] * a); this.data[i + 1] = Math.round(this.data[i + 1] * (1 - a) + c[1] * a); this.data[i + 2] = Math.round(this.data[i + 2] * (1 - a) + c[2] * a); this.data[i + 3] = 255; } }
  fill(x, y, w, h, color) { const c = typeof color === 'string' ? rgba(color) : color; const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h)); for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c); }
  rect(x, y, w, h, color, width = 1) { const c = typeof color === 'string' ? rgba(color) : color; for (let i = 0; i < width; i++) { this.line(x, y, x + w, y, c); this.line(x, y + h, x + w, y + h, c); this.line(x, y, x, y + h, c); this.line(x + w, y, x + w, y + h, c); x += 1; y += 1; w -= 2; h -= 2; if (w < 0 || h < 0) break; } }
  roundRect(x, y, w, h, r, color) { const c = typeof color === 'string' ? rgba(color) : color; r = Math.min(r, w / 2, h / 2); for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { const dx = xx < r ? r - xx : xx > w - r ? xx - (w - r) : 0, dy = yy < r ? r - yy : yy > h - r ? yy - (h - r) : 0; if (dx * dx + dy * dy <= r * r) this.set(x + xx, y + yy, c); } }
  circle(cx, cy, r, color, fill = true, width = 1) { const c = typeof color === 'string' ? rgba(color) : color; const r2 = r * r, ri = (r - width) * (r - width); for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) { const d = xx * xx + yy * yy; if (d <= r2 && (fill || d >= ri)) this.set(cx + xx, cy + yy, c); } }
  /** 带alpha衰减的发光圆（用于 LED 效果） */
  glow(cx, cy, r, color, strength = 1) { const c = typeof color === 'string' ? rgba(color) : color; const r2 = r * r; for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) { const d = Math.sqrt(xx * xx + yy * yy); if (d <= r) { const a = Math.pow(1 - d / r, 2) * strength; this.set(cx + xx, cy + yy, [c[0], c[1], c[2], Math.round(a * 255)]); } } }
  line(x0, y0, x1, y1, color, width = 1) { const c = typeof color === 'string' ? rgba(color) : color; x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1); const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx - dy; const half = Math.floor(width / 2);
    for (;;) { if (width <= 1) this.set(x0, y0, c); else this.fill(x0 - half, y0 - half, width, width, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 > -dy) { err -= dy; x0 += sx; } if (e2 < dx) { err += dx; y0 += sy; } } }
  polyline(pts, color, width = 1, close = false) { for (let i = 0; i + 1 < pts.length; i++) this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], color, width); if (close && pts.length > 2) this.line(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1], color, width); }
  textWidth(str, scale = 1) { return String(str).length * 6 * scale; }
  /** 点阵文字，anchor: 'lt'|'ct'|'rt'|'lc'|'cc'|'rc'|'lb'|'cb'|'rb' */
  text(x, y, str, color, scale = 1, anchor = 'lt') {
    const c = typeof color === 'string' ? rgba(color) : color; str = String(str); const w = this.textWidth(str, scale), h = 7 * scale;
    const [v, hz] = [anchor[0], anchor[1]];
    if (hz === 'c') x -= w / 2; else if (hz === 'r') x -= w;
    if (v === 'c') y -= h / 2; else if (v === 'b') y -= h;
    let cx = x;
    for (const ch of str) { const g = FONT[ch] || FONT[ch.toUpperCase()] || FONT['?']; for (let col = 0; col < 5; col++) { const bits = g[col]; for (let row = 0; row < 7; row++) if (bits >> row & 1) this.fill(cx + col * scale, y + row * scale, scale, scale, c); } cx += 6 * scale; }
    return w;
  }
  toPng() { return encodePng(this.w, this.h, this.data); }
  /** 转为 RGB888（GIF 用） */
  toRgb() { const out = new Uint8Array(this.w * this.h * 3); for (let i = 0, j = 0; i < this.data.length; i += 4, j += 3) { out[j] = this.data[i]; out[j + 1] = this.data[i + 1]; out[j + 2] = this.data[i + 2]; } return out; }
  /** 把另一张图按 alpha 贴到指定位置 */
  blit(src, x, y) { for (let yy = 0; yy < src.h; yy++) for (let xx = 0; xx < src.w; xx++) { const i = (yy * src.w + xx) * 4; const a = src.data[i + 3]; if (a) this.set(x + xx, y + yy, [src.data[i], src.data[i + 1], src.data[i + 2], a]); } }
}
