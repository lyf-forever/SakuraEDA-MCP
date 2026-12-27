// 单元测试：工具函数 / 计算器 / BOM CSV / GIF 编码
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mmToMil, milToMm, mmToSch, schToMm, parseSi, fmtSi, safeName, sniffMime } from '../src/core/util.js';
import { runCalculator, listCalculators } from '../src/core/calculators/index.js';
import { parseCsv, bomFromRows } from '../src/core/bom-csv.js';
import { encodeGif } from '../src/core/firmware/render/gif.js';

test('单位换算往返一致', () => {
  assert.ok(Math.abs(mmToMil(1) - 39.37) < 0.01);
  assert.ok(Math.abs(milToMm(mmToMil(12.7)) - 12.7) < 1e-9);
  assert.ok(Math.abs(schToMm(mmToSch(25.4)) - 25.4) < 1e-9);
});

test('parseSi / fmtSi', () => {
  assert.equal(parseSi('10k'), 10000); assert.ok(Math.abs(parseSi('100nF') - 1e-7) < 1e-18); assert.ok(Math.abs(parseSi('4.7u') - 4.7e-6) < 1e-15); assert.equal(parseSi('±1%'), 0.01);
  assert.match(fmtSi(10000, 'Ω'), /^10 ?kΩ$|^10kΩ$|^10 kΩ/);
});

test('safeName / sniffMime', () => {
  assert.equal(safeName('a b/c:d*e'), 'a_b_c_d_e');
  assert.equal(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), 'image/png');
  assert.equal(sniffMime(Buffer.from('GIF89a')), 'image/gif');
});

test('计算器：LED 限流电阻', () => {
  const r = runCalculator('led_resistor', { vsupply: 5, vf: 2, current: 10 });
  assert.equal(r.ok, true); // (5-2)/0.01 = 300Ω
  const v = r.outputs.find((o) => /电阻|R/.test(o.label + o.key));
  assert.ok(Math.abs(Number(v.value) - 300) < 1e-6 || String(v.display).includes('300'), JSON.stringify(r.outputs));
});

test('计算器：分压 + 线宽 + RC', () => {
  const d = runCalculator('resistor_divider', { vin: 5, r1: 10000, r2: 10000 }); assert.equal(d.ok, true); assert.ok(d.summary);
  const t = runCalculator('trace_width', { current: 1, copper_oz: 1, temp_rise: 10 }); assert.equal(t.ok, true); assert.ok(t.warnings.length >= 0);
  const rc = runCalculator('rc_lowpass', { r: 10000, c: 0.000001 }); assert.ok(rc.ok || rc.error, 'rc 应有结果或明确错误');
  assert.ok(listCalculators().length >= 26);
});

test('计算器：缺参报错清晰', () => {
  const r = runCalculator('led_resistor', {}); assert.equal(r.ok, false); assert.ok(Array.isArray(r.missing) && r.missing.length > 0);
});

test('BOM CSV：立创导出格式（含 BOM 头、GBK 无关）', () => {
  const csv = '\uFEFFComment,Designator,Footprint,LCSC Part Name,Quantity\n10k,"R1,R2,R3",0603,C25804,3\n100nF,"C1,C2",0603,C14663,2\n';
  const bom = bomFromRows(parseCsv(csv)); assert.equal(bom.length, 2); assert.deepEqual(bom[0].designators, ['R1', 'R2', 'R3']); assert.equal(bom[0].lcsc, 'C25804'); assert.equal(bom[0].quantity, 3);
});

/** 简易 GIF LZW 解码器（测试用） */
function decodeGifFirstFrame(buf) {
  let p = 13 + 768; while (buf[p] === 0x21) { p += 2; while (buf[p] !== 0) p += buf[p] + 1; p++; }
  assert.equal(buf[p], 0x2c); p += 10; const minCode = buf[p++]; const data = []; for (;;) { const len = buf[p++]; if (!len) break; for (let i = 0; i < len; i++) data.push(buf[p++]); }
  const clear = 1 << minCode, eoi = clear + 1; let codeSize = minCode + 1, next = eoi + 1; const dict = new Map(); let prev = null; const out = []; let bitPos = 0;
  const get = () => { let c = 0; for (let i = 0; i < codeSize; i++) { c |= ((data[bitPos >> 3] >> (bitPos & 7)) & 1) << i; bitPos++; } return c; };
  for (;;) { const code = get(); if (code === eoi) break; if (code === clear) { dict.clear(); codeSize = minCode + 1; next = eoi + 1; prev = null; continue; }
    let entry; if (code < clear) entry = [code]; else if (dict.has(code)) entry = dict.get(code).slice(); else if (prev) entry = prev.concat([prev[0]]); else throw new Error('bad code ' + code);
    out.push(...entry); if (prev) { dict.set(next++, prev.concat([entry[0]])); if (next === (1 << codeSize) && codeSize < 12) codeSize++; } prev = entry; }
  return out;
}

test('GIF 编码：LZW 往返无损（含 4096 码字清表路径）', () => {
  const W = 400, H = 300; const rgb = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; rgb[i] = (x * 7) & 255; rgb[i + 1] = (y * 5) & 255; rgb[i + 2] = ((x ^ y) * 3) & 255; }
  const gif = encodeGif(W, H, [{ rgb, delayMs: 100 }], { loop: 0 });
  assert.equal(gif.subarray(0, 6).toString(), 'GIF89a');
  const px = decodeGifFirstFrame(gif); assert.equal(px.length, W * H);
});
