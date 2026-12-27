// ⚡ 电小樱 · 智能选型引擎
// 输入“需求规格”（角色 + 参数 + 约束），输出带评分与理由的候选列表。可解释、可复现。
import { ROLE_CATEGORY, priceAt } from './lcsc.js';
import { compareSpec, specToKeyword, specKey, getSpec } from './specs.js';

const W = { param: 40, package: 10, stock: 15, price: 10, library: 10, popularity: 5, lifecycle: 10 };

/** 参数键别名：用户/AI 可能用的英文键 → 规格键 */
const ALIAS = { value: 'value', resistance: 'resistance', r: 'resistance', capacitance: 'capacitance', c: 'capacitance', voltage: 'voltage', vrating: 'voltage', vrm: 'voltage', tolerance: 'tolerance', power: 'power', current: 'current', dielectric: 'dielectric', package: 'package', footprint: 'package', size: 'package' };

/**
 * 智能选型
 * @param client LcscClient
 * @param spec {role, keyword?, params?, package?, manufacturer?, excludeManufacturers?, requireStock?, minStock?, maxUnitPrice?, qty?, preferBasic?, maxResults?, page?}
 */
export async function smartSelect(client, spec = {}) {
  const role = String(spec.role || 'any').toLowerCase();
  const params = { ...(spec.params || {}) };
  if (spec.package) params.package = spec.package;
  const keyword = spec.keyword || specToKeyword(role, params);
  const pages = Math.min(Number(spec.pages || 1), 3);
  let items = []; let source = 'none'; let error = null; let total = 0;
  for (let p = 1; p <= pages; p++) { const res = await client.search(keyword, { page: p }); items = items.concat(res.items); source = res.source; total = res.total; error = error || res.error; if (res.items.length < 5) break; }
  // 去重
  const seen = new Set(); items = items.filter((x) => (x.lcsc && !seen.has(x.lcsc) ? seen.add(x.lcsc) : false));
  // 角色类别过滤
  const catRe = ROLE_CATEGORY[role] || ROLE_CATEGORY.any;
  let filtered = items.filter((x) => catRe.test(`${x.category} ${x.description} ${x.mpn}`) || role === 'any');
  const catFilteredOut = items.length - filtered.length;
  // 制造商过滤
  if (spec.manufacturer) { const ms = [].concat(spec.manufacturer).map((s) => s.toLowerCase()); filtered = filtered.filter((x) => ms.some((m) => x.manufacturer.toLowerCase().includes(m))); }
  if (spec.excludeManufacturers) { const xs = [].concat(spec.excludeManufacturers).map((s) => s.toLowerCase()); filtered = filtered.filter((x) => !xs.some((m) => x.manufacturer.toLowerCase().includes(m))); }
  const qty = Number(spec.qty || 10);
  // 评分
  const scored = filtered.map((p) => scorePart(p, params, { qty, preferBasic: spec.preferBasic !== false }));
  // 硬约束
  const hard = scored.filter((s) => { const p = s.part; if (spec.requireStock !== false && !(p.inStock || p.stock > 0)) return false; if (spec.minStock && p.stock < spec.minStock) return false; if (spec.maxUnitPrice && (priceAt(p, qty) ?? 9e9) > spec.maxUnitPrice) return false; return s.hardOk; });
  hard.sort((a, b) => b.score.total - a.score.total);
  // SMT 基础库信息（补充前 N 个）
  const top = hard.slice(0, Number(spec.maxResults || 10));
  await Promise.all(top.slice(0, 12).map(async (s) => { if (!s.part.library) { const info = await client.smtInfo(s.part.lcsc); if (info) { s.part.library = info.library; s.part.smtStock = info.stock; } } }));
  for (const s of top) { if (s.part.library === 'basic') s.score.total += 0; s.reasons = reasonsFor(s, params, spec); }
  top.sort((a, b) => b.score.total - a.score.total);
  return {
    ok: top.length > 0, role, keyword, source, error, total, scanned: items.length, afterCategory: filtered.length, catFilteredOut,
    best: top[0] ? top[0].part : null,
    candidates: top.map((s) => ({ lcsc: s.part.lcsc, mpn: s.part.mpn, manufacturer: s.part.manufacturer, package: s.part.package, description: s.part.description, params: s.part.params, stock: s.part.stock, unitPrice: priceAt(s.part, qty), priceAtQty: qty, library: s.part.library || null, score: Math.round(s.score.total), match: s.reasons.match, mismatches: s.reasons.mismatches, url: s.part.url, datasheet: s.part.datasheet, verified: !!s.part.verified, source: s.part.source || source })),
    rejected: hard.length === 0 ? scored.sort((a, b) => b.score.total - a.score.total).slice(0, 5).map((s) => ({ lcsc: s.part.lcsc, mpn: s.part.mpn, why: s.reasons?.mismatches || s.hardReasons || [] })) : undefined,
    tips: tipsFor(role, params, hard.length, catFilteredOut, source),
  };
}

