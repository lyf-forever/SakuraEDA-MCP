// ⚡ 电小樱 · 立创EDA 工程文件解析器（纯 Node，无需立创EDA 运行）
//
// 支持两种工程格式：
//   A) 单文件 SQLite 容器：.eprj / .eprj2（旧版，整个工程一个数据库）
//   B) 文件夹工程：.eprj3（新版，工程是一个目录：<name>.eprj3 + sch/ + pcb/ + panel/）
//      - .eprj3 索引文件是 JSON（format: "folder"），记录 boards / pcb_count 等
//      - sch/<原理图名>/<图页名>.esch2 是「一行一条 JSON 记录」，格式 {"type":"...",...}||{...}|
//      - pcb/<PCB名>.epcb2 同理；每个文件里先出现若干库文档（SYMBOL/FOOTPRINT/DEVICE/BLOB），
//        最后出现一个 SCH_PAGE（原理图图页）或 PCB（PCB 文档），按 DOCHEAD 分段
//
// 单文件容器数据布局（逆向所得，已在真实工程上验证）：
//   documents 表：每个图页一行
//     docType = 1  → 原理图，dataStr 解压后是 ["DOCTYPE","SCH","1.1"] 数组行格式
//     docType = 3  → PCB，  dataStr 解压后是 ["DOCTYPE","PCB","1.8"] 数组行格式
//     docType = 11 → 可能为图框/其他
//   components 表：器件符号/封装库
//     docType = 2 → SYMBOL 符号
//     docType = 4 → FOOTPRINT 封装
//     docType = 18 → 网络标识
//     docType = 20 → 图页符号
//   devices 表：器件目录（title / display_title，可作型号名）
//   dataStr 编码：字符串前缀 "base64" + base64(gzip(utf8 文本))
//
// 本模块只读文件，不修改任何内容；解析失败时返回 warnings 而不是抛异常。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  // Node < 22.5 没有 node:sqlite：退化为「只能读元信息」
}

/** 是否是 SQLite 文件（前 16 字节 magic） */
export function isSqlite(buf) {
  return buf.length >= 16 && buf.toString('latin1', 0, 15) === 'SQLite format 3';
}

/** 解压 dataStr（"base64" + base64(gzip(...))）；不带前缀则视为已经是明文 */
export function decodeDataStr(dataStr) {
  if (!dataStr || typeof dataStr !== 'string') return '';
  if (!dataStr.startsWith('base64')) return dataStr;
  const b64 = dataStr.slice(6);
  const buf = Buffer.from(b64, 'base64');
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try { return zlib.gunzipSync(buf).toString('utf8'); } catch { /* 继续尝试原样 */ }
  }
  return buf.toString('utf8');
}

/** 把 EasyEDA 的「一行一个 JSON 数组」文本解析成数组 */
export function parseArrayLines(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    try { const v = JSON.parse(s); if (Array.isArray(v)) out.push(v); } catch { /* 跳过坏行 */ }
  }
  return out;
}

/**
 * 解析 .eprj3 文件夹工程的记录文件（.esch2 / .epcb2 / .epan2）
 * 格式：{"type":"DOCHEAD","ticket":N,"id":"..."}||{...}|
 *      每行一条记录，DOCHEAD 开启一个新文档段（库文档或图纸文档）。
 * 返回 [{ docType, uuid, records:[{head,body}] }]
 */
export function parseRecordDocs(text) {
  const docs = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    const i = s.indexOf('||');
    if (i < 0) continue;
    let head; let body;
    try { head = JSON.parse(s.slice(0, i)); } catch { continue; }
    let raw = s.slice(i + 2).trim();
    if (raw.endsWith('|')) raw = raw.slice(0, -1);
    try { body = JSON.parse(raw); } catch { continue; }
    if (head.type === 'DOCHEAD') {
      cur = { docType: body.docType || '', uuid: body.uuid || '', editVersion: body.editVersion || '', records: [] };
      docs.push(cur);
    } else if (cur) {
      cur.records.push({ head, body });
    }
  }
  return docs;
}

