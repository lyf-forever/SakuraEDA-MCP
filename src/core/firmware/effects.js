// ⚡ 电小樱 · 固件效果清单（FEM: Firmware Effect Manifest）与时间线
// 格式：lyf-fx/1 —— 固件可在编译时嵌入 "LYF_FX1:" + JSON，让系统精确知道“跑起来是什么样子”；
// 没有清单时，由 analyzeFirmware 的特征 + AI 推断生成候选清单，再由时间线引擎驱动动画。
import { FEATURE_RULES } from './analyze.js';

export const EFFECT_TYPES = ['led', 'rgb', 'pwm', 'buzzer', 'servo', 'motor', 'display', 'uart', 'sensor', 'button'];
export const PATTERNS = {
  led: ['blink', 'breathe', 'on', 'off', 'flash', 'keyframes'], rgb: ['cycle', 'blink', 'fade', 'on'], pwm: ['fixed', 'sweep', 'keyframes'], buzzer: ['beep', 'melody', 'off'],
  servo: ['sweep', 'fixed', 'keyframes'], motor: ['spin', 'ramp', 'off'], display: ['lines', 'scroll', 'counter'], uart: ['lines', 'counter'], sensor: ['wave', 'ramp', 'fixed'], button: ['press', 'idle'],
};
const DEFAULTS = { led: { pattern: 'blink', periodMs: 500, color: '#ff3b3b', duty: 0.5 }, rgb: { pattern: 'cycle', periodMs: 2000 }, pwm: { pattern: 'sweep', periodMs: 2000, min: 0.1, max: 0.9 }, buzzer: { pattern: 'beep', periodMs: 1000, freq: 2731, duty: 0.3 }, servo: { pattern: 'sweep', periodMs: 2000, minDeg: 0, maxDeg: 180 }, motor: { pattern: 'spin', periodMs: 1500, speed: 1 }, display: { pattern: 'lines', periodMs: 1500, text: ['Hello Sakura', 'Firmware OK', 'v1.0'] }, uart: { pattern: 'lines', periodMs: 900, text: ['[BOOT] init', '[OK] ready', '[LOOP] running'] }, sensor: { pattern: 'wave', periodMs: 3000, min: 20, max: 30, unit: '°C' }, button: { pattern: 'press', periodMs: 3000, holdMs: 150 } };

/** 校验并归一化效果清单 → {ok, manifest, errors[], warnings[]} */
export function validateManifest(m) {
  const errors = []; const warnings = [];
  if (!m || typeof m !== 'object') return { ok: false, errors: ['清单不是对象'], warnings };
  if (m.format && m.format !== 'lyf-fx/1') warnings.push(`未知 format "${m.format}"，按 lyf-fx/1 解析`);
  if (!Array.isArray(m.effects) || !m.effects.length) return { ok: false, errors: ['effects 为空'], warnings };
  const ids = new Set();
  const effects = m.effects.map((e, i) => {
    const type = String(e.type || '').toLowerCase(); if (!EFFECT_TYPES.includes(type)) { errors.push(`effects[${i}] 未知类型 ${e.type}`); return null; }
    if (e.id && ids.has(e.id)) warnings.push(`effects[${i}] id 重复：${e.id}`); ids.add(e.id || `e${i}`);
    const out = { id: e.id || `e${i + 1}`, type, ...DEFAULTS[type], ...Object.fromEntries(Object.entries(e).filter(([k, v]) => v !== undefined && v !== null)) };
    if (!PATTERNS[type].includes(out.pattern)) { warnings.push(`effects[${i}] ${type} 不支持 pattern "${out.pattern}"，回退 ${DEFAULTS[type].pattern}`); out.pattern = DEFAULTS[type].pattern; }
    if (!(out.periodMs > 0)) out.periodMs = DEFAULTS[type].periodMs;
    if (out.designator) out.designator = String(out.designator).toUpperCase();
    return out;
  }).filter(Boolean);
  if (!effects.length) return { ok: false, errors, warnings };
  return { ok: errors.length === 0, manifest: { format: 'lyf-fx/1', board: m.board || null, loopMs: m.loopMs || Math.max(...effects.map((e) => (e.periodMs || 1000) * (e.text ? e.text.length : 1), 1000)), title: m.title || '板载效果预估', summary: m.summary || null, effects }, errors, warnings };
}

