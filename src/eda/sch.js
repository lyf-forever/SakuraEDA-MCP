// ⚡ 电小樱 · 原理图模板（在 EDA 内执行）。坐标单位：10mil（工具层负责 mm 换算）
import { make } from './build.js';
import { PRELUDE } from './prelude.js';

/** 放置器件（支持批量）。单个：{lcsc|name, designator, x, y, rotation, value...}；批量：{items:[...]} */
export const T_schPlace = make('T_schPlace', `
const c = await ctx();
const o = await openSchPage(A, c);
const items = Array.isArray(A.items) ? A.items : [A];
if (!items.length) throw new Error('没有要放置的器件');
if (items.length > 30) throw new Error('单次最多放置 30 个器件，请分批');
const stepX = A.stepX || 500, stepY = A.stepY || 320, cols = A.cols || 4;
const originX = A.originX === undefined ? 400 : A.originX, originY = A.originY === undefined ? 300 : A.originY;
const existing = (await eda.sch_PrimitiveComponent.getAll()).map((e) => ({ x: e.getState_X(), y: e.getState_Y() }));
let slotIdx = 0;
function nextSlot() {
  for (let tries = 0; tries < 600; tries++) {
    const i = slotIdx++; const col = i % cols, row = Math.floor(i / cols);
    const x = originX + col * stepX, y = originY + row * stepY;
    if (!existing.some((p) => Math.abs(p.x - x) < stepX * 0.45 && Math.abs(p.y - y) < stepY * 0.45)) return { x, y };
  }
  return { x: originX + (slotIdx % cols) * stepX, y: originY + Math.floor(slotIdx / cols) * stepY };
}
const results = [];
for (const item of items) {
  try {
    const devs = await findDevice(item);
    if (!devs.length) { results.push({ ok: false, query: item, error: 'EDA 系统库中找不到该器件（检查 C 编号或关键字）' }); continue; }
    const dev = devs[0];
    const pos = (item.x !== undefined && item.y !== undefined) ? { x: item.x, y: item.y } : (item.slot ? { x: originX + (item.slot % cols) * stepX, y: originY + Math.floor(item.slot / cols) * stepY } : nextSlot());
    const comp = await eda.sch_PrimitiveComponent.create(dev, pos.x, pos.y, item.subPart || undefined, item.rotation === undefined ? 0 : item.rotation, !!item.mirror, item.addToBom !== false, item.addToPcb !== false);
    if (!comp) { results.push({ ok: false, query: item, error: 'create 返回空：符号不可用', candidates: devs.slice(0, 5).map(devBrief) }); continue; }
    const id = comp.getState_PrimitiveId();
    let modError = null;
    const mod = {};
    if (item.designator) mod.designator = String(item.designator);
    if (item.footprint) mod.footprint = { name: item.footprint };
    if (item.supplierId) mod.supplierId = item.supplierId;
    if (item.manufacturerId) mod.manufacturerId = item.manufacturerId;
    if (item.name) mod.name = item.name;
    const other = {};
    if (item.value !== undefined && item.value !== null && item.value !== '') other.Value = String(item.value);
    for (const [k, v] of Object.entries(item.attributes || {})) other[k] = v;
    if (Object.keys(other).length) mod.otherProperty = other;
    if (Object.keys(mod).length) { try { await eda.sch_PrimitiveComponent.modify(id, mod); } catch (e) { modError = errMsg(e); } }
    const fresh = await eda.sch_PrimitiveComponent.get([id]);
    const cc = (fresh && fresh[0]) || comp;
    const pins = await pinsOf(id);
    results.push(Object.assign({ ok: true, pins, device: devBrief(dev), modError }, briefSch(cc)));
  } catch (e) { results.push({ ok: false, query: item, error: errMsg(e) }); }
}
out.page = o.page.name; out.board = o.board.name;
out.placed = results.filter((x) => x.ok).length; out.failed = results.filter((x) => !x.ok).length; out.results = results;
if (has(eda.sch_Document, 'waitForAllDocsConsistent') && A.consistent) { try { await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 20000 }); } catch (e) {} }
return out;
`);