export function scorePart(p, params, { qty = 10, preferBasic = true } = {}) {
  const s = { param: 0, package: 0, stock: 0, price: 0, library: 0, popularity: 0, lifecycle: 0 };
  const matches = []; const mismatches = []; const hardReasons = [];
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  let paramN = 0, paramOk = 0;
  for (const [k, want] of entries) {
    const key = ALIAS[k] || k;
    if (key === 'package') continue;
    paramN++;
    const r = compareSpec(p, key, want);
    if (r.ok) { paramOk++; matches.push(`${k}: ${r.detail || want}`); } else { mismatches.push(`${k}: ${r.detail}`); }
  }
  s.param = paramN ? (paramOk / paramN) * W.param : W.param * 0.5;
  const isCoreParam = (k) => /resistance|capacitance|inductance|output_voltage|current|voltage|package|frequency|value/.test(specKey(k));
  for (const [k, want] of entries) if (isCoreParam(k) && !compareSpec(p, ALIAS[k] || k, want).ok) hardReasons.push(`${k}=${want} 不满足`);
  if (params.package) { const r = compareSpec(p, 'package', params.package); s.package = r.ok ? W.package : 0; (r.ok ? matches : mismatches).push(`package: ${p.package}${r.ok ? '' : ` ≠ ${params.package}`}`); }
  s.stock = p.stock >= 1e6 ? W.stock : p.stock >= 1e5 ? W.stock * 0.8 : p.stock >= 1e4 ? W.stock * 0.6 : p.stock > 0 ? W.stock * 0.3 : 0;
  const price = priceAt(p, qty);
  if (price !== null && price !== undefined) { const ref = referencePrice(p); s.price = price <= ref * 0.6 ? W.price : price <= ref * 1.2 ? W.price * 0.8 : price <= ref * 2.5 ? W.price * 0.5 : W.price * 0.2; }
  if (p.library === 'basic') s.library = W.library; else if (p.library === 'extended') s.library = preferBasic ? W.library * 0.3 : W.library * 0.6; else s.library = W.library * 0.6;
  s.popularity = p.hot ? W.popularity : p.sales > 1000 ? W.popularity * 0.7 : W.popularity * 0.4;
  s.lifecycle = /EOL|停产|inactive/i.test(JSON.stringify(p.params || {})) ? 0 : W.lifecycle;
  return { part: p, score: { ...s, total: Object.values(s).reduce((a, b) => a + b, 0) }, hardOk: hardReasons.length === 0, hardReasons, matches, mismatches };
}

function referencePrice(p) {
  const cat = p.category || '';
  if (/电阻/.test(cat)) return 0.002; if (/电容/.test(cat)) return 0.01; if (/电感/.test(cat)) return 0.03; if (/LED|二极管/.test(cat)) return 0.02; if (/MOS|晶体管/.test(cat)) return 0.05; if (/LDO|稳压|DC-DC/.test(cat)) return 0.8; if (/单片机|MCU/.test(cat)) return 6; return 1;
}

function reasonsFor(s, params, spec) {
  const match = [...s.matches]; const mismatches = [...s.mismatches];
  if (s.part.library === 'basic') match.push('SMT 基础库（免上料费）'); else if (s.part.library === 'extended') mismatches.push('SMT 扩展库（每种约 ¥3 上料费）');
  if (s.part.stock >= 1e5) match.push(`库存充足 ${s.part.stock}`); else if (s.part.stock <= 0) mismatches.push('无库存');
  if (s.part.hot) match.push('热门料');
  if (s.part.verified) match.push('C 编号已核实');
  return { match, mismatches };
}

function tipsFor(role, params, n, catFilteredOut, source) {
  const tips = [];
  if (n === 0) tips.push('没有候选满足全部硬约束：可放宽 package/库存/价格，或改用 keyword 指定型号系列（如 "0603WAF" / "CL10" / "GRM"）');
  if (catFilteredOut > 20) tips.push(`按类别过滤掉了 ${catFilteredOut} 条非${role}结果，说明关键字较宽泛，建议加上参数值（如 10k 0603）`);
  if (source === 'offline') tips.push('当前为离线目录（网络不可用或接口变化），结果有限，联网后再试');
  if (!params.package) tips.push('未指定封装：建议给出 0402/0603/0805 以缩小范围并方便贴片');
  if (params.package === '0402' && !params.tolerance) tips.push('0402 手焊困难，原型阶段建议 0603');
  return tips;
}

