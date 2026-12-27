// ⚡ 电小樱 · 嘉立创商城（szlcsc）器件搜索客户端
// 数据来源：
//   1. https://so.szlcsc.com/global.html?k=<关键字>  页面内嵌 JSON（Next.js 数据块）
//   2. https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList  → SMT 基础库/扩展库分类与库存
// 这两个都是公开网页接口（非官方 OpenAPI），可能变化；函数做了防御式解析，失败时回退到内置离线目录。
import fs from 'node:fs';
import path from 'node:path';
import { tryJson, ensureDir, uniq } from '../util.js';
import { OFFLINE_CATALOG } from './catalog.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const htmlUnescape = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, '');
const norm = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');

export const ROLE_CATEGORY = {
  resistor: /电阻/, capacitor: /电容/, inductor: /电感/, led: /\bLED\b|发光二极管|灯/i, diode: /二极管/, mosfet: /MOS|场效应|晶体管/i, transistor: /晶体管|三极管|MOS|场效应/,
  ldo: /线性稳压|LDO|稳压器|稳压/i, buck: /DC-DC|降压|开关稳压|电源管理/i, mcu: /单片机|MCU|微控制器|处理器|DSP/i, usb_uart: /USB转|串口|UART|CH340|CP210/i,
  connector: /连接器|排针|排母|插座|端子|_header/i, crystal: /晶振|晶体|谐振/i, switch: /开关|按键|轻触|按钮/i, esd: /ESD|静电|TVS|浪涌/i,
  sensor: /传感器|温度|湿度|加速度|陀螺|IMU|气压|光照|霍尔/i, opamp: /运算放大|运放|比较器/i, interface: /接口|收发|电平转换|CAN|RS485|RS232|以太网/i, relay: /继电器/, fuse: /保险|熔断|PTC/i,
  display: /显示|OLED|LCD|TFT|数码管/i, buzzer: /蜂鸣|扬声器|喇叭/i, battery: /电池|锂电|纽扣/i, any: /./,
};

export class LcscClient {
  constructor({ dataDir, cacheTtlHours = 24, timeoutMs = 20000, offline = false } = {}) {
    this.dataDir = dataDir; this.cacheDir = dataDir ? ensureDir(path.join(dataDir, 'cache', 'parts')) : null;
    this.ttlMs = cacheTtlHours * 3600 * 1000; this.timeoutMs = timeoutMs; this.offline = offline;
    this.mem = new Map(); this.stats = { net: 0, cacheHit: 0, fail: 0 };
  }

