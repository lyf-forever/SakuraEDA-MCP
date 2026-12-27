// ⚡ 电小樱 · 计算器注册表（MCP 工具 calc_run / calc_<id> 的数据源）
import { BASIC_CALCULATORS } from './basic.js';
import { PCB_CALCULATORS, POWER_CALCULATORS } from './pcb.js';

export const CALCULATORS = [...BASIC_CALCULATORS, ...PCB_CALCULATORS, ...POWER_CALCULATORS];
export const CALCULATOR_IDS = CALCULATORS.map((c) => c.id);
const byId = new Map(CALCULATORS.map((c) => [c.id, c]));

/** 统一入口：runCalculator('trace_width', {current:1, thickness_oz:1}) */
export function runCalculator(id, input = {}) {
  const c = byId.get(id);
  if (!c) return { ok: false, id, error: `未知计算器 ${id}，可用：${CALCULATOR_IDS.join(', ')}` };
  try {
    const res = c.run(input || {});
    return { ok: true, id, title: c.title, category: c.category, summary: res.summary, outputs: res.outputs || [], inputs: input, detail: res.detail || {}, warnings: res.warnings || [], suggestions: res.suggestions || [] };
  } catch (e) {
    const missing = Object.entries(c.inputs).filter(([k, v]) => v.required && (input?.[k] === undefined || input?.[k] === null || input?.[k] === '')).map(([k]) => k);
    return { ok: false, id, title: c.title, error: e.message, missing, inputs: c.inputs };
  }
}

export function listCalculators() { return CALCULATORS.map((c) => ({ id: c.id, title: c.title, category: c.category, description: c.description, inputs: Object.fromEntries(Object.entries(c.inputs).map(([k, v]) => [k, { type: v.type, unit: v.unit, desc: v.desc, required: v.required !== false }])) })); }
export { BASIC_CALCULATORS, PCB_CALCULATORS, POWER_CALCULATORS };
