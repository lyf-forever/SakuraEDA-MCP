// ⚡ 电小樱 · 工程计算器工具（每个计算器一个工具 calc_<id>，外加 calc_list / calc_run）
import { z } from 'zod';
import { tool } from './registry.js';
import { CALCULATORS, runCalculator, listCalculators } from '../core/calculators/index.js';

const TYPE_MAP = { number: z.number().optional(), string: z.string().optional(), array: z.array(z.any()).optional(), boolean: z.boolean().optional() };
tool('calc_list', { title: '计算器列表', group: 'calc', readOnly: true, description: '列出全部工程计算器（分压/LED限流/RC滤波/晶振负载/I2C上拉/运放/ADC前端/走线宽度IPC-2221/过孔载流/阻抗/LDO发热/Buck电感/电池续航…）及其参数', schema: {}, run: () => ({ ok: true, count: CALCULATORS.length, calculators: listCalculators(), tip: '直接调用 calc_<id>，如 calc_trace_width / calc_i2c_pullup' }) });

for (const c of CALCULATORS) {
  const shape = {}; for (const [k, v] of Object.entries(c.inputs)) { let s = TYPE_MAP[v.type] || z.any().optional(); shape[k] = s.describe(`${v.desc}${v.unit ? `(${v.unit})` : ''}`); }
  tool(`calc_${c.id}`, { title: c.title, group: 'calc', readOnly: true, description: `${c.title}：${c.description}`, schema: shape, run: (ctx, a) => { const r = runCalculator(c.id, a); if (r.ok) r.vibe = '🧮 ' + r.summary; return r; } });
}

tool('calc_run', { title: '按 id 运行计算器', group: 'calc', readOnly: true, description: '通用入口：calc_run(id, input)。知道 id 时可用；否则用 calc_list 查看', schema: { id: z.string(), input: z.record(z.any()).optional() }, run: (ctx, a) => runCalculator(a.id, a.input || {}) });