/** 文件夹工程：从 SCH_PAGE 记录段提取原理图（结构对齐 parseSchematic） */
export function parseSchematicRecords(records) {
  const attrsByParent = new Map();
  for (const { body: b } of records) {
    if (!b || !b.parentId) continue;
    if (!attrsByParent.has(b.parentId)) attrsByParent.set(b.parentId, []);
    attrsByParent.get(b.parentId).push(b);
  }
  const pick = (attrs, key) => { const a = (attrs || []).find((x) => String(x.key).toLowerCase() === key.toLowerCase()); return a ? a.value : null; };

  const parts = [];
  for (const { head, body: b } of records) {
    if (head.type !== 'COMPONENT') continue;
    const attrs = attrsByParent.get(head.id) || [];
    const designator = pick(attrs, 'Designator');
    if (!designator) continue;
    parts.push({
      designator: String(designator),
      name: pick(attrs, 'Name') || '',
      device: pick(attrs, 'Device') || '',
      symbol: String(b.partId || '').replace(/\.\d+$/, ''),
      value: pick(attrs, 'Value') || pick(attrs, 'Comment') || '',
      footprint: pick(attrs, 'Footprint') || '',
      x: b.x, y: b.y, rotation: b.rotation,
      attributes: {},
    });
  }

  const wireIds = new Set(records.filter((r) => r.head.type === 'WIRE').map((r) => r.head.id));
  const segments = records.filter((r) => r.head.type === 'LINE' && r.body.lineGroup && wireIds.has(r.body.lineGroup)).length;
  const netLabels = records.filter((r) => /NETLABEL|NETPORT|NETFLAG/.test(r.head.type)).map((r) => ({ type: r.head.type, id: r.head.id, data: r.body }));
  const texts = records.filter((r) => r.head.type === 'TEXT').map((r) => ({ id: r.head.id, text: r.body.value ?? r.body.text ?? '', x: r.body.x, y: r.body.y }));
  const stats = {};
  for (const r of records) stats[r.head.type] = (stats[r.head.type] || 0) + 1;

  return { parts, wires: wireIds.size, wireSegments: segments, netLabels, texts, stats, elementCount: records.length };
}

/** 文件夹工程：从 PCB 记录段提取 PCB（结构对齐 parsePcb） */
export function parsePcbRecords(records) {
  const canvas = records.find((r) => r.head.type === 'CANVAS');
  const unit = canvas?.body?.unit || 'mil';

  const attrByParent = new Map();
  for (const { body: b } of records) {
    if (b?.parentId && b.key) { if (!attrByParent.has(b.parentId)) attrByParent.set(b.parentId, []); attrByParent.get(b.parentId).push(b); }
  }

  const components = [];
  for (const { head, body: b } of records) {
    if (head.type !== 'COMPONENT') continue;
    const attrs = attrByParent.get(head.id) || [];
    const des = attrs.find((x) => x.key === 'Designator');
    let deviceName = '';
    try { deviceName = b.attrs?.DeviceName ? (JSON.parse(b.attrs.DeviceName).name || '') : ''; } catch { /* ignore */ }
    components.push({ id: head.id, designator: des?.value || '', layer: b.layerId, x: b.x, y: b.y, rotation: b.angle, device: deviceName });
  }

  const nets = [];
  for (const { head } of records) {
    if (head.type !== 'NET') continue;
    try { const arr = JSON.parse(head.id); if (Array.isArray(arr)) nets.push({ id: head.id, name: arr[1] || '' }); } catch { /* ignore */ }
  }

  let trackLen = 0; let trackCount = 0; const netTrackCount = {};
  for (const { body: b } of records) {
    if (b.startX == null || b.startY == null || b.endX == null || b.endY == null) continue;
    // 只统计走线（PCB LINE 记录）
    if (!('netName' in b) && !('layerId' in b)) continue;
    trackCount++;
    trackLen += Math.hypot(b.endX - b.startX, b.endY - b.startY);
    if (b.netName) netTrackCount[b.netName] = (netTrackCount[b.netName] || 0) + 1;
  }

  const vias = records.filter((r) => r.head.type === 'VIA').length;
  const pads = records.filter((r) => r.head.type === 'PAD_NET' || r.head.type === 'PAD').length;
  const polys = records.filter((r) => r.head.type === 'POLY').length;
  const pours = records.filter((r) => r.head.type === 'POUR').length;
  const stats = {};
  for (const r of records) stats[r.head.type] = (stats[r.head.type] || 0) + 1;

  return { components, nets: nets.length, netList: nets.slice(0, 200), tracks: trackCount, trackLength: Math.round(trackLen), netTrackCount, vias, pads, polys, pours, unit, stats, elementCount: records.length };
}