/** 读取器件（可带引脚几何） */
export const T_schGetComponents = make('T_schGetComponents', `
const c = await ctx();
const o = await openSchPage(A, c);
let comps = await eda.sch_PrimitiveComponent.getAll(A.type || undefined, !!A.allPages);
if (Array.isArray(A.designators) && A.designators.length) {
  const want = new Set(A.designators.map((d) => String(d).toUpperCase()));
  comps = comps.filter((x) => want.has(String(x.getState_Designator()).toUpperCase()));
}
const max = A.limit || 80;
const withPins = A.withPins !== false;
const list = [];
for (const comp of comps.slice(0, max)) {
  const b = briefSch(comp);
  if (withPins) { try { b.pins = await pinsOf(b.id); } catch (e) { b.pinsError = errMsg(e); } }
  list.push(b);
}
out.page = o.page.name; out.total = comps.length; out.returned = list.length; out.components = list;
return out;
`);

/** 读取导线 */
export const T_schGetWires = make('T_schGetWires', `
const c = await ctx();
const o = await openSchPage(A, c);
const wires = await eda.sch_PrimitiveWire.getAll(A.net || undefined);
out.page = o.page.name; out.total = wires.length;
out.wires = wires.slice(0, A.limit || 400).map((w) => { const b = briefWire(w); try { b.line = JSON.parse(JSON.stringify(b.line)); } catch (e) {} return b; });
return out;
`);

/** 创建导线。A.polylines: [[x,y,x,y,...], ...]；或 A.points: [x,y,...]。每段须水平/垂直。 */
export const T_schWireCreate = make('T_schWireCreate', `
const c = await ctx();
const o = await openSchPage(A, c);
const polys = Array.isArray(A.polylines) ? A.polylines : (A.points ? [A.points] : []);
if (!polys.length) throw new Error('缺少导线坐标');
const results = [];
for (const pts of polys) {
  if (!Array.isArray(pts) || pts.length < 4 || pts.length % 2 !== 0) { results.push({ ok: false, error: '坐标数组必须为偶数个数字', points: pts }); continue; }
  const flat = pts.map(Number);
  try { const w = await eda.sch_PrimitiveWire.create(flat, A.net || undefined); results.push(Object.assign({ ok: true }, w ? briefWire(w) : { warning: 'create 返回空' })); }
  catch (e) { results.push({ ok: false, error: errMsg(e), points: flat }); }
}
out.page = o.page.name; out.created = results.filter((x) => x.ok).length; out.results = results;
return out;
`);

/** 放置网络标识（电源/地） */
export const T_schNetFlag = make('T_schNetFlag', `
const c = await ctx();
const o = await openSchPage(A, c);
const items = Array.isArray(A.items) ? A.items : [A];
const results = [];
for (const it of items) {
  try {
    const kind = it.kind || 'Power';
    const f = await eda.sch_PrimitiveComponent.createNetFlag(kind, String(it.net), it.x, it.y, it.rotation === undefined ? 0 : it.rotation, !!it.mirror);
    results.push(Object.assign({ ok: true }, f ? briefSch(f) : { warning: '返回空' }));
  } catch (e) { results.push({ ok: false, error: errMsg(e), item: it }); }
}
out.page = o.page.name; out.results = results; out.created = results.filter((x) => x.ok).length;
return out;
`);

/** 创建网络标签 */
export const T_schNetLabel = make('T_schNetLabel', `
const c = await ctx();
const o = await openSchPage(A, c);
const items = Array.isArray(A.items) ? A.items : [A];
const results = [];
for (const it of items) {
  try { const l = await eda.sch_PrimitiveAttribute.createNetLabel(it.x, it.y, String(it.net)); results.push({ ok: true, net: it.net, x: it.x, y: it.y, id: l ? l.getState_PrimitiveId() : null }); }
  catch (e) { results.push({ ok: false, error: errMsg(e), item: it }); }
}
out.page = o.page.name; out.results = results;
return out;
`);

/** 创建文本 */
export const T_schText = make('T_schText', `
const c = await ctx();
const o = await openSchPage(A, c);
const items = Array.isArray(A.items) ? A.items : [A];
out.results = [];
for (const it of items) {
  try { const t = await eda.sch_PrimitiveText.create(it.x, it.y, String(it.text), it.rotation || 0, it.color || null, null, it.fontSize || null, !!it.bold, !!it.italic, false, it.align === undefined ? null : it.align); out.results.push({ ok: true, id: t ? t.getState_PrimitiveId() : null }); }
  catch (e) { out.results.push({ ok: false, error: errMsg(e) }); }
}
out.page = o.page.name;
return out;
`);

