// ⚡ 电小樱 · 器件选型工具（立创商城实时数据 + 智能评分）
import { z } from 'zod';
import { tool, zz } from './registry.js';
import { smartSelect, findAlternatives, optimizeBom } from '../core/parts/selector.js';
import { priceAt } from '../core/parts/lcsc.js';

tool('part_search', {
  title: '器件搜索（立创商城）', group: 'parts', readOnly: true,
  description: '⚡ 在立创商城实时搜索器件：C 编号 / 型号 / 关键字，返回库存、价格阶梯、封装、关键参数、数据手册链接。网络不可用时回退离线目录（source 字段会标注）。',
  schema: { keyword: z.string().describe('关键字，如 "AMS1117-3.3" / "10k 0603" / "C6186"'), page: z.number().int().min(1).optional(), limit: z.number().int().min(1).max(30).optional() },
  async run(ctx, a) { ctx.hub.track('partsSearched'); const r = await ctx.lcsc.search(a.keyword, { page: a.page || 1 }); const items = r.items.slice(0, a.limit || 10).map((p) => ({ ...p, prices: p.prices?.slice(0, 4), intro: p.intro?.slice(0, 120) })); return { ok: items.length > 0, keyword: a.keyword, source: r.source, error: r.error, total: r.total, page: r.page, pages: r.pages, items, tip: r.source === 'offline' ? '离线目录结果有限，联网后再搜更全' : '用 part_smart_select 做带评分的选型；part_get 批量取详情' }; },
});

tool('part_get', {
  title: '按 C 编号取器件', group: 'parts', readOnly: true,
  description: '按立创 C 编号（最多 20 个）精确获取器件详情：参数、库存、价格、封装、数据手册，并补充 SMT 基础库/扩展库分类与库存。',
  schema: { lcsc: z.array(z.string()).describe('C 编号数组，如 ["C25804","C14663"]'), with_smt: z.boolean().optional().describe('是否查询 SMT 基础/扩展库（默认 true）') },
  async run(ctx, a) { ctx.hub.track('partsSearched'); const r = await ctx.lcsc.getByLcsc(a.lcsc); const items = r.items; if (a.with_smt !== false) await Promise.all(items.map(async (p) => { if (!p.library) { const info = await ctx.lcsc.smtInfo(p.lcsc); if (info) { p.library = info.library; p.smtStock = info.stock; } } })); return { ok: items.length > 0, found: items.length, missing: r.missing, items: items.map((p) => ({ ...p, prices: p.prices?.slice(0, 6) })) }; },
});

tool('part_smart_select', {
  title: '⚡智能选型', group: 'parts', readOnly: true,
  description: '⚡ 按需求规格智能选型：给出角色(role) + 参数(params) + 约束，返回带评分/匹配理由/不匹配项的候选列表，并标注 SMT 基础库（免上料费）。params 键可用英文(resistance/capacitance/voltage/tolerance/power/package/dielectric/output_voltage/current) 或中文商城参数名；值支持 "10k" "≥16V" "±1%" "X7R"。例：role=resistor, params={resistance:"10k", tolerance:"1%"}, package="0603"。',
  schema: { role: z.string().describe('resistor|capacitor|inductor|led|diode|mosfet|transistor|ldo|buck|mcu|usb_uart|connector|crystal|switch|esd|sensor|opamp|interface|relay|fuse|display|buzzer|battery|any'), keyword: z.string().optional().describe('额外/替代搜索关键字（型号系列等）'), params: z.record(z.string()).optional().describe('规格要求'), package: z.string().optional(), manufacturer: z.union([z.string(), z.array(z.string())]).optional(), exclude_manufacturers: z.array(z.string()).optional(), require_stock: z.boolean().optional(), min_stock: z.number().optional(), max_unit_price: z.number().optional(), qty: z.number().optional().describe('采购数量（影响单价），默认 10'), prefer_basic: z.boolean().optional().describe('偏好 SMT 基础库（默认 true）'), max_results: z.number().optional(), pages: z.number().optional().describe('搜索页数 1~3') },
  async run(ctx, a) { ctx.hub.track('partsSearched'); const r = await smartSelect(ctx.lcsc, { role: a.role, keyword: a.keyword, params: a.params, package: a.package, manufacturer: a.manufacturer, excludeManufacturers: a.exclude_manufacturers, requireStock: a.require_stock, minStock: a.min_stock, maxUnitPrice: a.max_unit_price, qty: a.qty, preferBasic: a.prefer_basic, maxResults: a.max_results || 10, pages: a.pages }); r.note = r.source === 'szlcsc' ? '数据来自立创商城实时搜索 + JLCPCB SMT 库分类（海外站接口，国内基础库可能略有差异）' : '离线目录'; r.next = r.ok ? '满意就 sch_place_component(lcsc=...)；想听建议用 ai_consult(mode="selection", 把 candidates 贴进去)' : r.tips; return r; },
});

tool('part_alternatives', {
  title: '替代料查找', group: 'parts', readOnly: true,
  description: '给定一个器件（lcsc 或 mpn+package+category），找同类别同封装、关键参数一致的替代型号（优先 SMT 基础库）。',
  schema: { lcsc: zz.lcsc.optional(), mpn: z.string().optional(), package: z.string().optional(), category: z.string().optional().describe('商城类别，如 贴片电阻'), params: z.record(z.string()).optional(), max_results: z.number().optional() },
  async run(ctx, a) {
    let part = null;
    if (a.lcsc) { const r = await ctx.lcsc.getByLcsc([a.lcsc]); part = r.items[0]; if (!part) return { ok: false, error: `找不到 ${a.lcsc}` }; }
    else part = { lcsc: '', mpn: a.mpn, package: a.package, category: a.category || '', params: a.params || {}, prices: [], stock: 0 };
    const r = await findAlternatives(ctx.lcsc, part, { maxResults: a.max_results || 8, qty: 10 });
    return { ...r, tip: '替代前核对数据手册的引脚/电气参数；用 sch_modify(footprint/supplierId) 可替换原理图里的器件' };
  },
});

tool('bom_optimize', {
  title: 'BOM 成本优化', group: 'parts', readOnly: true,
  description: '输入 BOM 行（lcsc + 位号/数量），统计 SMT 基础库/扩展库、估算上料费，并为扩展库器件推荐可替换的基础库替代料以省钱。可直接把 sch_export(kind="bom") 解析后的行传进来。',
  schema: { lines: z.array(z.object({ lcsc: z.string().optional(), mpn: z.string().optional(), designators: z.array(z.string()).optional(), designator: z.string().optional(), quantity: z.number().optional(), package: z.string().optional(), category: z.string().optional(), params: z.record(z.string()).optional() })).describe('BOM 行'), qty: z.number().optional().describe('贴片板数（默认 5）'), loading_fee_cny: z.number().optional(), suggest_alternatives: z.boolean().optional().describe('为扩展库器件找基础库替代（默认 true）') },
  async run(ctx, a) { const lines = a.lines.map((l) => ({ ...l, designators: l.designators || (l.designator ? [l.designator] : undefined) })); const r = await optimizeBom(ctx.lcsc, lines, { qty: a.qty || 5, loadingFeeCny: a.loading_fee_cny ?? 3 }); if (a.suggest_alternatives === false) r.suggestions = []; r.note = '价格为 JLCPCB 海外站美元价折算（×7.2），仅供参考；上料费规则会变动，以下单页为准'; return r; },
});
