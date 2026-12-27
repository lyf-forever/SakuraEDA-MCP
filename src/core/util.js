// ⚡ 电小樱 · 通用工具函数（无外部依赖）
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/** 单位换算：EDA 原理图坐标单位 10mil，PCB 坐标单位 mil */
export const MM_TO_MIL = 39.37007874015748;
export const mmToMil = (mm) => mm * MM_TO_MIL;
export const milToMm = (mil) => mil / MM_TO_MIL;
export const mmToSch = (mm) => (mm * MM_TO_MIL) / 10; // mm → 10mil
export const schToMm = (u) => (u * 10) / MM_TO_MIL;
export const r = (v, n = 4) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(n)) : v);

/** 工程记数法解析："10k"→10000, "4.7u"→4.7e-6, "100n"→1e-7, "1M"→1e6, "2R2"→2.2 */
export function parseSi(text) {
  if (typeof text === 'number') return text;
  if (!text) return NaN;
  let s = String(text).trim().replace(/Ω|ohm/gi, '').replace(/µ|μ/g, 'u').replace(/_/g, '').replace(/^[±+\s]+/, '');
  const isPercent = /%$/.test(s); if (isPercent) s = s.replace(/%$/, '');
  // 电阻 R 记数法：2R2 / 0R1 / 4R7
  const rm = s.match(/^(-?\d+)[Rr](\d+)$/);
  if (rm) return Number(rm[1] + '.' + rm[2]);
  const m = s.match(/^(-?\d*\.?\d+)\s*([fFpPnNuUmMkKgGtT]?)([A-Za-zΩ]*)$/);
  if (!m) return Number(s) * (isPercent ? 0.01 : 1);
  const num = Number(m[1]);
  const unit = (m[2] || '').toLowerCase();
  const mult = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, '': 1, k: 1e3, g: 1e9, t: 1e12 }[unit];
  if (mult === undefined) return NaN;
  // "1m" 在电阻语境是毫(1e-3)，但 "1M" 是兆 —— 已通过 lowercase 合并，这里区分大小写处理 M/m
  if (m[2] === 'M') return num * 1e6 * (isPercent ? 0.01 : 1);
  return num * mult * (isPercent ? 0.01 : 1);
}

/** 把数值格式化为工程记数法（带单位后缀） */
export function fmtSi(v, unit = '', digits = 3) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  const table = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'u'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
  for (const [m, s] of table) {
    if (a >= m && a < m * 1000) {
      let n = v / m;
      n = Number(n.toPrecision(digits));
      return `${n}${s}${unit}`;
    }
  }
  return `${v}${unit}`;
}

export const uid = (len = 8) => Math.random().toString(36).slice(2, 2 + len);
export const nowIso = () => new Date().toISOString();
export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/** 简易字符串相似度（0~1），用于 fuzzy 匹配 */
export function similarity(a, b) {
  a = String(a || '').toLowerCase().trim(); b = String(b || '').toLowerCase().trim();
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.9;
  const dp = new Array(b.length + 1).fill(0);
  for (let i = 0; i <= b.length; i++) dp[i] = i;
  for (let i = 1; i <= a.length; i++) {
    let prev = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
    dp[0] = i;
  }
  return 1 - dp[b.length] / Math.max(a.length, b.length);
}

/** 从任意对象里安全取值 */
export function pick(obj, keys) { const o = {}; for (const k of keys) if (obj && obj[k] !== undefined) o[k] = obj[k]; return o; }

export class AppError extends Error {
  constructor(message, code = 'APP_ERROR', extra = {}) { super(message); this.name = 'AppError'; this.code = code; Object.assign(this, extra); }
}

/** JSON 安全解析 */
export function tryJson(s, dflt = null) { try { return JSON.parse(s); } catch { return dflt; } }

/** 确保目录存在 */
export function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

/** 数据目录（用户级）：~/.lceda-mcp */
export function defaultDataDir() { return path.join(os.homedir(), '.lceda-mcp'); }

/** 项目产物目录 */
export function artifactsDir(dataDir, project = 'default') {
  const p = path.join(dataDir, 'artifacts', project.replace(/[^\w.-]+/g, '_'));
  return ensureDir(p);
}

/** 文件名安全化 */
export const safeName = (s) => String(s || 'unnamed').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80);

/** 把 base64 写入文件 */
export function writeB64(file, b64) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(b64, 'base64')); return file; }

/** 读文件为 base64 */
export function readB64(file) { return fs.readFileSync(file).toString('base64'); }

/** MIME 嗅探（图片/文档） */
export function sniffMime(buf) {
  if (!buf || buf.length < 4) return 'application/octet-stream';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49) return 'image/gif';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x25 && buf[1] === 0x50) return 'application/pdf';
  if (buf.slice(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf.slice(0, 5).toString('latin1') === '<svg ') return 'image/svg+xml';
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'application/zip';
  return 'application/octet-stream';
}

/** data URL */
export function dataUrl(mime, b64) { return `data:${mime};base64,${b64}`; }

/** 终端是否支持彩色 */
export function supportsColor() { return !!process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb'; }

/** 简易 ANSI 颜色（无依赖） */
const c = supportsColor();
export const C = {
  reset: c ? '\x1b[0m' : '', bold: c ? '\x1b[1m' : '', dim: c ? '\x1b[2m' : '',
  red: c ? '\x1b[31m' : '', green: c ? '\x1b[32m' : '', yellow: c ? '\x1b[33m' : '', blue: c ? '\x1b[34m' : '',
  magenta: c ? '\x1b[35m' : '', cyan: c ? '\x1b[36m' : '', white: c ? '\x1b[37m' : '',
  pink: c ? '\x1b[38;5;213m' : '', violet: c ? '\x1b[38;5;135m' : '', lime: c ? '\x1b[38;5;118m' : '', orange: c ? '\x1b[38;5;208m' : '',
  bgNight: c ? '\x1b[48;5;17m' : '', bgPink: c ? '\x1b[48;5;212m' : '',
};

export function stripAnsi(s) { return String(s).replace(/\x1b\[[0-9;]*m/g, ''); }

/** 简单模板 */
export function tpl(s, vars) { return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : `{${k}}`)); }

/** 归一化网络名用于匹配 */
export const normNet = (s) => String(s || '').trim().toUpperCase().replace(/^NET-/,'');

export function uniq(arr) { return [...new Set(arr)]; }
export function groupBy(arr, fn) { const m = new Map(); for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }
export function sum(arr, fn = (x) => x) { return arr.reduce((a, x) => a + (fn(x) || 0), 0); }
export function avg(arr, fn = (x) => x) { return arr.length ? sum(arr, fn) / arr.length : 0; }

/** 可复现伪随机（mulberry32），保证布局/动画结果可重现 */
export function rng(seed) {
  let a = (typeof seed === 'string' ? [...seed].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) : seed) >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