/** 删除器件 / 导线（支持按位号） */
export const T_schDelete = make('T_schDelete', `
const c = await ctx();
const o = await openSchPage(A, c);
out.deleted = { components: 0, wires: 0 };
try {
  let ids = Array.isArray(A.componentIds) ? A.componentIds.slice() : [];
  if (Array.isArray(A.designators) && A.designators.length) {
    const want = new Set(A.designators.map((d) => String(d).toUpperCase()));
    const comps = await eda.sch_PrimitiveComponent.getAll();
    ids = ids.concat(comps.filter((x) => want.has(String(x.getState_Designator()).toUpperCase())).map((x) => x.getState_PrimitiveId()));
  }
  if (A.wireIds) {
    const wid = Array.isArray(A.wireIds) ? A.wireIds : [A.wireIds];
    await eda.sch_PrimitiveWire.delete(wid); out.deleted.wires = wid.length;
  }
  if (ids.length) { await eda.sch_PrimitiveComponent.delete([...new Set(ids)]); out.deleted.components = new Set(ids).size; }
} catch (e) { out.ok = false; out.error = errMsg(e); }
out.page = o.page.name;
return out;
`);

/** 批量修改器件属性/位置。changes: [{designator|id, x, y, rotation, mirror, designator(new via designatorNew), value, footprint, supplierId, addIntoBom, addIntoPcb, attributes}] */
export const T_schModify = make('T_schModify', `
const c = await ctx();
const o = await openSchPage(A, c);
const changes = Array.isArray(A.changes) ? A.changes : [A];
const all = await eda.sch_PrimitiveComponent.getAll();
const byDes = new Map(all.map((x) => [String(x.getState_Designator()).toUpperCase(), x]));
const results = [];
for (const ch of changes) {
  let comp = ch.id ? all.find((x) => x.getState_PrimitiveId() === ch.id) : (ch.designator ? byDes.get(String(ch.designator).toUpperCase()) : null);
  if (!comp) { results.push({ ok: false, designator: ch.designator, error: '找不到器件' }); continue; }
  const mod = {};
  for (const k of ['x', 'y', 'rotation', 'mirror', 'addIntoBom', 'addIntoPcb', 'name', 'supplierId', 'manufacturerId', 'manufacturer', 'supplier']) if (ch[k] !== undefined) mod[k] = ch[k];
  if (ch.designatorNew) mod.designator = String(ch.designatorNew);
  if (ch.footprint) mod.footprint = { name: ch.footprint };
  const other = {};
  if (ch.value !== undefined) other.Value = String(ch.value);
  for (const [k, v] of Object.entries(ch.attributes || {})) other[k] = v;
  if (Object.keys(other).length) mod.otherProperty = other;
  try { await eda.sch_PrimitiveComponent.modify(comp.getState_PrimitiveId(), mod); results.push({ ok: true, designator: ch.designatorNew || ch.designator, changes: Object.keys(mod) }); }
  catch (e) { results.push({ ok: false, designator: ch.designator, error: errMsg(e) }); }
}
out.page = o.page.name; out.modified = results.filter((x) => x.ok).length; out.results = results;
return out;
`);

/** 原理图 DRC */
export const T_schDrc = make('T_schDrc', `
const c = await ctx();
const o = await openSchPage(A, c);
try { await eda.sch_Document.save(); } catch (e) {}
if (has(eda.sch_Document, 'waitForAllDocsConsistent')) { try { await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 30000 }); } catch (e) {} } else await sleep(1500);
let res;
try { res = A.relaxed ? await eda.sch_Drc.check(false, false, true) : await eda.sch_Drc.check(true, false, true); }
catch (e) { out.ok = false; out.error = errMsg(e); return out; }
if (typeof res === 'boolean') { out.passed = res; out.count = res ? 0 : null; out.errors = []; out.page = o.page.name; return out; }
const list = Array.isArray(res) ? res : [];
const byRule = {};
const errors = list.map((e) => {
  const rule = e.rule || e.type || 'UNKNOWN'; byRule[rule] = (byRule[rule] || 0) + 1;
  return { severity: e.type, rule, net: e.net, message: e.message || e.description || e.explanation || e.msg || '', primitives: (e.primitives || []).map((p) => ({ id: p.primitiveId || p.id, type: p.primitiveType || p.type, designator: p.designator, pin: p.pinNumber || p.pin, x: p.x, y: p.y })) };
});
const errorCount = errors.filter((e) => e.severity !== 'warn' && e.severity !== 'warning').length;
out.passed = errorCount === 0; out.count = list.length; out.errorCount = errorCount; out.warnCount = list.length - errorCount; out.errors = errors.slice(0, A.limit || 300); out.byRule = byRule; out.page = o.page.name;
return out;
`);