/** 由固件分析报告推断候选效果（规则版） */
export function inferEffects(report, { components = [], hints } = {}) {
  const out = [];
  const byType = (t) => components.filter((c) => (c.type || c.role || '').toLowerCase().includes(t) || new RegExp(`^${t}`, 'i').test(c.designator || ''));
  for (const f of report?.features || []) {
    const hint = f.effectHint || FEATURE_RULES.find((r) => r.feature === f.feature)?.effectHint; if (!hint) continue;
    const e = { id: `fx-${f.feature}`, type: hint.type, pattern: hint.pattern, periodMs: hint.periodMs, confidence: Math.min(0.9, f.confidence), source: 'feature', reason: `固件特征：${f.evidence?.[0] || f.label}`, ...(hint.color ? { color: hint.color } : {}), ...(hint.text ? { text: hint.text } : {}), ...(hint.freq ? { freq: hint.freq } : {}) };
    const cands = hint.type === 'led' ? byType('led') : hint.type === 'display' ? byType('display|lcd|oled') : hint.type === 'buzzer' ? byType('buzzer|buz') : hint.type === 'button' ? byType('switch|button') : [];
    if (cands.length) { e.designator = cands[0].designator; e.pin = null; }
    if (hint.type === 'led' && f.evidence?.some((s) => /(\d+)\s*ms/.test(s))) { const m = f.evidence.find((s) => /(\d+)\s*ms/.test(s)).match(/(\d+)\s*ms/); if (m) { e.periodMs = Math.min(5000, Math.max(50, Number(m[1]) * 2)); e.reason += `，周期 ${e.periodMs}ms`; } }
    out.push(e);
  }
  // 引脚线索：LED + GPIOn
  const ledFx = out.find((e) => e.type === 'led'); if (ledFx && report?.pins?.length) { const p = report.pins.find((x) => /LED|D\d/.test(x.pin)); if (p) ledFx.pin = p.pin; else if (report.pins[0].hits >= 2) ledFx.pin = report.pins[0].pin; }
  for (const e of out) if (e.type === 'uart' && report?.strings?.samples?.length) { e.text = report.strings.samples.filter((s) => /^\[|init|boot|ready|ok|loop|error/i.test(s)).slice(0, 5); if (e.text.length) e.text = e.text.map((s) => s.slice(0, 40)); }
  const v = validateManifest({ format: 'lyf-fx/1', title: `${report?.fileName || 'firmware'} 效果预估`, summary: report?.summary, effects: out });
  return { ok: out.length > 0, effects: out, manifest: v.manifest, errors: v.errors, warnings: v.warnings, hints };
}

/** 时间线求值：返回效果在时刻 t(ms) 的状态（确定性、可复现） */
export function evalEffect(effect, t) {
  const T = effect.periodMs || 1000; const p = ((t % T) + T) % T / T; const phase = p * Math.PI * 2;
  switch (effect.type) {
    case 'led': { if (effect.pattern === 'breathe') return { level: 0.5 - 0.5 * Math.cos(phase) }; if (effect.pattern === 'on') return { level: 1 }; if (effect.pattern === 'off') return { level: 0 }; if (effect.pattern === 'flash') return { level: (p < 0.12 || (p > 0.22 && p < 0.34)) ? 1 : 0 }; if (effect.pattern === 'keyframes') return { level: kf(effect.keyframes, p, 'value') }; return { level: p < (effect.duty ?? 0.5) ? 1 : 0 }; }
    case 'rgb': { if (effect.pattern === 'cycle') return { color: hsl(p * 360, 1, 0.55) }; if (effect.pattern === 'blink') return { color: p < 0.5 ? (effect.color || '#ff3b3b') : '#1a1024' }; if (effect.pattern === 'fade') { const c = hexToRgb(effect.color || '#ff3b3b'); const k = 0.5 - 0.5 * Math.cos(phase); return { color: rgbToHex(c.map((x) => x * k)) }; } return { color: effect.color || '#ffffff' }; }
    case 'pwm': { if (effect.pattern === 'fixed') return { duty: effect.duty ?? 0.5 }; if (effect.pattern === 'keyframes') return { duty: kf(effect.keyframes, p, 'value') }; const a = effect.min ?? 0.1, b = effect.max ?? 0.9; return { duty: a + (b - a) * (0.5 - 0.5 * Math.cos(phase)) }; }
    case 'buzzer': { if (effect.pattern === 'off') return { on: false, freq: effect.freq }; if (effect.pattern === 'melody') { const notes = effect.notes || [2637, 2793, 3136, 3520, 3951]; return { on: p < 0.6, freq: notes[Math.floor(p * notes.length) % notes.length] }; } return { on: p < (effect.duty ?? 0.3), freq: effect.freq || 2731 }; }
    case 'servo': { if (effect.pattern === 'fixed') return { angle: effect.angle ?? 90 }; if (effect.pattern === 'keyframes') return { angle: kf(effect.keyframes, p, 'value') }; const a = effect.minDeg ?? 0, b = effect.maxDeg ?? 180; return { angle: a + (b - a) * (0.5 - 0.5 * Math.cos(phase)) }; }
    case 'motor': { if (effect.pattern === 'off') return { speed: 0 }; if (effect.pattern === 'ramp') return { speed: Math.min(1, p * 1.5), angle: p * T * 0.36 * (effect.speed ?? 1) }; return { speed: effect.speed ?? 1, angle: p * T * 0.36 * (effect.speed ?? 1) }; }
    case 'display': case 'uart': { const lines = effect.text || ['Hello', 'SakuraEDA']; if (effect.pattern === 'counter') { const n = Math.floor(t / 100); return { lines: [`${lines[0] || 'count'}: ${n}`] }; } if (effect.pattern === 'scroll') { const per = lines.join('').length; const off = Math.floor(p * per); const s = lines.join('  |  '); return { lines: [s.slice(off, off + 16).padEnd(16, ' ')] }; } const n = Math.max(1, Math.min(lines.length, Math.floor(t / (effect.periodMs / lines.length)) % lines.length + 1)); return { lines: lines.slice(0, n) }; }
    case 'sensor': { const a = effect.min ?? 20, b = effect.max ?? 30; if (effect.pattern === 'fixed') return { value: (a + b) / 2 }; if (effect.pattern === 'ramp') return { value: a + (b - a) * p }; return { value: a + (b - a) * (0.5 - 0.5 * Math.cos(phase)) + Math.sin(t / 120) * (b - a) * 0.04 }; }
    case 'button': { const hold = (effect.holdMs ?? 150) / T; return { pressed: p < hold }; }
    default: return {};
  }
}
function kf(list, p, key) { if (!Array.isArray(list) || !list.length) return 0; const pts = list.map((k) => ({ t: k.t ?? 0, v: k[key] ?? 0 })).sort((a, b) => a.t - b.t); const x = p; let a = pts[0], b = pts[pts.length - 1]; for (let i = 0; i < pts.length - 1; i++) if (x >= pts[i].t && x <= pts[i + 1].t) { a = pts[i]; b = pts[i + 1]; break; } if (b.t === a.t) return a.v; return a.v + (b.v - a.v) * ((x - a.t) / (b.t - a.t)); }
export const hexToRgb = (hex) => { const h = String(hex || '#ffffff').replace('#', ''); const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h; return [parseInt(n.slice(0, 2), 16) || 0, parseInt(n.slice(2, 4), 16) || 0, parseInt(n.slice(4, 6), 16) || 0]; };
export const rgbToHex = ([r, g, b]) => '#' + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
export const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l); const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]); };