/** 递归收集文件夹工程里的某类源文件 */
function walkFiles(dir, ext, out = [], depth = 0) {
  if (depth > 4) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isFile() && e.name.toLowerCase().endsWith(ext)) out.push(full);
    else if (e.isDirectory()) walkFiles(full, ext, out, depth + 1);
  }
  return out;
}

/**
 * 解析 .eprj3 文件夹工程
 * @param {string} p 工程目录，或目录里的 .eprj3 索引文件
 */
export function parseFolderProject(p) {
  const out = {
    ok: false, file: String(p).replace(/\\/g, '/'), name: '', sizeBytes: 0, format: 'folder',
    project: null, schematics: [], pcbs: [], components: [], devices: [],
    summary: null, warnings: [], parsedAt: new Date().toISOString(),
  };
  let dir = p;
  try {
    if (fs.statSync(p).isFile()) dir = path.dirname(p);
    out.name = path.basename(dir);
  } catch (e) { out.warnings.push('路径不可访问：' + e.message); return out; }

  // 索引文件
  let index = null;
  const idxFile = fs.existsSync(p) && fs.statSync(p).isFile() ? p : path.join(dir, path.basename(dir) + '.eprj3');
  try { index = JSON.parse(fs.readFileSync(idxFile, 'utf8')); } catch (e) { out.warnings.push('读取 .eprj3 索引失败：' + e.message); }
  if (index) {
    if (index.format && index.format !== 'folder') out.warnings.push(`索引 format=${index.format}（预期 folder），仍按文件夹工程尝试`);
    out.project = { name: index.name || out.name, uuid: index.uuid || null, createdAt: index.created_at || null, updatedAt: index.updated_at || null, pcbCount: index.pcb_count ?? null };
    try {
      // 文件夹工程没有「单文件大小」，统计 sch/pcb/panel 目录总大小更有意义
      out.sizeBytes = ['sch', 'pcb', 'panel'].reduce((sum, sub) => sum + walkFiles(path.join(dir, sub), '').reduce((s, f) => { try { return s + fs.statSync(f).size; } catch { return s; } }, 0), 0);
    } catch { /* ignore */ }
  }
  if (!index && !fs.existsSync(path.join(dir, 'sch')) && !fs.existsSync(path.join(dir, 'pcb'))) {
    out.warnings.push('不是 .eprj3 文件夹工程：既没有索引文件也没有 sch/ 或 pcb/ 目录');
    return out;
  }

  const seenSymbols = new Set();
  const deviceTitles = new Set();

  // 原理图
  for (const file of walkFiles(path.join(dir, 'sch'), '.esch2')) {
    let docs;
    try { docs = parseRecordDocs(fs.readFileSync(file, 'utf8')); } catch (e) { out.warnings.push(`读取 ${path.basename(file)} 失败：${e.message}`); continue; }
    for (const d of docs) {
      if (d.docType === 'SYMBOL') {
        const title = d.records.find((r) => r.head.type === 'META')?.body?.title;
        if (title && !seenSymbols.has(d.uuid)) { seenSymbols.add(d.uuid); out.components.push({ title, displayTitle: title, docType: 2, pins: d.records.filter((r) => r.head.type === 'PIN').length }); }
      } else if (d.docType === 'FOOTPRINT') {
        const title = d.records.find((r) => r.head.type === 'META')?.body?.title;
        if (title && !seenSymbols.has(d.uuid)) { seenSymbols.add(d.uuid); out.components.push({ title, displayTitle: title, docType: 4, pins: 0 }); }
      } else if (d.docType === 'DEVICE') {
        const title = d.records.find((r) => r.head.type === 'META')?.body?.title;
        if (title) deviceTitles.add(title);
      } else if (d.docType === 'SCH_PAGE') {
        const meta = d.records.find((r) => r.head.type === 'META')?.body || {};
        const sch = parseSchematicRecords(d.records);
        out.schematics.push({ uuid: d.uuid, title: meta.title || path.basename(file, '.esch2'), displayTitle: meta.title, file: file.replace(/\\/g, '/'), ...sch });
      }
    }
  }

  // PCB
  for (const file of walkFiles(path.join(dir, 'pcb'), '.epcb2')) {
    let docs;
    try { docs = parseRecordDocs(fs.readFileSync(file, 'utf8')); } catch (e) { out.warnings.push(`读取 ${path.basename(file)} 失败：${e.message}`); continue; }
    for (const d of docs) {
      if (d.docType === 'SYMBOL') {
        const title = d.records.find((r) => r.head.type === 'META')?.body?.title;
        if (title && !seenSymbols.has(d.uuid)) { seenSymbols.add(d.uuid); out.components.push({ title, displayTitle: title, docType: 2, pins: 0 }); }
      } else if (d.docType === 'DEVICE') {
        const title = d.records.find((r) => r.head.type === 'META')?.body?.title;
        if (title) deviceTitles.add(title);
      } else if (d.docType === 'PCB') {
        const meta = d.records.find((r) => r.head.type === 'META')?.body || {};
        const pcb = parsePcbRecords(d.records);
        out.pcbs.push({ uuid: d.uuid, title: meta.title || path.basename(file, '.epcb2'), displayTitle: meta.title, file: file.replace(/\\/g, '/'), ...pcb });
      }
    }
  }

  out.devices = [...deviceTitles].map((t) => ({ title: t, displayTitle: t }));
  out.summary = aggregateSummary(out);
  out.ok = out.schematics.length > 0 || out.pcbs.length > 0 || !!index;
  if (!out.ok) out.warnings.push('没有解析到任何原理图或 PCB 图页');
  return out;
}

