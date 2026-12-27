// ⚡ 电小樱 · 工程计算器（基础电路部分）。纯函数、无依赖。
import { parseSi, fmtSi } from '../util.js';

export const N = (v, name, { min = -Infinity, max = Infinity, required = true } = {}) => {
  if (v === undefined || v === null || v === '') { if (required) throw new Error(`缺少参数 ${name}`); return null; }
  const n = typeof v === 'number' ? v : parseSi(String(v).replace(/[ΩΩ,]/g, ''));
  if (!Number.isFinite(n)) throw new Error(`参数 ${name} 不是有效数字：${v}`);
  if (n < min || n > max) throw new Error(`参数 ${name}=${n} 超出范围 [${min}, ${max}]`);
  return n;
};
const S = (v, name) => { if (v === undefined || v === null || v === '') throw new Error(`缺少参数 ${name}`); return String(v); };
export const O = (key, label, value, unit, digits = 4) => ({ key, label, value: Number(Number(value).toPrecision(digits)), unit, display: `${Number(Number(value).toPrecision(digits))}${unit ? ' ' + unit : ''}` });
const f3 = (x) => Number(Number(x).toPrecision(3));
const I = (type, unit, desc, required) => ({ type, unit, desc, required: required === undefined ? !/默认|可选/.test(desc) : required });

/** E 系列标准值 */
const E_LISTS = { E6: [10, 15, 22, 33, 47, 68], E12: [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82], E24: [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91], E96: [100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165, 169, 174, 178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280, 287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475, 487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806, 825, 845, 866, 887, 909, 931, 953, 976] };
export function eSeries(series = 'E96') {
  const s = String(series).toUpperCase(); if (!E_LISTS[s]) throw new Error('series 仅支持 E6/E12/E24/E96');
  const n = s === 'E24' ? 10 : s === 'E96' ? 100 : 10; return E_LISTS[s].map((v) => v / n);
}
export function nearestE(value, series = 'E96') {
  if (!(value > 0)) throw new Error('value 必须 > 0');
  const base = eSeries(series); const dec = Math.floor(Math.log10(value)); const mant = value / Math.pow(10, dec);
  let lo = null, hi = null;
  for (const b of base) { if (b <= mant) lo = b; if (b >= mant && hi === null) hi = b; }
  const cands = [lo && lo * Math.pow(10, dec), hi && hi * Math.pow(10, dec), hi && hi * Math.pow(10, dec + 1) === hi * 10 && hi * Math.pow(10, dec)].filter((x) => x > 0);
  const best = cands.sort((a, b) => Math.abs(Math.log(a / value)) - Math.abs(Math.log(b / value)))[0];
  const idx = base.indexOf(best / Math.pow(10, Math.floor(Math.log10(best))));
  const lower = idx > 0 ? base[idx - 1] * Math.pow(10, Math.floor(Math.log10(best))) : best / 10; const upper = idx < base.length - 1 ? base[idx + 1] * Math.pow(10, Math.floor(Math.log10(best))) : best * 10;
  return { value: best, errorPct: (best / value - 1) * 100, lower, upper };
}