  #cacheKey(k) { return path.join(this.cacheDir, k.replace(/[^\w.-]+/g, '_') + '.json'); }
  #cacheGet(k) {
    if (this.mem.has(k)) { const v = this.mem.get(k); if (Date.now() - v.t < this.ttlMs) { this.stats.cacheHit++; return v.v; } }
    if (!this.cacheDir) return null;
    try { const v = JSON.parse(fs.readFileSync(this.#cacheKey(k), 'utf8')); if (Date.now() - v.t < this.ttlMs) { this.mem.set(k, v); this.stats.cacheHit++; return v.v; } } catch { /* miss */ }
    return null;
  }
  #cacheSet(k, v) { const rec = { t: Date.now(), v }; this.mem.set(k, rec); if (this.cacheDir) { try { fs.writeFileSync(this.#cacheKey(k), JSON.stringify(rec)); } catch { /* ignore */ } } }

  async fetchText(url, opts = {}) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal, headers: { 'user-agent': UA, accept: 'text/html,application/json;q=0.9,*/*;q=0.8', 'accept-language': 'zh-CN,zh;q=0.9', ...(opts.headers || {}) } });
      return { status: res.status, text: await res.text() };
    } finally { clearTimeout(timer); }
  }

  /** 关键字搜索（国内站） */
  async search(keyword, { page = 1 } = {}) {
    const kw = String(keyword || '').trim(); if (!kw) return { items: [], source: 'none', total: 0, error: '关键字为空' };
    const key = `s:${kw.toLowerCase()}:${page}`;
    const cached = this.#cacheGet(key); if (cached) return { ...cached, cached: true };
    if (this.offline) return this.#offline(kw);
    try {
      this.stats.net++;
      const { status, text } = await this.fetchText(`https://so.szlcsc.com/global.html?k=${encodeURIComponent(kw)}&page=${page}`);
      if (status !== 200) throw new Error(`HTTP ${status}`);
      const m = text.match(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
      if (!m) throw new Error('页面结构变化：未找到内嵌 JSON');
      const data = tryJson(m[1]); if (!data) throw new Error('内嵌 JSON 解析失败');
      const pp = data?.props?.pageProps; const so = pp?.soData; const recs = so?.searchResult?.productRecordList || [];
      const items = recs.map((r) => normalizeRecord(r)).filter(Boolean);
      const result = { items, total: so?.totalCount ?? items.length, page, pageSize: pp?.paginationInfo?.pageSize ?? 30, pages: pp?.paginationInfo?.countPage ?? 1, source: 'szlcsc', keyword: kw };
      this.#cacheSet(key, result); return result;
    } catch (e) {
      this.stats.fail++;
      const off = this.#offline(kw);
      return { ...off, error: `在线搜索失败：${e.message}（已回退离线目录）`, source: off.items.length ? 'offline' : 'none' };
    }
  }

  /** 按 C 编号精确获取（支持批量，≤20 个） */
  async getByLcsc(lcscIds) {
    const ids = uniq(lcscIds.map((x) => String(x).trim().toUpperCase().replace(/^LCSC[-_]?/, ''))).filter((x) => /^C?\d+$/.test(x)).map((x) => (x.startsWith('C') ? x : 'C' + x));
    const out = []; const missing = [];
    for (const id of ids.slice(0, 20)) {
      const key = `c:${id}`;
      const cached = this.#cacheGet(key);
      if (cached) { out.push(cached); continue; }
      const res = await this.search(id);
      const hit = res.items.find((p) => p.lcsc === id);
      if (hit) { this.#cacheSet(key, hit); out.push(hit); } else missing.push(id);
    }
    return { items: out, missing };
  }

  /** SMT 基础库/扩展库分类 + 库存（JLC 接口） */
  async smtInfo(lcsc) {
    const id = String(lcsc || '').toUpperCase().replace(/^LCSC[-_]?/, ''); if (!/^C\d+$/.test(id)) return null;
    const key = `smt:${id}`; const cached = this.#cacheGet(key); if (cached !== null) return cached;
    if (this.offline) return null;
    try {
      this.stats.net++;
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      const res = await fetch('https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', 'user-agent': UA, 'x-requested-with': 'XMLHttpRequest', origin: 'https://jlcpcb.com', referer: 'https://jlcpcb.com/' }, body: JSON.stringify({ currentPage: 1, pageSize: 10, keyword: id }) });
      clearTimeout(timer);
      const j = await res.json(); const list = j?.data?.componentPageInfo?.list || [];
      const c = list.find((x) => String(x.componentCode || id).toUpperCase() === id) || list[0];
      if (!c) { this.#cacheSet(key, null); return null; }
      const info = { lcsc: id, library: c.componentLibraryType === 'base' ? 'basic' : 'extended', stock: c.stockCount, prices: (c.componentPrices || []).map((p) => ({ min: p.startNumber, max: p.endNumber, usd: p.productPrice })), type: c.componentTypeEn, url: c.lcscGoodsUrl };
      this.#cacheSet(key, info); return info;
    } catch (e) {
      this.stats.fail++;
      const off = OFFLINE_CATALOG.find((p) => p.lcsc === id);
      return off ? { lcsc: id, library: off.library || null, stock: null, source: 'offline' } : null;
    }
  }

  /** 离线目录回退 */
  #offline(kw) {
    const s = kw.toUpperCase();
    const items = OFFLINE_CATALOG.filter((p) => [p.lcsc, p.mpn, p.value, p.category, p.package].join(' ').toUpperCase().includes(s) || s.split(/\s+/).every((t) => [p.mpn, p.value, p.package, p.category].join(' ').toUpperCase().includes(t)));
    return { items: items.map((p) => ({ ...p, source: 'offline' })), total: items.length, source: 'offline', keyword: kw };
  }
}

/** 把商城记录归一化 */
export function normalizeRecord(r) {
  const v = r?.productVO; if (!v?.productCode) return null;
  const params = {}; for (const [k, val] of Object.entries(r.paramLinkedMap || {})) if (val !== null && val !== undefined && val !== '') params[k] = htmlUnescape(String(val)).trim();
  const prices = (v.productPriceList || []).map((p) => ({ min: p.startPurchasedNumber, max: p.endPurchasedNumber > 0 ? p.endPurchasedNumber : Infinity, cny: p.productPrice }));
  const mpn = htmlUnescape(v.productModel || r.lightProductModel || '').trim();
  return {
    lcsc: v.productCode, mpn, manufacturer: htmlUnescape(v.productGradePlateName || '').trim(), category: v.productType || r.lightCatalogName || '', package: v.encapsulationModel || r.lightStandard || '',
    description: htmlUnescape(v.productName || r.lightProductName || '').trim(), intro: (r.lightProductIntro || '').slice(0, 300), params,
    stock: v.validStockNumber ?? v.stockNumber ?? 0, inStock: v.productStockStatus === 'yes' || v.hasStockNow === 'yes', minBuy: v.minBuyNumber || 1, moq: v.productMinEncapsulationNumber || 1, prices,
    unitPrice: prices[0]?.cny ?? null, hot: !!r.isHot, sales: v.recentlySalesCount || 0, smtStock: r.smtStockNumber ?? null, smtLabel: v.smtLabel || null, url: `https://item.szlcsc.com/${v.productId}.html`, image: v.breviaryImageUrl || null, datasheet: v.pdfDESProductId ? `https://atta.szlcsc.com/upload/public/pdf/source/${v.pdfDESProductId}/${v.pdfDESProductId}.pdf` : null,
  };
}

/** 按数量取单价 */
export function priceAt(part, qty = 1) {
  const t = (part.prices || []).find((p) => qty >= p.min && qty <= p.max);
  return t ? t.cny : (part.prices?.[0]?.cny ?? part.unitPrice ?? null);
}
