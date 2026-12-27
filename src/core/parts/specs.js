// ⚡ 电小樱 · 规格解析与比较（把 "10kΩ" / "±1%" / "≥16V" / "-40~125℃" 变成可比较的数值）
import { parseSi } from '../util.js';

/** 解析规格字符串 → {op, value, unit, raw}；无法解析返回 {op:'str', value} */
export function parseSpecValue(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') return { op: '=', value: raw, unit: '', raw: String(raw) };
  let s = String(raw).trim().replace(/＜/g, '<').replace(/＞/g, '>').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/Ω|ohm|OHM/gi, '').replace(/µ|μ/g, 'u').replace(/℃/g, 'C').replace(/\s+/g, '');
  const frac = s.match(/^(\d+)\/(\d+)([a-zA-Z]*)/);
  if (frac) return { op: '=', value: Number(frac[1]) / Number(frac[2]), unit: frac[3] || '', raw: String(raw) };
  const rng = s.match(/^(-?\d*\.?\d+)~(-?\d*\.?\d+)([a-zA-Z%]*)/);
  if (rng) return { op: 'range', value: [Number(rng[1]), Number(rng[2])], unit: rng[3] || '', raw: String(raw) };
  const pm = s.match(/^±(-?\d*\.?\d+)([a-zA-Z%]*)/);
  if (pm) return { op: '±', value: Number(pm[1]), unit: pm[2] || '', raw: String(raw) };
  const m = s.match(/^(<=|>=|<|>|=|~)?(-?\d*\.?\d+)([fFpPnNuUmMkKgGtT]?[A-Za-z%]*)/);
  if (m && m[2] !== undefined && m[2] !== '') {
    const unitAll = m[3] || '';
    const si = unitAll.match(/^[fFpPnNuUmMkKgGtT]/) ? unitAll[0] : '';
    const rest = si ? unitAll.slice(1) : unitAll;
    const value = parseSi(m[2] + si);
    // "1M" 在电阻语境是兆，parseSi 已区分大小写
    return { op: m[1] || '=', value, unit: rest, raw: String(raw) };
  }
  return { op: 'str', value: s, unit: '', raw: String(raw) };
}

/** 规格键名归一（中英文同义） */
const SPEC_KEY_ALIAS = [
  ['resistance', /电阻值|阻值|resistance|^res$/i], ['capacitance', /容值|电容量|^电容$|capacitance|^cap$|容量/i], ['inductance', /感值|电感量|inductance/i],
  ['package', /封装|package|footprint|standard/i],
  ['output_voltage', /输出电压|output.?voltage|vout|^vo$/i], ['input_voltage', /输入电压|input.?voltage|^vin$|工作电压|供电电压|电源电压/i],
  ['voltage', /额定电压|耐压|^电压$|漏源电压|集电极.?发射极电压|反向电压|^(rated_?)?voltage$|^v(rm|rating|rat|ds|ceo|rrm|br)$/i],
  ['power', /功率|额定功率|power|dissipation/i],
  ['tolerance', /精度|误差|容差|tolerance|accuracy/i], ['dielectric', /介质|dielectric|材质/i], ['current', /电流|current|^io$|iout|id$|ic$/i],
  ['temperature', /温度|temperature|operating/i],
  ['frequency', /频率|frequency|fosc|时钟/i], ['esr', /esr|等效串联/i], ['output_type', /输出极性|输出类型|output/i], ['color', /颜色|color|发光/i], ['wavelength', /波长|wavelength/i],
  ['forward_voltage', /正向电压|vf$|forward.?voltage/i], ['forward_current', /正向电流|^if$|forward.?current/i],
];
export function specKey(k) { const s = String(k).toLowerCase(); for (const [canon, re] of SPEC_KEY_ALIAS) if (re.test(s)) return canon; return s; }