/** 跨全部原理图页 / PCB 汇总（多页工程不能只看第一页） */
export function aggregateSummary(parsed) {
  const partTypes = {};
  let partCount = 0; let wireCount = 0; let wireSegments = 0;
  for (const s of parsed.schematics || []) {
    partCount += s.parts.length;
    wireCount += s.wires || 0;
    wireSegments += s.wireSegments || 0;
    for (const p of s.parts) { const m = /^([A-Za-z]+)/.exec(p.designator || ''); const k = m ? m[1].toUpperCase() : '?'; partTypes[k] = (partTypes[k] || 0) + 1; }
  }
  let pcbComponentCount = 0; let netCount = 0; let trackCount = 0; let trackLengthMil = 0; let viaCount = 0;
  for (const p of parsed.pcbs || []) {
    pcbComponentCount += p.components.length;
    netCount += p.nets || 0;
    trackCount += p.tracks || 0;
    trackLengthMil += p.trackLength || 0;
    viaCount += p.vias || 0;
  }
  return {
    schematicCount: (parsed.schematics || []).length,
    pcbCount: (parsed.pcbs || []).length,
    partCount, partTypes, wireCount, wireSegments,
    pcbComponentCount, netCount, trackCount, trackLengthMil, viaCount,
    libraryComponentCount: (parsed.components || []).length,
    deviceCount: (parsed.devices || []).length,
  };
}

/** 判断一个路径是不是 .eprj3 文件夹工程 */
export function isFolderProject(p) {
  try {
    if (fs.statSync(p).isDirectory()) return fs.existsSync(path.join(p, path.basename(p) + '.eprj3')) || fs.existsSync(path.join(p, 'sch')) && fs.existsSync(path.join(p, 'pcb'));
    if (!String(p).toLowerCase().endsWith('.eprj3')) return false;
    const head = fs.readFileSync(p, 'utf8').slice(0, 2000);
    return /"format"\s*:\s*"folder"/.test(head) || head.trimStart().startsWith('{');
  } catch { return false; }
}

/** 统计元素类型 */
function countTypes(lines) {
  const m = {};
  for (const l of lines) m[l[0]] = (m[l[0]] || 0) + 1;
  return m;
}

/**
 * 解析原理图
 * 返回 { parts: [{designator,name,device,symbol,value,footprint}], wires, netLabels, texts, stats }
 */