/** 官方原理图自动布局 */
export const T_schAutoLayout = make('T_schAutoLayout', `
const c = await ctx();
const o = await openSchPage(A, c);
if (!has(eda.sch_Document, 'autoLayout')) throw new Error('当前版本不支持 sch_Document.autoLayout，请使用 grid 模式');
try { out.result = JSON.parse(JSON.stringify(await eda.sch_Document.autoLayout(A.props || undefined))); } catch (e) { out.ok = false; out.error = errMsg(e); }
out.page = o.page.name;
return out;
`);

/** 官方原理图自动布线 */
export const T_schAutoRoute = make('T_schAutoRoute', `
const c = await ctx();
const o = await openSchPage(A, c);
if (!has(eda.sch_Document, 'autoRouting')) throw new Error('当前版本不支持 sch_Document.autoRouting，请使用 label/wire 模式');
try { await eda.sch_Document.save(); } catch (e) {}
try { out.result = JSON.parse(JSON.stringify(await eda.sch_Document.autoRouting(A.props || undefined))); } catch (e) { out.ok = false; out.error = errMsg(e); }
out.page = o.page.name;
return out;
`);

/** 网表（归一化为 components + nets） */
export const T_schNetlist = make('T_schNetlist', `
const c = await ctx();
const o = await openSchPage(A, c);
try { await eda.sch_Document.save(); } catch (e) {}
if (has(eda.sch_Document, 'waitForAllDocsConsistent')) { try { await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 30000 }); } catch (e) {} }
const type = A.type || 'JLCEDA';
let text = '';
try { text = await eda.sch_Netlist.getNetlist(type); } catch (e) { out.ok = false; out.error = errMsg(e); return out; }
if (type !== 'JLCEDA') { out.raw = text; out.type = type; return out; }
let data = null;
try { data = JSON.parse(text); } catch (e) { out.raw = text; out.parseError = '非 JSON'; return out; }
// 兼容两种 netlist：
//  ① v1（模拟器/旧版）: components: [{designator, name, footprint, supplierId, pins:[{number,name,net}]}]
//  ② v2（真实 EDA 4.1.140）: components: { <id>: { props: {'Designator','Supplier Part',...}, pinInfoMap: { <pin>: {number,name,net} } } }
let comps = [];
if (Array.isArray(data.components)) {
  comps = data.components.map((cmp) => ({ designator: cmp.designator || cmp.Designator || cmp.name, name: cmp.name || cmp.deviceName || cmp.DeviceName, footprint: cmp.footprint || cmp.footprintName || cmp.Footprint, supplierId: cmp.supplierId || cmp['Supplier Part'] || cmp.lcsc, pins: (cmp.pins || []).map((p) => ({ number: String(p.number ?? p.pinNumber ?? p.PinNumber ?? ''), name: p.name ?? p.pinName ?? p.PinName ?? '', net: p.net || '' })) }));
} else if (data.components && typeof data.components === 'object') {
  comps = Object.entries(data.components).map(([id, cmp]) => {
    const pr = cmp.props || {};
    const pins = Object.entries(cmp.pinInfoMap || {}).map(([num, p]) => ({ number: String(p.number ?? num), name: p.name || '', net: p.net || '' }));
    return { id, designator: pr['Designator'] || pr['designator'] || '', name: pr['Device'] || pr['Name'] || '', footprint: pr['Footprint'] || pr['Supplier Footprint'] || '', supplierId: pr['Supplier Part'] || '', manufacturer: pr['Manufacturer'] || '', mpn: pr['Manufacturer Part'] || '', value: pr['Value'] || '', pins };
  }).filter((x) => x.designator);
}
const netsMap = new Map();
for (const cmp of comps) for (const p of cmp.pins || []) { if (!p.net) continue; if (!netsMap.has(p.net)) netsMap.set(p.net, []); netsMap.get(p.net).push({ designator: cmp.designator, number: p.number }); }
out.type = type; out.version = data.version || null; out.components = comps; out.nets = [...netsMap.entries()].map(([name, pins]) => ({ name, pins }));
out.counts = { components: comps.length, nets: netsMap.size };
return out;
`);