/** 生成可嵌入 HTML 的时间线源码（浏览器端实时动画用同一套逻辑） */
export const TIMELINE_SOURCE = `function __kf(list,p,key){if(!Array.isArray(list)||!list.length)return 0;const pts=list.map(k=>({t:k.t??0,v:k[key]??0})).sort((a,b)=>a.t-b.t);const x=p;let a=pts[0],b=pts[pts.length-1];for(let i=0;i<pts.length-1;i++)if(x>=pts[i].t&&x<=pts[i+1].t){a=pts[i];b=pts[i+1];break;}if(b.t===a.t)return a.v;return a.v+(b.v-a.v)*((x-a.t)/(b.t-a.t));}
function __hsl(h,s,l){const a=s*Math.min(l,1-l);const f=n=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1));};const c=v=>Math.max(0,Math.min(255,Math.round(v*255))).toString(16).padStart(2,'0');return '#'+c(f(0))+c(f(8))+c(f(4));}
function __hexToRgb(hex){const h=String(hex||'#ffffff').replace('#','');const n=h.length===3?h.split('').map(c=>c+c).join(''):h;return [parseInt(n.slice(0,2),16)||0,parseInt(n.slice(2,4),16)||0,parseInt(n.slice(4,6),16)||0];}
function __rgbToHex(a){return '#'+a.map(x=>Math.max(0,Math.min(255,Math.round(x))).toString(16).padStart(2,'0')).join('');}
${evalEffect.toString().replace('function evalEffect', 'function evalEffect')}`;

/** 生成一个“效果描述”示例，供固件开发者参考嵌入 */
export function manifestTemplate() {
  return { format: 'lyf-fx/1', board: 'my-board', title: '我的板子效果', effects: [
    { id: 'led1', type: 'led', designator: 'D1', pin: 'GPIO2', pattern: 'blink', periodMs: 500, color: '#ff3b3b' },
    { id: 'oled', type: 'display', designator: 'U2', pattern: 'lines', periodMs: 1500, text: ['Hello Lyf', 'Temp 25.3C', 'WiFi OK'] },
    { id: 'log', type: 'uart', pattern: 'lines', periodMs: 1000, text: ['[BOOT] v1.0', '[I2C] 0x3C ok', '[LOOP] 10Hz'] },
    { id: 'srv', type: 'servo', designator: 'J3', pattern: 'sweep', periodMs: 2000, minDeg: 0, maxDeg: 180 },
  ] };
}