export function parseSchematic(lines) {
  const attrsByParent = new Map();
  for (const l of lines) {
    if (l[0] !== 'ATTR' || !l[2]) continue;
    if (!attrsByParent.has(l[2])) attrsByParent.set(l[2], []);
    attrsByParent.get(l[2]).push(l);
  }
  const pick = (attrs, key) => { const a = (attrs || []).find((x) => String(x[3]).toLowerCase() === key.toLowerCase()); return a ? a[4] : null; };

  const parts = [];
  for (const l of lines) {
    if (l[0] !== 'COMPONENT') continue;
    const id = l[1];
    const attrs = attrsByParent.get(id) || [];
    const designator = pick(attrs, 'Designator');
    const symbol = l[2] || '';
    if (!designator) continue; // 图纸框/标题栏没有位号
    parts.push({
      designator: String(designator),
      name: pick(attrs, 'Name') || '',
      device: pick(attrs, 'Device') || '',
      symbol: String(symbol).replace(/\.\d+$/, ''),
      value: pick(attrs, 'Value') || pick(attrs, 'Comment') || '',
      footprint: pick(attrs, 'Footprint') || '',
      x: l[3], y: l[4], rotation: l[5],
      attributes: Object.fromEntries(attrs.filter((a) => a[3] && !String(a[3]).startsWith('@')).map((a) => [a[3], a[4]])),
    });
  }

  const wires = [];
  for (const l of lines) {
    if (l[0] !== 'WIRE') continue;
    const segs = Array.isArray(l[2]) ? l[2] : [];
    wires.push({ id: l[1], segments: segs, points: segs.length });
  }

  // 网络标签（NETLABEL / NETPORT / 文本里带网络的）
  const netLabels = [];
  for (const l of lines) {
    if (!/NETLABEL|NETPORT|NETFLAG|NET/i.test(l[0])) continue;
    netLabels.push({ type: l[0], id: l[1], data: l.slice(2) });
  }

  const texts = lines.filter((l) => l[0] === 'TEXT').map((l) => ({ id: l[1], text: l[2], x: l[3], y: l[4] }));

  return {
    parts, wires: wires.length, wireSegments: wires.reduce((s, w) => s + w.points, 0), netLabels, texts,
    stats: countTypes(lines), elementCount: lines.length,
  };
}

/**
 * 解析 PCB
 * 返回 { components, nets, tracks, vias, pads, board, stats }
 */
export function parsePcb(lines) {
  const canvas = lines.find((l) => l[0] === 'CANVAS');
  const unit = canvas ? canvas[3] : 'mil';

  const components = [];
  for (const l of lines) {
    if (l[0] !== 'COMPONENT') continue;
    const extra = l[7] || {};
    components.push({ id: l[1], layer: l[2], x: l[4], y: l[5], rotation: l[6], extra });
  }

  const nets = lines.filter((l) => l[0] === 'NET').map((l) => ({ id: l[1], name: l[2] }));

  // LINE = 走线：[id, layer, net, ?, x1, y1, x2, y2, width, ...]（扁平坐标，非嵌套数组）
  let trackLen = 0; let trackCount = 0; const netTrackCount = {};
  for (const l of lines) {
    if (l[0] !== 'LINE') continue;
    trackCount++;
    const x1 = Number(l[5]), y1 = Number(l[6]), x2 = Number(l[7]), y2 = Number(l[8]);
    if ([x1, y1, x2, y2].every(Number.isFinite)) {
      trackLen += Math.hypot(x2 - x1, y2 - y1);
      const net = String(l[3] || '');
      if (net) netTrackCount[net] = (netTrackCount[net] || 0) + 1;
    }
  }

  const vias = lines.filter((l) => l[0] === 'VIA').length;
  const pads = lines.filter((l) => l[0] === 'PAD_NET' || l[0] === 'PAD').length;
  const polys = lines.filter((l) => l[0] === 'POLY').length;
  const pours = lines.filter((l) => l[0] === 'POUR').length;

  return {
    components, nets: nets.length, netList: nets.slice(0, 200),
    tracks: trackCount, trackLength: Math.round(trackLen), netTrackCount, vias, pads, polys, pours,
    unit, stats: countTypes(lines), elementCount: lines.length,
  };
}

/**
 * 主入口：解析一个 .eprj 文件
 * @param {string} file 绝对路径
 * @returns {object} 解析结果（含 warnings，绝不抛异常）
 */
