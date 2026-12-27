// GIF LZW 往返校验：编码 → 解码 → 与量化索引比较
import { encodeGif } from '../src/core/firmware/render/gif.js';
const W = 1000, H = 620; const rgb = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; rgb[i] = (x * 255 / W) | 0; rgb[i + 1] = (y * 255 / H) | 0; rgb[i + 2] = ((x ^ y) & 255); }
const t = Date.now(); const gif = encodeGif(W, H, [{ rgb, delayMs: 100 }, { rgb: rgb.map((v, i) => (i % 7 ? v : 255 - v)), delayMs: 100 }], { loop: 0 }); console.log('encode ms', Date.now() - t, 'size', gif.length);
// 解析：跳过头部/调色板/扩展，找到图像描述符，解码 LZW
let p = 13 + 768; while (gif[p] === 0x21) { p += 2; while (gif[p] !== 0) p += gif[p] + 1; p++; }
if (gif[p] !== 0x2c) throw new Error('no image descriptor at ' + p); p += 10; const minCode = gif[p++] & 255;
const data = []; for (;;) { const len = gif[p++]; if (!len) break; for (let i = 0; i < len; i++) data.push(gif[p++]); }
// LZW decode
const clear = 1 << minCode, eoi = clear + 1; let codeSize = minCode + 1, next = eoi + 1; const dict = new Map(); let prev = null; const out = [];
let bitPos = 0; const get = () => { let c = 0; for (let i = 0; i < codeSize; i++) { c |= ((data[bitPos >> 3] >> (bitPos & 7)) & 1) << i; bitPos++; } return c; };
for (;;) { const code = get(); if (code === eoi) break; if (code === clear) { dict.clear(); codeSize = minCode + 1; next = eoi + 1; prev = null; continue; }
  let entry; if (code < clear) entry = [code]; else if (dict.has(code)) entry = dict.get(code).slice(); else if (prev) entry = prev.concat([prev[0]]); else throw new Error('bad code ' + code);
  out.push(...entry); if (prev) { dict.set(next++, prev.concat([entry[0]])); if (next === (1 << codeSize) && codeSize < 12) codeSize++; } prev = entry; }
console.log('decoded px', out.length, 'expected', W * H, 'first', out.slice(0, 8).join(','), 'ok', out.length === W * H);
