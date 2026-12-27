// ⚡ 电小樱 · 零依赖 GIF89a 编码器（固定 248 色调色板 + LZW）
// 用于“板载效果动画”：帧序列 → 循环播放的 GIF，手机/网站/微信都能直接看。
// LZW 用开放寻址哈希表（Int32Array）而不是字符串键 Map：1000×620×30 帧从 ~7s 降到 <1s。

const PALETTE = (() => {
  const pal = [];
  for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) pal.push([r * 51, g * 51, b * 51]); // 216 色立方
  for (let i = 0; i < 32; i++) { const v = 8 + i * 8; pal.push([v, v, v]); } // 32 级灰
  return pal;
})();
const PAL_LUT = (() => {
  const lut = new Uint8Array(4096); // 4:4:4 索引 → 最近调色板下标
  for (let i = 0; i < 4096; i++) { const r = (i >> 8) & 15, g = (i >> 4) & 15, b = i & 15; let best = 0, bd = Infinity; for (let p = 0; p < PALETTE.length; p++) { const c = PALETTE[p]; const d = (c[0] - r * 17) ** 2 + (c[1] - g * 17) ** 2 + (c[2] - b * 17) ** 2; if (d < bd) { bd = d; best = p; } } lut[i] = best; }
  return lut;
})();

function quantizeRgb(rgb) {
  const n = rgb.length / 3; const out = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 3) out[i] = PAL_LUT[((rgb[j] >> 4) << 8) | ((rgb[j + 1] >> 4) << 4) | (rgb[j + 2] >> 4)];
  return out;
}

/** 二进制写入器：自动扩容，避免大数组 spread */
class Writer {
  constructor(cap = 1 << 20) { this.buf = new Uint8Array(cap); this.n = 0; }
  ensure(extra) { if (this.n + extra > this.buf.length) { let cap = this.buf.length * 2; while (cap < this.n + extra) cap *= 2; const nb = new Uint8Array(cap); nb.set(this.buf.subarray(0, this.n)); this.buf = nb; } }
  byte(b) { this.ensure(1); this.buf[this.n++] = b & 255; }
  bytes(arr, len = arr.length) { this.ensure(len); this.buf.set(len === arr.length ? arr : arr.subarray(0, len), this.n); this.n += len; }
  toBuffer() { return Buffer.from(this.buf.subarray(0, this.n)); }
}

const HASH_SIZE = 5003; // 质数，> 4096×256 的装载因子足够低（线性探测）

/** LZW 编码（GIF 变长码 + clear code），直接写入子块化的输出流 */
function lzwEncode(indices, minCodeSize, w) {
  const clear = 1 << minCodeSize, eoi = clear + 1;
  const hKey = new Int32Array(HASH_SIZE), hCode = new Int32Array(HASH_SIZE);
  let codeSize = minCodeSize + 1, next = eoi + 1;
  let cur = 0, curBits = 0, blockLen = 0; const sub = new Uint8Array(255);
  const flushSub = () => { if (blockLen) { w.byte(blockLen); w.bytes(sub, blockLen); blockLen = 0; } };
  const putByte = (b) => { sub[blockLen++] = b; if (blockLen === 255) flushSub(); };
  const emit = (code) => { cur |= code << curBits; curBits += codeSize; while (curBits >= 8) { putByte(cur & 0xff); cur >>>= 8; curBits -= 8; } };
  const reset = () => { hKey.fill(-1); next = eoi + 1; codeSize = minCodeSize + 1; };
  hKey.fill(-1); emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]; const key = (prefix << 8) | k; let idx = key % HASH_SIZE;
    for (;;) {
      const hk = hKey[idx];
      if (hk === -1) { // 新序列：输出前缀，登记 (prefix,k)
        emit(prefix);
        if (next < 4096) { hKey[idx] = key; hCode[idx] = next++; if (next - 1 === (1 << codeSize) && codeSize < 12) codeSize++; } else { emit(clear); reset(); } // clear 码必须用旧码长发出
        prefix = k; break;
      }
      if (hk === key) { prefix = hCode[idx]; break; }
      idx = (idx + 1) % HASH_SIZE;
    }
  }
  emit(prefix); emit(eoi);
  if (curBits > 0) putByte(cur & 0xff);
  flushSub(); w.byte(0); // 块终止符
}

/**
 * 编码 GIF
 * @param frames [{rgb: Uint8Array(RGB888), delayMs}]  @param w @param h  @param opts {loop:0|n, bg:'#rrggbb'}
 */
export function encodeGif(w, h, frames, opts = {}) {
  const out = new Writer();
  const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, w >> 8, h & 255, h >> 8, 0xf7, 0, 0]; // GCT=1, 8bit, 256 色
  out.bytes(Uint8Array.from(head));
  const gct = new Uint8Array(768); PALETTE.forEach((c, i) => { gct[i * 3] = c[0]; gct[i * 3 + 1] = c[1]; gct[i * 3 + 2] = c[2]; });
  out.bytes(gct);
  out.bytes(Uint8Array.from([0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, opts.loop === undefined ? 0 : opts.loop & 255, (opts.loop || 0) >> 8, 0]));
  const gce = Uint8Array.from([0x21, 0xf9, 0x04, 0x04]);
  for (const f of frames) {
    const delay = Math.max(2, Math.round((f.delayMs || 100) / 10));
    out.bytes(gce); out.bytes(Uint8Array.from([0, delay & 255, delay >> 8, 0])); // 透明色索引 0 但 transparent flag=0
    out.bytes(Uint8Array.from([0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0]));
    out.byte(8); // LZW 最小码长（调色板 256 色）
    lzwEncode(quantizeRgb(f.rgb), 8, out);
  }
  out.byte(0x3b);
  return out.toBuffer();
}