/** 画布截图（当前渲染区域）→ base64 PNG */
export const T_schScreenshot = make('T_schScreenshot', `
const c = await ctx();
const o = await openSchPage(A, c);
try { if (A.zoomToAll !== false && has(eda.dmt_EditorControl, 'zoomToAllPrimitives')) await eda.dmt_EditorControl.zoomToAllPrimitives(o.tabId); } catch (e) {}
await sleep(300);
const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage(o.tabId);
if (!img) throw new Error('截图失败：画布没有渲染内容');
out.image = await b64(img); out.mime = img.type || 'image/png'; out.size = img.size; out.page = o.page.name;
return out;
`);

/** 导出原理图文件：png | svg | pdf | netlist | bom 。返回 base64（由宿主写盘，绕开文件白名单） */
export const T_schExport = make('T_schExport', `
const c = await ctx();
const o = await openSchPage(A, c);
const kind = A.kind || 'pdf';
const name = A.fileName || (c.projectName + '_sch');
const md = eda.sch_ManufactureData;
let file;
try {
  if (kind === 'png') file = await md.getPngFile(name, A.width ? { width: A.width } : undefined);
  else if (kind === 'svg') file = await md.getSvgFile(name);
  else if (kind === 'pdf') file = await md.getPdfFile(name);
  else if (kind === 'netlist') { try { if (has(eda.sch_Document, 'waitForAllDocsConsistent')) await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 30000 }); } catch (e) {} file = await md.getNetlistFile(name, A.format || 'Protel2'); }
  else if (kind === 'bom') file = await md.getBomFile(name, A.format === 'csv' ? 'csv' : 'xlsx', undefined, [{ property: 'Add into BOM', includeValue: 'yes' }]);
  else throw new Error('不支持的导出类型: ' + kind);
} catch (e) { out.ok = false; out.error = errMsg(e); return out; }
if (!file) { out.ok = false; out.error = '导出返回空'; return out; }
out.kind = kind; out.fileName = file.name || name; out.size = file.size; out.mime = file.type || 'application/octet-stream';
if (A.text && /^csv|json|txt/.test(out.mime)) { out.text = await file.text(); }
out.data = await b64(file);
if (A.saveDir) out.saved = await saveBlob(file, A.saveDir, out.fileName);
return out;
`);

/** 给引脚加 No-Connect（非连接标识）：items 每项 {componentId, pinId?, number?} */
export const T_schNoConnect = make('T_schNoConnect', `
const c = await ctx();
const o = await openSchPage(A, c);
const results = [];
for (const it of (Array.isArray(A.items) ? A.items : [A])) {
  try {
    const cid = it.componentId || String(it.pinId || '').split('-')[0];
    if (has(eda, 'sch_SourcePin') && has(eda.sch_SourcePin, 'setNoConnect')) {
      let pinId = it.pinId;
      if (!pinId && it.number !== undefined && has(eda.sch_PrimitiveComponent, 'getAllPinsByPrimitiveId')) {
        const pins = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(cid) || [];
        const hit = pins.find((p) => String(p.getState_PinNumber()) === String(it.number));
        pinId = hit ? hit.getState_PrimitiveId() : null;
      }
      if (!pinId) { results.push({ ok: false, error: '找不到引脚（需要 pinId 或 number）', item: it }); continue; }
      const r = await eda.sch_SourcePin.setNoConnect({ primitiveId: cid, pinId, noConnect: it.noConnect !== false });
      results.push({ ok: !r || r.ok !== false, componentId: cid, pinId, noConnect: it.noConnect !== false, error: r && r.error ? (r.error.message || String(r.error)) : undefined });
      continue;
    }
    if (has(eda.sch_PrimitiveComponent, 'getAllPinsByPrimitiveId')) {
      const pins = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(cid) || [];
      const hit = pins.find((p) => it.pinId ? p.getState_PrimitiveId() === it.pinId : String(p.getState_PinNumber()) === String(it.number));
      if (!hit) { results.push({ ok: false, error: '找不到引脚', item: it }); continue; }
      hit.setState_NoConnected(it.noConnect !== false);
      results.push({ ok: true, componentId: cid, pinId: hit.getState_PrimitiveId(), noConnect: it.noConnect !== false });
      continue;
    }
    results.push({ ok: false, error: '当前 EDA 版本不支持设置 No-Connect', item: it });
  } catch (e) { results.push({ ok: false, error: errMsg(e), item: it }); }
}
try { await eda.sch_Document.save(); } catch (e) {}
out.page = o.page.name; out.results = results; out.created = results.filter((x) => x.ok).length; out.failed = results.filter((x) => !x.ok).length;
return out;
`);