export function parseEprjFile(file) {
  // .eprj3 文件夹工程：目录本身（或目录里的 .eprj3 索引文件）走文件夹解析器
  if (isFolderProject(file)) return parseFolderProject(file);

  const out = {
    ok: false, file: file.replace(/\\/g, '/'), name: path.basename(file), sizeBytes: 0, format: null,
    project: null, schematics: [], pcbs: [], components: [], devices: [],
    summary: null, warnings: [], parsedAt: new Date().toISOString(),
  };
  let buf;
  try { buf = fs.readFileSync(file); } catch (e) { out.warnings.push('读取失败：' + e.message); return out; }
  out.sizeBytes = buf.length;

  if (!isSqlite(buf)) {
    // 可能是文件夹型工程（.eprj 是目录）或旧格式
    if (fs.statSync(file).isDirectory()) {
      out.warnings.push('这是文件夹型工程，请指定内部 .eprj 文件');
    } else {
      out.warnings.push('不是 SQLite 格式的 .eprj（可能是其他软件的工程或已损坏）');
    }
    return out;
  }
  out.format = 'sqlite';

  if (!DatabaseSync) {
    out.warnings.push('当前 Node 不支持 node:sqlite（需 ≥ 22.5），只能读取文件基本信息');
    return out;
  }

  let db;
  try { db = new DatabaseSync(file, { readOnly: true }); } catch (e) { out.warnings.push('打开数据库失败：' + e.message); return out; }

  const tableExists = (t) => { try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t); } catch { return false; } };
  const safeAll = (sql, ...args) => { try { return db.prepare(sql).all(...args); } catch (e) { out.warnings.push(`查询失败 ${sql}：${e.message}`); return []; } };

  try {
    // ---- 工程元信息 ----
    if (tableExists('projects')) {
      const p = safeAll('SELECT uuid,name,created_at,updated_at,pcb_count FROM projects LIMIT 5');
      if (p.length) out.project = { uuid: p[0].uuid, name: p[0].name, createdAt: p[0].created_at, updatedAt: p[0].updated_at, pcbCount: p[0].pcb_count };
    }
    if (!out.project && tableExists('documents')) {
      // 有些工程 projects 表没有记录，用第一个图页名兜底
      const d = safeAll('SELECT title FROM documents LIMIT 1');
      if (d.length) out.project = { name: d[0].title };
    }

    // ---- 图页：原理图 / PCB ----
    if (tableExists('documents')) {
      const docs = safeAll('SELECT uuid,title,display_title,docType,dataStr FROM documents ORDER BY sort_ticket, ticket');
      for (const d of docs) {
        if (!d.dataStr) continue;
        let text;
        try { text = decodeDataStr(d.dataStr); } catch (e) { out.warnings.push(`解压失败 ${d.title}：${e.message}`); continue; }
        const lines = parseArrayLines(text);
        if (!lines.length) continue;
        const doctype = lines[0] && lines[0][1];

        if (doctype === 'SCH' || d.docType === 1) {
          const sch = parseSchematic(lines);
          out.schematics.push({ uuid: d.uuid, title: d.title, displayTitle: d.display_title, ...sch });
        } else if (doctype === 'PCB' || d.docType === 3) {
          const pcb = parsePcb(lines);
          out.pcbs.push({ uuid: d.uuid, title: d.title, displayTitle: d.display_title, ...pcb });
        }
      }
    }

    // ---- 器件库 ----
    if (tableExists('components')) {
      const comps = safeAll('SELECT title,display_title,docType,dataStr FROM components');
      for (const c of comps) {
        let pins = 0;
        if (c.docType === 2 && c.dataStr) {
          try {
            const lines = parseArrayLines(decodeDataStr(c.dataStr));
            pins = lines.filter((l) => l[0] === 'PIN').length;
          } catch { /* ignore */ }
        }
        out.components.push({ title: c.title, displayTitle: c.display_title, docType: c.docType, pins });
      }
    }
    if (tableExists('devices')) {
      const devs = safeAll('SELECT uuid,title,display_title,description FROM devices');
      out.devices = devs.map((d) => ({ uuid: d.uuid, title: d.title, displayTitle: d.display_title, description: d.description }));
    }

    // ---- 汇总 ----
    out.summary = aggregateSummary(out);
    out.ok = true;
  } catch (e) {
    out.warnings.push('解析异常：' + (e.stack || e.message));
  } finally {
    try { db.close(); } catch { /* ignore */ }
  }
  return out;
}

