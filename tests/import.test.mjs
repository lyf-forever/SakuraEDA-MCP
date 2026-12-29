// 工程导入解析测试：.eprj SQLite 解析 / .eprj3 文件夹解析 / fallback 分析 / 工具注册与 Web API
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { parseEprjFile, scanEprjFiles, parseRecordDocs, decodeDataStr, toAiDigest, isFolderProject, aggregateSummary } from '../src/core/eprj.js';
import { fallbackAnalysis } from '../src/core/ai/project-analyzer.js';
import { TOOLS } from '../src/tools/registry.js';
import '../src/server.js';

/** 造一个最小但真实的 SQLite .eprj：documents 表 + base64/gzip 数组行 */
function makeSqliteEprj(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE projects (uuid TEXT, name TEXT, created_at TEXT, updated_at TEXT, pcb_count INTEGER);
    CREATE TABLE documents (uuid TEXT, title TEXT, display_title TEXT, docType INTEGER, dataStr TEXT, sort_ticket INTEGER, ticket INTEGER);
    CREATE TABLE components (title TEXT, display_title TEXT, docType INTEGER, dataStr TEXT);
    CREATE TABLE devices (uuid TEXT, title TEXT, display_title TEXT, description TEXT);`);
  db.prepare('INSERT INTO projects VALUES (?,?,?,?,?)').run('u1', '测试板', '2026-01-01', '2026-01-02', 1);
  const enc = (text) => 'base64' + zlib.gzipSync(Buffer.from(text, 'utf8')).toString('base64');
  const sch = [
    '["DOCTYPE","SCH","1.1"]',
    '["CANVAS",1,2,3]',
    '["COMPONENT","c1","Device:R.1",10,20,0]',
    '["ATTR","a1","c1","Designator","R1"]',
    '["ATTR","a2","c1","Value","10k"]',
    '["COMPONENT","c2","STC89C52RC.1",30,40,0]',
    '["ATTR","a3","c2","Designator","U1"]',
    '["ATTR","a4","c2","Name","STC89C52RC"]',
    '["WIRE","w1",[[0,0],[10,0],[10,10]]]',
    '["TEXT","t1","测试工程",5,5]',
  ].join('\n');
  const pcb = [
    '["DOCTYPE","PCB","1.8"]',
    '["CANVAS","board","x",1,"mil"]',
    '["COMPONENT","pc1",1,0,100,200,0]',
    '["NET","n1","GND"]',
    '["NET","n2","VCC"]',
    '["LINE","l1",1,"GND",0,0,0,100,0,10]',
    '["LINE","l2",1,"GND",0,100,0,100,100,10]',
    '["VIA","v1",1,"GND",50,0]',
  ].join('\n');
  db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?)').run('d1', '原理图1', '原理图1', 1, enc(sch), 1, 1);
  db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?)').run('d2', 'PCB1', 'PCB1', 3, enc(pcb), 2, 2);
  db.prepare('INSERT INTO components VALUES (?,?,?,?)').run('R', 'R', 2, '');
  db.prepare('INSERT INTO devices VALUES (?,?,?,?)').run('dd1', 'Device:R', 'Device:R', '');
  db.close();
}

/** 造一个最小 .eprj3 文件夹工程 */
function makeFolderEprj(dir) {
  const name = path.basename(dir);
  fs.mkdirSync(path.join(dir, 'sch', 'Schematic1'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.eprj3'), JSON.stringify({ name, format: 'folder', pcb_count: 1, boards: [] }));
  const line = (head, body) => JSON.stringify({ type: head.type, ticket: head.ticket || 1, id: head.id || 'x' }) + '||' + JSON.stringify(body) + '|';
  const sym = (uuid, title) => [
    line({ type: 'DOCHEAD' }, { docType: 'SYMBOL', uuid }),
    line({ type: 'META' }, { title }),
    line({ type: 'PIN', id: 'p1' }, { name: '1' }),
  ].join('\n');
  const sch = [
    sym('s1', 'STC89C52RC'),
    line({ type: 'DOCHEAD' }, { docType: 'SCH_PAGE', uuid: 'page1' }),
    line({ type: 'META' }, { title: 'P1' }),
    line({ type: 'COMPONENT', id: 'e1' }, { partId: 'STC89C52RC.1', x: 0, y: 0, rotation: 0 }),
    line({ type: 'ATTR', id: 'a1' }, { parentId: 'e1', key: 'Designator', value: 'U1' }),
    line({ type: 'COMPONENT', id: 'e2' }, { partId: 'R.1', x: 10, y: 0, rotation: 0 }),
    line({ type: 'ATTR', id: 'a2' }, { parentId: 'e2', key: 'Designator', value: 'R1' }),
    line({ type: 'WIRE', id: 'w1' }, { zIndex: 1 }),
    line({ type: 'LINE', id: 'l1' }, { startX: 0, startY: 0, endX: 10, endY: 0, lineGroup: 'w1' }),
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'sch', 'Schematic1', 'P1.esch2'), sch);
  const pcb = [
    line({ type: 'DOCHEAD' }, { docType: 'PCB', uuid: 'pcb1' }),
    line({ type: 'META' }, { title: 'PCB1' }),
    line({ type: 'CANVAS' }, { unit: 'mil' }),
    line({ type: 'COMPONENT', id: 'pc1' }, { layerId: 1, x: 100, y: 200, angle: 0, attrs: { DeviceName: JSON.stringify({ name: 'STC89C52RC' }) } }),
    line({ type: 'ATTR', id: 'pa1' }, { parentId: 'pc1', key: 'Designator', value: 'U1' }),
    line({ type: 'NET', id: '["NET","GND"]' }, {}),
    line({ type: 'NET', id: '["NET","VCC"]' }, {}),
    line({ type: 'LINE', id: 'line1' }, { netName: 'GND', layerId: 1, startX: 0, startY: 0, endX: 300, endY: 0 }),
    line({ type: 'VIA', id: 'v1' }, { netName: 'GND' }),
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'pcb', 'PCB1.epcb2'), pcb);
  return dir;
}

test('decodeDataStr：base64 + gzip', () => {
  const text = '["DOCTYPE","SCH","1.1"]\n["COMPONENT","c1"]';
  const enc = 'base64' + zlib.gzipSync(Buffer.from(text)).toString('base64');
  assert.equal(decodeDataStr(enc), text);
  assert.equal(decodeDataStr('plain'), 'plain');
  assert.equal(decodeDataStr(''), '');
});

test('解析 SQLite .eprj：器件/网络/走线/过孔齐全', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eprj-sqlite-'));
  const file = path.join(dir, '测试板.eprj');
  makeSqliteEprj(file);
  const r = parseEprjFile(file);
  assert.equal(r.ok, true); assert.equal(r.format, 'sqlite');
  assert.equal(r.project.name, '测试板');
  assert.equal(r.summary.schematicCount, 1); assert.equal(r.summary.pcbCount, 1);
  assert.equal(r.summary.partCount, 2);
  assert.deepEqual(r.schematics[0].parts.map((p) => p.designator).sort(), ['R1', 'U1']);
  assert.equal(r.schematics[0].wires, 1); assert.equal(r.schematics[0].wireSegments, 3);
  assert.equal(r.summary.netCount, 2); assert.equal(r.summary.trackCount, 2);
  assert.equal(r.summary.trackLengthMil, 200);
  assert.equal(r.summary.viaCount, 1);
  assert.equal(r.summary.partTypes.R, 1);
  assert.equal(r.warnings.length, 0);
  assert.match(toAiDigest(r), /器件清单/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('解析 .eprj3 文件夹工程：多页/器件/走线', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eprj-folder-'));
  const proj = path.join(dir, 'FolderBoard');
  makeFolderEprj(proj);
  assert.equal(isFolderProject(proj), true);
  assert.equal(isFolderProject(path.join(proj, 'FolderBoard.eprj3')), true);
  const r = parseEprjFile(proj);
  assert.equal(r.ok, true); assert.equal(r.format, 'folder');
  assert.equal(r.project.name, 'FolderBoard');
  assert.equal(r.summary.schematicCount, 1); assert.equal(r.summary.pcbCount, 1);
  assert.equal(r.summary.partCount, 2);
  assert.equal(r.summary.netCount, 2);
  assert.equal(r.summary.trackCount, 1);
  assert.equal(r.summary.trackLengthMil, 300);
  assert.equal(r.summary.viaCount, 1);
  assert.deepEqual(r.schematics[0].parts.map((p) => p.designator).sort(), ['R1', 'U1']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('parseRecordDocs：DOCHEAD 分段正确', () => {
  const text = '{"type":"DOCHEAD","ticket":1}||{"docType":"SYMBOL","uuid":"a"}|\n{"type":"META","id":"m"}||{"title":"T"}|\n{"type":"DOCHEAD","ticket":2}||{"docType":"SCH_PAGE","uuid":"b"}|\n{"type":"COMPONENT","id":"c"}||{"x":1}|';
  const docs = parseRecordDocs(text);
  assert.equal(docs.length, 2);
  assert.equal(docs[0].docType, 'SYMBOL'); assert.equal(docs[0].records.length, 1);
  assert.equal(docs[1].docType, 'SCH_PAGE'); assert.equal(docs[1].records[0].body.x, 1);
});

test('aggregateSummary：多页累加', () => {
  const s = aggregateSummary({ schematics: [{ parts: [{ designator: 'R1' }, { designator: 'R2' }], wires: 3, wireSegments: 5 }, { parts: [{ designator: 'C1' }], wires: 1, wireSegments: 2 }], pcbs: [{ components: [1], nets: 4, tracks: 10, trackLength: 500, vias: 2 }, { components: [2], nets: 1, tracks: 1, trackLength: 100, vias: 9 }], components: [], devices: [] });
  assert.equal(s.partCount, 3); assert.equal(s.wireCount, 4); assert.equal(s.wireSegments, 7);
  assert.equal(s.pcbComponentCount, 2); assert.equal(s.netCount, 5); assert.equal(s.trackCount, 11);
  assert.equal(s.trackLengthMil, 600); assert.equal(s.viaCount, 11);
});

test('fallbackAnalysis：不配 AI 也能给出识别 + 评估', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eprj-fb-'));
  const file = path.join(dir, '测试板.eprj'); makeSqliteEprj(file);
  const r = parseEprjFile(file);
  const f = fallbackAnalysis(r);
  assert.equal(f.ok, true); assert.equal(f.fallback, true);
  assert.match(f.analysis.identity.boardType, /主控板|电源/);
  assert.equal(f.analysis.identity.mcu, 'STC89C52RC');
  assert.ok(f.analysis.assessment.strengths.length >= 2);
  assert.ok(['原型', '可打样'].includes(f.analysis.assessment.maturity));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fallbackAnalysis：空工程给出高频风险提示', () => {
  const f = fallbackAnalysis({ summary: { schematicCount: 1, pcbCount: 0, partCount: 0, netCount: 0, trackCount: 0, viaCount: 0 }, schematics: [], pcbs: [], components: [], devices: [] });
  assert.equal(f.analysis.assessment.risks[0].level, 'high');
  assert.match(f.analysis.assessment.risks[0].item, /PCB/);
});

test('扫描：同时发现 SQLite 与文件夹工程', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eprj-scan-'));
  makeSqliteEprj(path.join(dir, '单文件.eprj'));
  makeFolderEprj(path.join(dir, '文件夹工程'));
  const files = scanEprjFiles(dir);
  assert.equal(files.length, 2, JSON.stringify(files));
  const kinds = files.map((f) => f.kind).sort();
  assert.deepEqual(kinds, ['file', 'folder']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('工具注册：3 个工程导入工具', () => {
  const names = TOOLS.filter((t) => t.group === 'project').map((t) => t.name);
  for (const n of ['project_import_scan', 'project_import_parse', 'project_import_analyze']) assert.ok(names.includes(n), n);
});

test('工具层：project_import_parse 解析真实构造工程', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eprj-tool-'));
  const file = path.join(dir, '测试板.eprj'); makeSqliteEprj(file);
  const { makePair } = await import('../tools/smoke.mjs');
  const p = await makePair({ dataDir: path.join(dir, 'data'), hub: { enabled: false } });
  const t = TOOLS.find((x) => x.name === 'project_import_parse');
  const r = await t.run(p.ctx, { file });
  assert.equal(r.ok, true);
  assert.equal(r.summary.partCount, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
