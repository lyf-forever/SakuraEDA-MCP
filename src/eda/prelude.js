// ⚡ 电小樱 · 模板公共前置代码（字符串，拼接进每个模板函数体开头）
// 这些辅助函数在 EDA 内部运行：取工程上下文、打开文档、搜器件、读引脚、导出文件……
// 坐标约定：原理图单位 10mil（100 = 1 英寸），PCB 单位 mil。mm→单位的换算在工具层完成。
export const PRELUDE = String.raw`
const A = a || {};
const out = { ok: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (o, k) => !!(o && typeof o[k] === 'function');
const safe = (fn, d) => { try { const v = fn(); return v === undefined || v === null ? d : v; } catch (e) { return d; } };
const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error || new Error('read fail')); fr.readAsDataURL(blob); });
async function ctx() {
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  if (!p) throw new Error('没有打开的工程：请先在立创EDA专业版打开一个工程，或调用 project_create 新建');
  const boards = (p.data || []).filter((d) => d && d.schematic).map((d) => ({
    name: d.name, schematicUuid: d.schematic.uuid, schematicName: d.schematic.name,
    pages: (d.schematic.page || []).map((pg) => ({ uuid: pg.uuid, name: pg.name })),
    pcbUuid: d.pcb ? d.pcb.uuid : undefined, pcbName: d.pcb ? d.pcb.name : undefined,
  }));
  const loose = (p.data || []).filter((d) => d && !d.schematic && (d.itemType === 'SCHEMATIC' || d.itemType === 'PCB')).map((d) => ({ name: d.name, schematicUuid: d.itemType === 'SCHEMATIC' ? d.uuid : undefined, schematicName: d.itemType === 'SCHEMATIC' ? d.name : undefined, pages: (d.page || []).map((pg) => ({ uuid: pg.uuid, name: pg.name })), pcbUuid: d.itemType === 'PCB' ? d.uuid : undefined, pcbName: d.itemType === 'PCB' ? d.name : undefined }));
  return { projectUuid: p.uuid, projectName: p.name, description: p.description, boards: boards.concat(loose) };
}
function pickBoard(c, name) {
  if (!c.boards.length) throw new Error('工程中没有板子/原理图/PCB：请先用 project_create 创建或 dmt_Board.createBoard');
  const b = name ? c.boards.find((x) => x.name === name || x.schematicName === name || x.pcbName === name) : c.boards[0];
  if (!b) throw new Error('找不到板子: ' + name + '，可用: ' + c.boards.map((x) => x.name).join(', '));
  return b;
}
function pickPage(b, name) {
  if (!b.pages || !b.pages.length) throw new Error('板子 ' + b.name + ' 没有原理图页');
  const p = name ? b.pages.find((x) => x.name === name || x.uuid === name) : b.pages[0];
  if (!p) throw new Error('找不到图页: ' + name + '，可用: ' + b.pages.map((x) => x.name).join(', '));
  return p;
}
async function openDoc(uuid, waitMs = 20000) {
  const tabId = await eda.dmt_EditorControl.openDocument(uuid);
  if (!tabId) throw new Error('打开文档失败: ' + uuid);
  if (has(eda.dmt_EditorControl, 'activateDocument')) { try { await eda.dmt_EditorControl.activateDocument(tabId); } catch (e) {} }
  if (has(eda.dmt_EditorControl, 'waitForDocumentReady')) {
    const ready = await eda.dmt_EditorControl.waitForDocumentReady(tabId, waitMs);
    if (!ready) throw new Error('文档在 ' + waitMs + 'ms 内未就绪: ' + uuid);
  } else { await sleep(1500); }
  return tabId;
}
async function openSchPage(A, c) {
  const b = pickBoard(c, A.board);
  const pg = pickPage(b, A.page);
  const tabId = await openDoc(pg.uuid);
  return { tabId, page: pg, board: b };
}
async function openPcb(A, c) {
  const b = pickBoard(c, A.board);
  if (!b.pcbUuid) throw new Error('板子 ' + b.name + ' 没有 PCB：请调用 pcb_create 或 dmt_Pcb.createPcb + dmt_Board.createBoard');
  const tabId = await openDoc(b.pcbUuid);
  return { tabId, pcbUuid: b.pcbUuid, board: b };
}
async function sysLib() { try { return await eda.lib_LibrariesList.getSystemLibraryUuid(); } catch (e) { return undefined; } }
async function findDevice(q) {
  const lib = await sysLib();
  let items = [];
  if (q.lcsc) {
    const id = String(q.lcsc).trim().toUpperCase().replace(/^LCSC[-_]?/, '');
    const cnum = /^C?\d+$/.test(id) ? (id.startsWith('C') ? id : 'C' + id) : id;
    if (has(eda.lib_Device, 'getByLcscIds')) { try { items = (await eda.lib_Device.getByLcscIds([cnum], lib)) || []; } catch (e) { items = []; } }
    if (!items.length && has(eda.lib_Device, 'searchByProperties')) { try { items = (await eda.lib_Device.searchByProperties({ supplierId: cnum }, lib, undefined, undefined, 5, 1)) || []; } catch (e) {} }
    if (!items.length) { try { items = (await eda.lib_Device.search(cnum, lib, undefined, undefined, 10, 1)) || []; } catch (e) {} }
    items = items.filter((it) => it && it.uuid);
    items = items.filter((it) => String(it.supplierId || '').toUpperCase() === cnum).concat(items.filter((it) => String(it.supplierId || '').toUpperCase() !== cnum));
  } else {
    const kw = q.name || q.keyword || q.mpn || '';
    try { items = (await eda.lib_Device.search(kw, lib, undefined, undefined, 10, 1)) || []; } catch (e) { items = []; }
    items = items.filter((it) => it && it.uuid);
    if (q.mpn) items = items.filter((it) => String(it.name || '').toUpperCase() === String(q.mpn).toUpperCase()).concat(items.filter((it) => String(it.name || '').toUpperCase() !== String(q.mpn).toUpperCase()));
  }
  if (lib && items.length) items = items.map((it) => (it.libraryUuid ? it : Object.assign({}, it, { libraryUuid: lib })));
  return items;
}
function devBrief(it) { return { uuid: it.uuid, name: it.name, title: it.title || it.displayName, supplierId: it.supplierId, supplier: it.supplier, manufacturer: it.manufacturer, footprint: it.footprint ? (typeof it.footprint === 'string' ? it.footprint : it.footprint.name) : undefined, symbol: it.symbol ? (typeof it.symbol === 'string' ? it.symbol : it.symbol.name) : undefined, description: it.description }; }
const briefSch = (c) => ({
  id: c.getState_PrimitiveId(), designator: c.getState_Designator(), name: c.getState_Name(), type: c.getState_ComponentType(),
  x: c.getState_X(), y: c.getState_Y(), rotation: c.getState_Rotation(), mirror: safe(() => c.getState_Mirror(), false), net: safe(() => c.getState_Net()),
  supplierId: safe(() => c.getState_SupplierId()), supplier: safe(() => c.getState_Supplier()), manufacturerId: safe(() => c.getState_ManufacturerId()), manufacturer: safe(() => c.getState_Manufacturer()),
  bom: safe(() => c.getState_AddIntoBom(), true), pcb: safe(() => c.getState_AddIntoPcb(), true), footprint: safe(() => { const f = c.getState_Footprint(); return f && f.name ? f.name : (typeof f === 'string' ? f : undefined); }),
  other: safe(() => c.getState_OtherProperty(), {}),
});
const briefPin = (p) => ({ id: safe(() => p.getState_PrimitiveId()), number: String(p.getState_PinNumber()), name: p.getState_PinName(), x: p.getState_X(), y: p.getState_Y(), rotation: p.getState_Rotation(), length: safe(() => p.getState_PinLength()), type: safe(() => p.getState_pinType()), noConnect: safe(() => p.getState_NoConnected(), false), net: safe(() => p.getState_Net?.(), undefined) });
async function pinsOf(id) { const ps = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(id); return (ps || []).map(briefPin); }
const briefWire = (w) => ({ id: w.getState_PrimitiveId(), net: safe(() => w.getState_Net()), line: safe(() => w.getState_Line()) });
const briefPcbComp = (c) => ({
  id: c.getState_PrimitiveId(), designator: c.getState_Designator(), name: c.getState_Name(), layer: c.getState_Layer(), x: c.getState_X(), y: c.getState_Y(), rotation: c.getState_Rotation(),
  locked: safe(() => c.getState_PrimitiveLock(), false), bom: safe(() => c.getState_AddIntoBom(), true),
  footprint: safe(() => { const f = c.getState_Footprint(); return f && f.name ? f.name : (typeof f === 'string' ? f : undefined); }),
  supplierId: safe(() => c.getState_SupplierId()), manufacturerId: safe(() => c.getState_ManufacturerId()),
});
const briefPad = (p) => ({ number: String(p.getState_PadNumber()), x: p.getState_X(), y: p.getState_Y(), net: p.getState_Net(), layer: p.getState_Layer(), rotation: p.getState_Rotation(), hole: safe(() => p.getState_Hole(), 0), pad: safe(() => { const g = p.getState_Pad(); return g && typeof g === 'object' ? JSON.parse(JSON.stringify(g)) : g; }, null) });
async function padsOf(id) { const ps = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id); return (ps || []).map(briefPad); }
const briefLine = (l) => ({ id: l.getState_PrimitiveId(), net: l.getState_Net(), layer: l.getState_Layer(), x1: l.getState_StartX(), y1: l.getState_StartY(), x2: l.getState_EndX(), y2: l.getState_EndY(), width: safe(() => l.getState_LineWidth()) });
const briefVia = (v) => ({ id: v.getState_PrimitiveId(), net: v.getState_Net(), x: v.getState_X(), y: v.getState_Y(), hole: v.getState_HoleDiameter(), diameter: v.getState_Diameter() });
const polyPts = (p) => { let g = null; try { if (has(p, 'getState_Polygon')) g = p.getState_Polygon(); } catch (e) {} if (!g) { try { if (has(p, 'getState_Line')) g = p.getState_Line(); } catch (e) {} } let arr = null; if (Array.isArray(g)) arr = g; else if (g && Array.isArray(g.polygon)) arr = g.polygon; else if (g && Array.isArray(g.points)) arr = g.points; else if (g && Array.isArray(g.path)) arr = g.path; if (!arr) return null; const pts = []; for (let i = 0; i + 1 < arr.length; i++) { const x = arr[i], y = arr[i + 1]; if (typeof x === 'number' && typeof y === 'number') { pts.push(x, y); i++; } } return pts.length >= 4 ? pts : null; };
const briefPoly = (p) => ({ id: p.getState_PrimitiveId(), net: p.getState_Net(), layer: p.getState_Layer(), line: polyPts(p), polygon: safe(() => p.getState_Polygon()), width: safe(() => p.getState_LineWidth()) });
async function saveBlob(blob, dir, fileName) {
  const fsx = eda.sys_FileSystem;
  const uri = dir.endsWith('/') ? dir + fileName : dir + '/' + fileName;
  try { if (has(fsx, 'existsPathInFileSystem') && (await fsx.existsPathInFileSystem(uri))) await fsx.deleteFileInFileSystem(uri, true); } catch (e) {}
  const okv = await fsx.saveFileToFileSystem(uri, blob);
  return { uri, saved: !!okv };
}
const firstProjectDir = () => { try { const ps = eda.sys_FileSystem.getProjectsPaths(); return (ps && ps[0]) || ''; } catch (e) { return ''; } };
function errMsg(e) { return (e && (e.message || e.code || String(e))) + (e && e.code ? ' [' + e.code + ']' : ''); }
`;