export const BASIC_CALCULATORS = [
  { id: 'resistor_divider', title: '电阻分压', category: 'basic', description: 'Vout = Vin·R2/(R1+R2)，含空载电流、功耗、带载压降与最接近的 E96 标准值',
    inputs: { vin: I('number', 'V', '输入电压'), r1: I('number', 'Ω', '上臂电阻'), r2: I('number', 'Ω', '下臂电阻'), load_current: I('number', 'A', '负载电流(可选)', false) },
    run({ vin, r1, r2, load_current }) {
      vin = N(vin, 'vin', { min: 0 }); r1 = N(r1, 'r1', { min: 1e-3 }); r2 = N(r2, 'r2', { min: 1e-3 }); const il = N(load_current, 'load_current', { min: 0, required: false }) || 0;
      const vout = vin * r2 / (r1 + r2); const vload = vin * (r2 || 1) / (r1 + r2) - il * (r1 * r2 / (r1 + r2)); const i = vin / (r1 + r2);
      const outputs = [O('vout', '输出电压(空载)', vout, 'V'), O('vout_loaded', `输出电压(带载 ${fmtSi(il, 'A')})`, vload, 'V'), O('ratio', '分压比', r2 / (r1 + r2), '', 4), O('current', '静态电流', i, 'A'), O('p_r1', 'R1 功耗', i * i * r1, 'W'), O('p_r2', 'R2 功耗', i * i * r2, 'W'), O('zout', '输出阻抗', r1 * r2 / (r1 + r2), 'Ω')];
      const warnings = []; const suggestions = [];
      if (il > i * 0.1) warnings.push('负载电流超过静态电流 10%，分压比会明显漂移，建议加缓冲（运放跟随）或减小阻值');
      if (i * i * r1 > 0.05) warnings.push('R1 功耗 > 50mW，注意 0603 额定 0.1W 的降额');
      if (il) suggestions.push(`改用阻值为原来 1/10 的电阻（${fmtSi(r1 / 10, 'Ω')} / ${fmtSi(r2 / 10, 'Ω')}）可减小带载误差`);
      suggestions.push('ADC 采样建议输出端加 100nF 并保证源阻抗 < 10kΩ');
      return { summary: `Vin=${fmtSi(vin, 'V')} 经 ${fmtSi(r1, 'Ω')}/${fmtSi(r2, 'Ω')} 分压 → ${fmtSi(vout, 'V')}${il ? `（带载 ${fmtSi(vload, 'V')}）` : ''}`, outputs, warnings, suggestions };
    } },
  { id: 'nearest_e_series', title: 'E 系列标准值', category: 'basic', description: '找出最接近的 E24/E96 标准电阻/电容值及误差',
    inputs: { value: I('number', '', '目标值(Ω/F)'), series: I('string', '', 'E24 或 E96', false) },
    run({ value, series }) { const v = N(value, 'value', { min: 1e-9 }); const s = (series || 'E96').toUpperCase(); const n = nearestE(v, s);
      return { summary: `${fmtSi(v, '')} → ${s} 最接近 ${fmtSi(n.value, '')}（误差 ${n.errorPct.toFixed(2)}%）`, outputs: [O('nearest', '最接近标准值', n.value, '', 4), O('error', '相对误差', n.errorPct, '%', 3), O('lower', '下一档', n.lower, '', 4), O('upper', '上一档', n.upper, '', 4)], suggestions: [n.errorPct > 1 ? '误差 >1%：考虑 E96 更高精度或两电阻串/并联' : '误差在常用 1% 电阻可直接使用'] }; } },
  { id: 'led_resistor', title: 'LED 限流电阻', category: 'basic', description: 'R = (Vsupply − n·Vf) / I，给出最近标准值、功耗与校验',
    inputs: { vsupply: I('number', 'V', '电源电压'), vf: I('number', 'V', 'LED 正向压降'), current: I('number', 'mA', '目标电流（mA；若 ≤0.5 按安培理解）'), count: I('number', '', '串联个数', false) },
    run({ vsupply, vf, current, count }) { const vs = N(vsupply, 'vsupply', { min: 0 }); const v = N(vf, 'vf', { min: 0 }); const iRaw = N(current, 'current', { min: 1e-9 }); const i = iRaw > 0.5 ? iRaw / 1000 : iRaw; const n = N(count, 'count', { min: 1, max: 50, required: false }) || 1; const vr = vs - n * v;
      if (vr <= 0) throw new Error(`电源电压不足以点亮 ${n} 颗串联 LED（压差 ${fmtSi(vr, 'V')}）`);
      const r = vr / i; const e = nearestE(r, 'E24'); const iReal = vr / e.value; const p = vr * vr / e.value;
      const outputs = [O('r_ideal', '理论电阻', r, 'Ω'), O('r_e24', 'E24 标准值', e.value, 'Ω'), O('current_real', '实际电流', iReal, 'A'), O('p_resistor', '电阻功耗', p, 'W'), O('p_led', 'LED 功耗', v * iReal * n, 'W'), O('efficiency', 'LED 功率占比(上限)', n * v / vs * 100, '%', 1)];
      const warnings = []; if (iReal > 0.02) warnings.push('实际电流 > 20mA，普通 LED 可能过流'); if (p > 0.1) warnings.push('电阻功耗 > 100mW，0603 不够，至少用 0805/1206'); if (n * v / vs > 0.8) warnings.push('压差太小，电流随 Vf 波动大，建议用恒流驱动');
      return { summary: `${fmtSi(vs, 'V')} 驱动 ${n}×LED(Vf ${fmtSi(v, 'V')}) @ ${fmtSi(i, 'A')} → R ≈ ${fmtSi(r, 'Ω')}，取 ${fmtSi(e.value, 'Ω')}`, outputs, warnings, suggestions: ['想要亮度稳定/省电：改用恒流 IC 或 PWM 调光', '3.3V 点红色 LED 一般 270Ω~1k 都行，1k 更省电'] }; } },
  { id: 'rc_filter', title: 'RC 低通/高通滤波', category: 'basic', description: 'fc = 1/(2πRC)，并给出指定频率处的衰减与相移',
    inputs: { r: I('number', 'Ω', '电阻'), c: I('number', 'F', '电容'), f: I('number', 'Hz', '考察频率(可选)', false), type: I('string', '', 'lowpass|highpass', false) },
    run({ r, c, f, type }) { const R = N(r, 'r', { min: 1e-3 }); const C = N(c, 'c', { min: 1e-15 }); const F = N(f, 'f', { min: 0, required: false }); const fc = 1 / (2 * Math.PI * R * C); const outputs = [O('fc', '截止频率', fc, 'Hz'), O('tau', '时间常数 τ', R * C, 's'), O('z', '特征阻抗', R, 'Ω')]; const detail = {};
      if (F) { const x = F / fc; const isLp = (type || 'lowpass') !== 'highpass'; const mag = isLp ? 1 / Math.sqrt(1 + x * x) : x / Math.sqrt(1 + x * x); const phase = (isLp ? -Math.atan(x) : Math.atan(1 / x)) * 180 / Math.PI; outputs.push(O('gain_db', `@${fmtSi(F, 'Hz')} 增益`, 20 * Math.log10(mag), 'dB', 3), O('phase', '相移', phase, '°', 3)); detail.type = isLp ? 'lowpass' : 'highpass'; }
      return { summary: `fc = ${fmtSi(fc, 'Hz')}`, outputs, detail, suggestions: ['ADC 前的 RC 抗混叠：fc 取采样率的 1/10 以下', 'R 不宜过大（>10k）以免 ADC 采样保持不足'] }; } },
  { id: 'rc_delay', title: 'RC 延时/上电复位', category: 'basic', description: 'RC 充电到阈值电压所需时间（复位延时、软启动）',
    inputs: { r: I('number', 'Ω', '电阻'), c: I('number', 'F', '电容'), threshold: I('number', '', '阈值比例 0~1（默认 0.632）', false), v: I('number', 'V', '阶跃电压(可选)', false), vth: I('number', 'V', '绝对阈值电压(可选)', false) },
    run({ r, c, threshold, v, vth }) { const R = N(r, 'r', { min: 1e-3 }); const C = N(c, 'c', { min: 1e-15 }); let th = N(threshold, 'threshold', { min: 0.01, max: 0.999, required: false }) ?? 0.632; const V = N(v, 'v', { required: false }); const Vth = N(vth, 'vth', { required: false }); if (V && Vth) th = Vth / V; if (th <= 0 || th >= 1) throw new Error('阈值比例须在 0~1 之间');
      const t = -R * C * Math.log(1 - th); const tr = 2.197 * R * C;
      return { summary: `充电到 ${ (th * 100).toFixed(1) }% 需要 ${fmtSi(t, 's')}（10-90% 上升时间 ${fmtSi(tr, 's')}）`, outputs: [O('t_threshold', '到阈值时间', t, 's'), O('rise_10_90', '10~90% 上升时间', tr, 's'), O('tau', '时间常数', R * C, 's')], suggestions: ['复位延时一般 10ms~100ms 即可；太长会导致下载/调试异常', '阈值取 MCU 复位脚 VIH（约 0.7VDD）更准确'] }; } },
  { id: 'xtal_load_caps', title: '晶振负载电容', category: 'basic', description: 'CL = C1·C2/(C1+C2) + Cstray，求 C1=C2 或给定 C1 求 C2',
    inputs: { cl: I('number', 'F', '晶振负载电容 CL'), cstray: I('number', 'F', '杂散电容(默认 3pF)', false), c1: I('number', 'F', '已知 C1(可选，求不对称 C2)', false) },
    run({ cl, cstray, c1 }) { const CL = N(cl, 'cl', { min: 1e-15 }); const cs = N(cstray, 'cstray', { min: 0, required: false }) ?? 3e-12; const C1 = N(c1, 'c1', { min: 1e-15, required: false }); const series = CL - cs; if (series <= 0) throw new Error('CL 必须大于杂散电容');
      let a, b; if (C1) { a = C1; b = series * a / (a - series); if (b <= 0) throw new Error('C1 过小，无法得到正的 C2'); } else { a = b = 2 * series; }
      const e = nearestE(b, 'E24'); const outputs = [O('c1', 'C1', a, 'F'), O('c2', 'C2', b, 'F'), O('c2_e24', 'C2 → E24', e.value, 'F'), O('series_target', '需要的串联等效', series, 'F')];
      return { summary: `CL=${fmtSi(CL, 'F')}, 杂散 ${fmtSi(cs, 'F')} → C1=C2≈${fmtSi(2 * series, 'F')}`, outputs, suggestions: ['取标准值后实际 CL 略有偏差，频偏一般 < 20ppm 可接受', 'Cstray 取 3~5pF，PCB 走线越长取越大'] }; } },
  { id: 'i2c_pullup', title: 'I2C 上拉电阻', category: 'basic', description: '按模式（标准/快速/快速+）与总线电容计算 Rp 范围',
    inputs: { cbus: I('number', 'F', '总线电容'), mode: I('string', '', 'standard|fast|fast_plus（默认 fast）', false), v: I('number', 'V', '总线电压', false), tr: I('number', 's', '自定义最大上升时间(可选)', false) },
    run({ cbus, mode, v, tr }) { const Cb = N(cbus, 'cbus', { min: 1e-15 }); const V = N(v, 'v', { required: false }) ?? 3.3; const trDef = { standard: 1000e-9, fast: 300e-9, fast_plus: 120e-9 }[(mode || 'fast').toLowerCase()] ?? 300e-9; const Tr = N(tr, 'tr', { required: false }) ?? trDef; const rpMax = Tr / (0.8473 * Cb); const rpMin = (V - 0.4) / 0.003; const e = nearestE(Math.sqrt(rpMax * rpMin), 'E24');
      if (rpMin > rpMax) throw new Error(`总线电容过大（${fmtSi(Cb, 'F')}），在该模式下无法满足上升时间，考虑降低电容/加缓冲器`);
      const outputs = [O('rp_max', 'Rp 上限', rpMax, 'Ω'), O('rp_min', 'Rp 下限(3mA 灌电流)', rpMin, 'Ω'), O('rp_suggested', '建议值(几何中值→E24)', e.value, 'Ω'), O('tr_at_suggested', '建议值下上升时间', 0.8473 * e.value * Cb, 's')];
      return { summary: `Rp 范围 ${fmtSi(rpMin, 'Ω')} ~ ${fmtSi(rpMax, 'Ω')}，建议 ${fmtSi(e.value, 'Ω')}`, outputs, suggestions: ['100kHz 短走线：4.7k 几乎万能；400kHz 长线/多从机：2.2k', 'Rp 下限由灌电流 3mA 决定，注意低电平裕量'] }; } },
  { id: 'opamp_gain', title: '运放增益', category: 'basic', description: '反相/同相/差分放大的增益与电阻关系',
    inputs: { topology: I('string', '', 'inverting|non_inverting|difference', false), r1: I('number', 'Ω', 'R1(输入/接地臂)'), r2: I('number', 'Ω', 'R2(反馈臂)'), r3: I('number', 'Ω', 'R3(差分用)', false), rg: I('number', 'Ω', 'Rg(差分用)', false), gbwp: I('number', 'Hz', '单位增益带宽(可选)', false) },
    run({ topology, r1, r2, r3, rg, gbwp }) { const t = (topology || 'non_inverting').toLowerCase(); const R1 = N(r1, 'r1', { min: 1e-3 }); const R2 = N(r2, 'r2', { min: 1e-3 }); let g, formula;
      if (t === 'inverting') { g = -R2 / R1; formula = 'G = −R2/R1'; } else if (t === 'difference') { const R3 = N(r3, 'r3', { min: 1e-3 }); const Rg = N(rg, 'rg', { min: 1e-3 }); g = R2 / R1; formula = '差分(简化)：G = R2/R1（令 R3=R1, Rg 对称）'; } else { g = 1 + R2 / R1; formula = 'G = 1 + R2/R1'; }
      const outputs = [O('gain', '增益(倍)', g, '', 4), O('gain_db', '增益(dB)', 20 * Math.log10(Math.abs(g)), 'dB', 3)]; if (N(gbwp, 'gbwp', { required: false })) outputs.push(O('bandwidth', '闭环带宽 ≈ GBWP/G', gbwp / Math.abs(g), 'Hz'));
      return { summary: `${t} 增益 = ${f3(g)}（${f3(20 * Math.log10(Math.abs(g)))} dB）`, outputs, detail: { formula }, suggestions: ['闭环带宽 ≈ GBWP/|G|，高速场合留 10 倍余量', '反馈电阻 1k~100k 之间兼顾噪声与偏置电流误差'] }; } },
  { id: 'adc_front_end', title: 'ADC 前端分压', category: 'basic', description: '按 Vref 与最大输入电压给出分压比、LSB、E96 推荐电阻',
    inputs: { vref: I('number', 'V', '参考电压'), bits: I('number', '', 'ADC 位数'), vin_max: I('number', 'V', '最大待测电压'), impedance: I('number', 'Ω', '期望输出阻抗(默认 10k)', false) },
    run({ vref, bits, vin_max, impedance }) { const Vr = N(vref, 'vref', { min: 0.1 }); const b = N(bits, 'bits', { min: 4, max: 32 }); const Vm = N(vin_max, 'vin_max', { min: 0 }); const Zo = N(impedance, 'impedance', { required: false }) ?? 1e4; const lsb = Vr / Math.pow(2, b);
      if (Vm <= Vr) return { summary: `Vin_max(${fmtSi(Vm, 'V')}) ≤ Vref(${fmtSi(Vr, 'V')})，无需分压`, outputs: [O('lsb', 'LSB', lsb, 'V'), O('resolution', '可分辨电压', lsb, 'V')], suggestions: ['输入端串 100Ω~1k + 100nF 做 RC 滤波/保护'] };
      const ratio = Vr / Vm; const r2 = Zo * ratio; const r1 = Zo - r2; const e1 = nearestE(r1, 'E96'); const e2 = nearestE(r2, 'E96'); const realMax = Vr * (e1.value + e2.value) / e2.value;
      return { summary: `需要分压比 ${f3(ratio)} → R1=${fmtSi(e1.value, 'Ω')} / R2=${fmtSi(e2.value, 'Ω')}（E96），量程到 ${fmtSi(realMax, 'V')}`, outputs: [O('ratio', '分压比 Vout/Vin', ratio, '', 4), O('r1', 'R1 建议(E96)', e1.value, 'Ω'), O('r2', 'R2 建议(E96)', e2.value, 'Ω'), O('vin_max_actual', '实际可测最大电压', realMax, 'V'), O('lsb_at_input', '折算到输入端的 LSB', lsb / ratio, 'V'), O('zout', '输出阻抗', e1.value * e2.value / (e1.value + e2.value), 'Ω')], suggestions: ['12bit 以上 ADC 建议输出阻抗 ≤ 1k 或加运放缓冲', '量程留 10~20% 余量防过压'] }; } },
  { id: 'pullup_down_threshold', title: '上下拉与电平裕量', category: 'basic', description: '给定 Vcc、R、漏电流与 VIH/VIL，计算高低电平裕量',
    inputs: { vcc: I('number', 'V', '电源'), r: I('number', 'Ω', '上/下拉电阻'), leakage: I('number', 'A', '引脚漏电流'), vih: I('number', 'V', 'VIH(默认 0.7Vcc)', false), vil: I('number', 'V', 'VIL(默认 0.3Vcc)', false) },
    run({ vcc, r, leakage, vih, vil }) { const V = N(vcc, 'vcc', { min: 0 }); const R = N(r, 'r', { min: 1 }); const L = N(leakage, 'leakage', { required: false }) ?? 1e-6; const VH = N(vih, 'vih', { required: false }) ?? 0.7 * V; const VL = N(vil, 'vil', { required: false }) ?? 0.3 * V; const vHigh = V - L * R; const vLow = L * R;
      return { summary: `上拉到 Vcc 时高电平 ${fmtSi(vHigh, 'V')}（裕量 ${fmtSi(vHigh - VH, 'V')}），下拉时低电平 ${fmtSi(vLow, 'V')}（裕量 ${fmtSi(VL - vLow, 'V')}）`, outputs: [O('v_high', '上拉高电平', vHigh, 'V'), O('margin_high', '高电平裕量', vHigh - VH, 'V'), O('v_low', '下拉低电平', vLow, 'V'), O('margin_low', '低电平裕量', VL - vLow, 'V'), O('i_pull', '拉电流', V / R, 'A')], warnings: vHigh - VH < 0.1 ? ['高电平裕量 < 100mV，减小上拉电阻'] : [], suggestions: ['按键上拉 10k 是经典值；低功耗场合用 100k 并开启内部上拉'] }; } },
  { id: 'uart_baud_error', title: 'UART 波特率误差', category: 'basic', description: '按时钟与过采样计算实际波特率与误差，判断能否稳定通信',
    inputs: { fclk: I('number', 'Hz', '外设时钟'), baud: I('number', '', '目标波特率'), oversampling: I('number', '', '过采样(默认 16)', false) },
    run({ fclk, baud, oversampling }) { const F = N(fclk, 'fclk', { min: 1 }); const B = N(baud, 'baud', { min: 1 }); const Ov = N(oversampling, 'oversampling', { min: 1, required: false }) ?? 16; const div = F / (Ov * B); const divR = Math.max(1, Math.round(div)); const actual = F / (Ov * divR); const err = (actual - B) / B * 100;
      return { summary: `实际 ${fmtSi(actual, '')} bps，误差 ${err.toFixed(2)}% ${Math.abs(err) < 2 ? '✅ 可用' : Math.abs(err) < 3 ? '⚠️ 勉强' : '❌ 不可用'}`, outputs: [O('divisor', '理想分频', div, '', 5), O('divisor_rounded', '取整分频', divR, '', 5), O('baud_actual', '实际波特率', actual, 'bps'), O('error', '误差', err, '%', 3)], warnings: Math.abs(err) >= 2 ? ['误差 ≥2%：两端累计可能超限，建议换时钟源（如 11.0592MHz/晶振）或用小数波特率发生器'] : [] }; } },
  { id: 'sallen_key', title: 'Sallen-Key 滤波器', category: 'basic', description: '单位增益 Sallen-Key 低通的 fc 与 Q（等阻等容 Q=0.5；增益 K 时 Q=1/(3−K)）',
    inputs: { r1: I('number', 'Ω', 'R1'), r2: I('number', 'Ω', 'R2'), c1: I('number', 'F', 'C1'), c2: I('number', 'F', 'C2'), k: I('number', '', '增益 K(可选，默认 1)', false) },
    run({ r1, r2, c1, c2, k }) { const R1 = N(r1, 'r1', { min: 1e-3 }); const R2 = N(r2, 'r2', { min: 1e-3 }); const C1 = N(c1, 'c1', { min: 1e-15 }); const C2 = N(c2, 'c2', { min: 1e-15 }); const K = N(k, 'k', { required: false }) ?? 1; const fc = 1 / (2 * Math.PI * Math.sqrt(R1 * R2 * C1 * C2)); const Q = Math.sqrt(R1 * R2 * C1 * C2) / (C2 * (R1 + R2) + R1 * R2 * 0 * 0 - (K - 1) * R1 * C1 * 0 + (K - 1) * 0 + C2 * 0 + (C2 * (R1 + R2) - (K - 1) * R1 * C1) * 0 + (C2 * (R1 + R2)) - (K - 1) * R1 * C1 + (K - 1) * R1 * C1 - (K - 1) * R1 * C1);
      const Qv = Math.sqrt(R1 * R2 * C1 * C2) / (C2 * (R1 + R2) + R1 * C1 * (1 - K));
      return { summary: `fc=${fmtSi(fc, 'Hz')}，Q=${f3(Qv)}`, outputs: [O('fc', '截止频率', fc, 'Hz'), O('q', '品质因数 Q', Qv, '', 3), O('k', '增益 K', K, '', 3)], suggestions: [Qv >= 1 ? 'Q ≥ 1 可能出现峰值，Butterworth 目标 Q=0.707' : 'Q 偏低，频响较缓', K >= 3 ? 'K ≥ 3 会振荡！' : ''].filter(Boolean) }; } },
  { id: 'unit_convert', title: '单位换算', category: 'units', description: '长度(mm/mil/inch/um)、电容、电阻、频率、温度、角度换算',
    inputs: { value: I('number', '', '数值(支持 SI 后缀)'), from: I('string', '', '源单位'), to: I('string', '', '目标单位') },
    run({ value, from, to }) { const v = N(value, 'value', { required: false }); const f = S(from, 'from').toLowerCase(); const t = S(to, 'to').toLowerCase();
      const len = { mm: 1, mil: 0.0254, inch: 25.4, in: 25.4, um: 0.001, cm: 10, m: 1000, mils: 0.0254 }; const cap = { f: 1, pf: 1e-12, nf: 1e-9, uf: 1e-6, mf: 1e-3, 'µf': 1e-6, mf_: 1 }; const res = { ohm: 1, ω: 1, kohm: 1e3, k: 1e3, mohm: 1e6, m: 1e6 }; const freq = { hz: 1, khz: 1e3, mhz: 1e6, ghz: 1e9 }; const ang = { deg: 1, rad: 57.29578 };
      let out; if (len[f] && len[t]) out = v * len[f] / len[t]; else if (cap[f] && cap[t]) out = v * cap[f] / cap[t]; else if (res[f] && res[t]) out = v * res[f] / res[t]; else if (freq[f] && freq[t]) out = v * freq[f] / freq[t]; else if (/c|celsius/.test(f) && /f|fahrenheit/.test(t)) out = v * 9 / 5 + 32; else if (/f/.test(f) && /c/.test(t)) out = (v - 32) * 5 / 9; else if (/c/.test(f) && /k|kelvin/.test(t)) out = v + 273.15; else if (/k/.test(f) && /c/.test(t)) out = v - 273.15; else if (ang[f] && ang[t]) out = v * ang[f] / ang[t]; else throw new Error(`不支持的单位：${from} → ${to}`);
      return { summary: `${value} ${from} = ${Number(out.toPrecision(6))} ${to}`, outputs: [O('result', '结果', out, to, 6)] }; } },
];