/** 替代料：同类别、同封装、关键参数一致的其它型号 */
export async function findAlternatives(client, part, { maxResults = 8, qty = 10 } = {}) {
  if (!part) return { ok: false, error: '缺少器件' };
  const keyParams = ['resistance', 'capacitance', 'inductance', 'output_voltage', 'current', 'voltage', 'package', 'dielectric', 'frequency'];
  const want = {}; for (const k of keyParams) { const g = getSpec(part, k); if (g) want[k] = g.raw; }
  const keyword = Object.values(part.params || {}).slice(0, 2).map((v) => String(v).replace(/[±<>≥≤~\s]/g, '')).join(' ') + ' ' + (part.package || '');
  const res = await client.search(keyword);
  const cat = part.category || '';
  const cands = res.items.filter((x) => x.lcsc !== part.lcsc && (x.category === cat || x.category.includes(cat.replace(/\(.*\)/, '')) || cat.includes(x.category)));
  const scored = cands.map((p) => scorePart(p, want, { qty })).filter((s) => s.hardOk).sort((a, b) => b.score.total - a.score.total).slice(0, maxResults);
  await Promise.all(scored.slice(0, 8).map(async (s) => { if (!s.part.library) { const info = await client.smtInfo(s.part.lcsc); if (info) s.part.library = info.library; } }));
  return { ok: true, part: { lcsc: part.lcsc, mpn: part.mpn, package: part.package, params: part.params, library: part.library || null }, keyword, alternatives: scored.map((s) => ({ lcsc: s.part.lcsc, mpn: s.part.mpn, manufacturer: s.part.manufacturer, package: s.part.package, params: s.part.params, stock: s.part.stock, unitPrice: priceAt(s.part, qty), library: s.part.library || null, score: Math.round(s.score.total), match: s.matches, url: s.part.url, source: s.part.source || res.source })) };
}

/** BOM 优化：统计基础/扩展库，给出替换为同等基础库器件的建议与费用估算 */
export async function optimizeBom(client, lines, { qty = 5, loadingFeeCny = 3, extendedMinQty = 20 } = {}) {
  const out = { ok: true, lines: [], cost: { partsCny: 0, loadingFeeCny: 0, totalCny: 0 }, extendedTypes: 0, basicTypes: 0, suggestions: [] };
  for (const l of lines) {
    const lcsc = String(l.lcsc || l.LCSC || l.supplierId || '').toUpperCase(); const designators = [].concat(l.designators || l.designator || []).flat(); const count = Number(l.quantity || designators.length || 1);
    if (!/^C\d+$/.test(lcsc)) { out.lines.push({ ...l, library: null, note: '无 C 编号（可能是通用件/连接器/DNP）' }); continue; }
    const info = await client.smtInfo(lcsc);
    const lib = info?.library || l.library || null;
    const unit = info?.prices?.find((p) => qty * count >= p.min)?.usd ?? null;
    const partCost = unit ? unit * 7.2 * count * qty : 0;
    let loading = 0; let effectiveCount = count;
    if (lib === 'extended') { loading = loadingFeeCny; out.extendedTypes++; if (count * qty < extendedMinQty) { effectiveCount = Math.ceil(extendedMinQty / qty); } }
    else if (lib === 'basic') out.basicTypes++;
    out.cost.partsCny += partCost; out.cost.loadingFeeCny += loading;
    out.lines.push({ lcsc, mpn: l.mpn || l.name || info?.type, designators, quantity: count, library: lib, stock: info?.stock ?? null, loadingFeeCny: loading, partCostCny: partCost ? Number(partCost.toFixed(3)) : null, minQtyNote: effectiveCount !== count ? `扩展库不足 ${extendedMinQty} 个，按 ${effectiveCount * qty} 个备料` : undefined });
    if (lib === 'extended' && l.mpn) {
      const alt = await findAlternatives(client, { lcsc, mpn: l.mpn, category: l.category || '', package: l.package, params: l.params || {} }, { maxResults: 3, qty });
      const basicAlt = alt.alternatives?.filter((a) => a.library === 'basic');
      if (basicAlt?.length) out.suggestions.push({ lcsc, mpn: l.mpn, replaceWith: basicAlt[0], savingCny: loadingFeeCny, reason: `换基础库 ${basicAlt[0].mpn}(C${basicAlt[0].lcsc.replace('C', '')}) 可省上料费` });
    }
  }
  out.cost.totalCny = Number((out.cost.partsCny + out.cost.loadingFeeCny).toFixed(2));
  out.cost.partsCny = Number(out.cost.partsCny.toFixed(2));
  out.summary = `${out.basicTypes} 种基础库 + ${out.extendedTypes} 种扩展库；上料费约 ¥${out.cost.loadingFeeCny}${out.suggestions.length ? `，可优化 ${out.suggestions.length} 种` : ''}`;
  return out;
}
