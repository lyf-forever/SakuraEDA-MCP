// ⚡ 电小樱 · BOM CSV 解析（兼容立创EDA导出的 csv / xlsx 内嵌 csv）
import fs from 'node:fs';

export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}

const COLS = [
  ['lcsc', /^(lcsc|supplier.?part|supplier.?id|供应商编号|供应商料号|商品编号|c编号|c 编号|lcsc编号|物料编号)/i],
  ['designators', /^(designator|位号|元件标号|器件|designators)/i],
  ['mpn', /^(name|device|manufacturer.?part|mpn|制造商型号|元件名称|名称|器件名称)/i],
  ['footprint', /^(footprint|package|封装|封装名称)/i],
  ['quantity', /^(quantity|qty|数量|元件数量)/i],
  ['manufacturer', /^(manufacturer|制造商|品牌)/i],
  ['value', /^(value|值|参数|comment)/i],
  ['description', /^(description|描述|功能描述)/i],
];
/** 把 CSV 表格转成 bom_optimize 需要的行 */
export function bomFromRows(rows) {
  if (!rows.length) return [];
  let hi = rows.findIndex((r) => r.some((c) => COLS.some(([, re]) => re.test(c))));
  if (hi < 0) hi = 0; const header = rows[hi]; const map = {}; header.forEach((h, i) => { for (const [k, re] of COLS) if (map[k] === undefined && re.test(h)) map[k] = i; });
  return rows.slice(hi + 1).map((r) => { const g = (k) => (map[k] !== undefined ? String(r[map[k]] ?? '').trim() : ''); const des = g('designators').split(/[\s,，;]+/).filter(Boolean); const q = parseInt(g('quantity'), 10) || des.length || 1; return { lcsc: g('lcsc').replace(/^LCSC[-_]?/i, '').toUpperCase(), mpn: g('mpn'), designators: des, quantity: q, footprint: g('footprint'), category: '', params: {}, package: g('footprint'), manufacturer: g('manufacturer'), value: g('value'), description: g('description') }; });
}
export function parseCsvFile(file) { const text = decodeBuffer(fs.readFileSync(file)); return bomFromRows(parseCsv(text)); }
export function decodeBuffer(buf) { // UTF-8 / GBK 兜底（立创导出 csv 常为 UTF-8 BOM 或 GBK）
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le');
  let text = buf.toString('utf8'); if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!/[\ufffd]/.test(text)) return text;
  try { return new TextDecoder('gbk').decode(buf); } catch { return text; }
}