/** 取器件某规格（参数表 + 描述回退） */
export function getSpec(part, key) {
  const canon = specKey(key);
  if (canon === 'package') return part.package ? parseSpecValue(part.package) : null;
  for (const [k, v] of Object.entries(part.params || {})) if (specKey(k) === canon) return parseSpecValue(v);
  if (canon === 'dielectric') { const m = String(part.mpn || '').toUpperCase().match(/(X5R|X7R|X8R|NP0|C0G|Y5V|X6S|X7S)/); if (m) return { op: 'str', value: m[1] === 'C0G' ? 'NP0' : m[1], unit: '', raw: `${m[1]}(型号推断)` }; }
  if (canon === 'resistance' || canon === 'capacitance') {
    const m = String(part.description || '').match(/(-?\d*\.?\d+)\s*(k|m|M|u|n|p)?\s*(Ω|F|R)?/i);
    if (m && m[1]) return parseSpecValue(m[1] + (m[2] || '') + (m[3] === 'F' ? 'F' : ''));
  }
  return null;
}

/** 比较期望值与器件规格 → {ok, detail} */
export function compareSpec(part, key, want) {
  const w = parseSpecValue(want);
  const g = getSpec(part, key);
  if (!w) return { ok: true, detail: '' };
  if (!g) return { ok: false, detail: `器件未标注${key}` };
  if (w.op === 'str' || g.op === 'str') {
    const a = String(w.value).toUpperCase().replace(/[^A-Z0-9]/g, ''), b = String(g.value).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!a || !b) return { ok: true, detail: '' };
    return { ok: a === b || a.includes(b) || b.includes(a), detail: `${g.raw}` };
  }
  const gv = g.op === 'range' ? g.value : [g.value, g.value];
  let ok = true; const detail = g.raw;
  switch (w.op) {
    case '>=': ok = gv[0] >= w.value * 0.999; break;
    case '>': ok = gv[0] > w.value; break;
    case '<=': ok = gv[1] <= w.value * 1.001; break;
    case '<': ok = gv[1] < w.value; break;
    case '±': ok = g.op === '±' ? g.value <= w.value * 1.001 : true; break;
    case 'range': ok = gv[0] >= w.value[0] - 1e-9 && gv[1] <= w.value[1] + 1e-9; break;
    default: {
      const pct = /resistance|capacitance|inductance/.test(key) ? 0.02 : 0.001;
      ok = Math.abs(g.value - w.value) <= Math.abs(w.value) * pct + 1e-12;
      if (!ok && g.op === 'range') ok = w.value >= gv[0] && w.value <= gv[1];
    }
  }
  return { ok, detail: `${detail}${ok ? '' : ` vs 要求${w.raw}`}` };
}

/** 把常见用户输入归一为搜索关键字 */
export function specToKeyword(role, params = {}) {
  const bits = [];
  const pk = ['resistance', 'capacitance', 'inductance', 'output_voltage', 'current', 'frequency', 'voltage'];
  const canon = {}; for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') canon[specKey(k)] = v;
  for (const k of pk) if (canon[k]) bits.push(String(canon[k]).replace(/[<>≥≤=~±\s]/g, ''));
  if (canon.package) bits.push(String(canon.package));
  if (canon.dielectric) bits.push(String(canon.dielectric));
  const roleWord = { resistor: '电阻', capacitor: '电容', inductor: '电感', led: 'LED', diode: '二极管', mosfet: 'MOS', ldo: 'LDO', buck: 'DC-DC降压', mcu: '单片机', usb_uart: 'USB转串口', connector: '排针', crystal: '晶振', switch: '轻触开关', esd: 'ESD', sensor: '传感器', opamp: '运放' }[role];
  const icRoles = /ldo|buck|mcu|usb_uart|sensor|opamp|interface|esd|display|relay|transistor|mosfet|diode|crystal|switch|connector|fuse|buzzer|battery/;
  if (roleWord && (bits.length === 0 || icRoles.test(role))) bits.unshift(roleWord);
  return bits.join(' ');
}