/** 扫描一个目录下的所有工程：单文件 .eprj/.eprj2 + 文件夹 .eprj3 */
export function scanEprjFiles(dir, { recursive = false, maxDepth = 2 } = {}) {
  const found = [];
  const exts = /\.eprj\d?$/i;
  const walk = (p, depth) => {
    let entries;
    try { entries = fs.readdirSync(p, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(p, e.name);
      if (e.isFile() && exts.test(e.name)) {
        try { const st = fs.statSync(full); found.push({ path: full.replace(/\\/g, '/'), name: e.name, size: st.size, modified: st.mtime.toISOString(), kind: /\.eprj3$/i.test(e.name) && !isFolderProject(full) ? 'sqlite' : 'file' }); } catch { /* ignore */ }
      } else if (e.isDirectory()) {
        // 文件夹型 .eprj3 工程：目录里有同名 .eprj3 索引
        if (fs.existsSync(path.join(full, e.name + '.eprj3'))) {
          let size = 0; let modified = '';
          try { const files = walkFiles(full, ''); for (const f of files) { const st = fs.statSync(f); size += st.size; if (!modified || st.mtime.toISOString() > modified) modified = st.mtime.toISOString(); } } catch { /* ignore */ }
          found.push({ path: full.replace(/\\/g, '/'), name: e.name, size, modified, kind: 'folder' });
        } else if (recursive && depth < maxDepth) {
          walk(full, depth + 1);
        }
      }
    }
  };
  walk(dir, 0);
  return found;
}

/** 把解析结果压成给 AI 看的精简文本（控制 token 量） */
export function toAiDigest(parsed, { maxParts = 120, maxNets = 60 } = {}) {
  const s = parsed.summary || {};
  const allParts = [];
  for (const sch of parsed.schematics || []) for (const p of sch.parts || []) allParts.push(p);
  const allNets = [];
  for (const pcb of parsed.pcbs || []) for (const n of pcb.netList || []) allNets.push(n);
  const lines = [];
  lines.push(`工程：${parsed.project?.name || parsed.name}`);
  lines.push(`文件：${parsed.name}（${(parsed.sizeBytes / 1024).toFixed(1)} KB，格式 ${parsed.format || '未知'}）`);
  lines.push(`概要：原理图 ${s.schematicCount || 0} 页 / PCB ${s.pcbCount || 0} 块 / 器件 ${s.partCount || 0} 个 / 连线 ${s.wireCount || 0} 段 / 网络 ${s.netCount || 0} 个 / 走线 ${s.trackCount || 0} 条 / 走线总长 ${s.trackLengthMil || 0} mil / 过孔 ${s.viaCount || 0} 个`);
  if (Object.keys(s.partTypes || {}).length) lines.push(`器件分类：${Object.entries(s.partTypes).map(([k, v]) => `${k}×${v}`).join(', ')}`);
  if (parsed.schematics?.length > 1) lines.push(`原理图页：${parsed.schematics.map((x) => `${x.title}(${x.parts.length}件)`).join(' / ')}`);
  if (allParts.length) {
    lines.push('');
    lines.push(`【器件清单】（最多列 ${maxParts} 个）`);
    for (const p of allParts.slice(0, maxParts)) {
      const extra = [p.value, p.footprint].filter(Boolean).join(' / ');
      lines.push(`  ${p.designator}\t${p.symbol || p.name || '?'}${extra ? '\t' + extra : ''}`);
    }
    if (allParts.length > maxParts) lines.push(`  …还有 ${allParts.length - maxParts} 个`);
  }
  if (allNets.length) {
    lines.push('');
    lines.push(`【网络名】（最多列 ${maxNets} 个）`);
    lines.push('  ' + allNets.slice(0, maxNets).map((n) => n.name).filter(Boolean).join(', '));
    if (allNets.length > maxNets) lines.push(`  …共 ${allNets.length} 个`);
  }
  if (parsed.components?.length) {
    lines.push('');
    lines.push(`【器件库】${parsed.components.length} 个（符号/封装）`);
  }
  if (parsed.warnings?.length) {
    lines.push('');
    lines.push('【解析警告】');
    for (const w of parsed.warnings.slice(0, 8)) lines.push('  - ' + w);
  }
  return lines.join('\n');
}
