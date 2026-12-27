// ⚡ 电小樱 · 工程管理模板（在 EDA 内执行）
import { make } from './build.js';
import { PRELUDE } from './prelude.js';

/** 环境信息：版本、运行模式、工程目录、当前工程 */
export const T_envInfo = make('T_envInfo', `
const env = eda.sys_Environment;
out.version = env.getEditorCurrentVersion ? env.getEditorCurrentVersion(true) : null;
out.versionFull = env.getEditorCurrentVersion ? env.getEditorCurrentVersion() : null;
out.isClient = env.isClient ? env.isClient() : null;
out.isHalfOffline = has(env, 'isHalfOfflineMode') ? env.isHalfOfflineMode() : null;
try { out.projectPaths = eda.sys_FileSystem.getProjectsPaths(); } catch (e) { out.projectPaths = []; }
try { out.librariesPaths = eda.sys_FileSystem.getLibrariesPaths(); } catch (e) { out.librariesPaths = []; }
try { const c = await ctx(); out.project = { uuid: c.projectUuid, name: c.projectName, description: c.description, boards: c.boards }; } catch (e) { out.project = null; }
out.hasSourceApi = has(eda, 'sch_SourcePrimitiveComponent');
out.capabilities = { sourceApi: out.hasSourceApi, drcDetailed: has(eda.pcb_Drc, 'checkDetailed'), ultraFastRoute: has(eda.pcb_Document, 'startAutoRouting'), fanout: has(eda.pcb_Document, 'fanout'), autoLayoutPcb: has(eda.pcb_Document, 'autoLayout'), autoLayoutSch: has(eda.sch_Document, 'autoLayout'), autoRouteSch: has(eda.sch_Document, 'autoRouting'), batchSearch: has(eda.lib_Device, 'batchSearchDevices'), waitForReady: has(eda.dmt_Project, 'waitForReady') };
return out;
`);

/** 新建工程（.eprj3 文件夹工程，半离线/离线模式） */
export const T_projectCreate = make('T_projectCreate', `
const name = String(A.name || '').trim().replace(/[^a-zA-Z0-9-_]/g, '-');
if (!name) throw new Error('工程名称不能为空（字母/数字/中划线）');
// 切换工程前先保存当前文档：真实 EDA 在「未保存」时会弹确认框，CLI 无法点击 → 直接报错
 try { if (has(eda.sch_Document, 'save')) await eda.sch_Document.save(); } catch (e) {}
 try { if (has(eda.pcb_Document, 'save')) await eda.pcb_Document.save(); } catch (e) {}
 await sleep(300);
const baseFriendly = A.friendlyName || name;
const fmt = (typeof EDMT_ProjectFileFormat !== 'undefined' && EDMT_ProjectFileFormat.EPRJ3) ? EDMT_ProjectFileFormat.EPRJ3 : 'EPRJ3';
// 真实 EDA 里「显示名」也要求唯一：重名时 createProject 返回 undefined（不报错）。自动加后缀重试。
let uuid = null; let friendly = baseFriendly;
for (let i = 0; i < 6 && !uuid; i++) {
  friendly = i === 0 ? baseFriendly : baseFriendly + '-' + (i + 1);
  try { uuid = await eda.dmt_Project.createProject(friendly, name, undefined, undefined, A.description || '⚡ by SakuraEDA MCP', undefined, fmt); } catch (e) { if (i === 5) throw e; }
}
if (!uuid) throw new Error('创建工程失败：工程名 "' + name + '" 或显示名 "' + baseFriendly + '" 重复/含非法字符（显示名也要唯一）。换个 friendly_name 再试。');
const opened = await eda.dmt_Project.openProject(uuid);
if (has(eda.dmt_Project, 'waitForReady')) { try { await eda.dmt_Project.waitForReady(uuid, 30000); } catch (e) { await sleep(1500); } } else await sleep(1500);
let c = await ctx();
if (!c.boards.length) { await sleep(1200); c = await ctx(); }
const created = [];
if (!c.boards.length) {
  const schUuid = await eda.dmt_Schematic.createSchematic();
  await sleep(800);
  const pcbUuid = await eda.dmt_Pcb.createPcb();
  await sleep(800);
  const boardName = await eda.dmt_Board.createBoard(schUuid, pcbUuid);
  created.push({ schUuid, pcbUuid, boardName });
  await sleep(1500);
  if (has(eda.dmt_Project, 'waitForReady')) await eda.dmt_Project.waitForReady(uuid, 30000);
  c = await ctx();
}
out.uuid = uuid; out.opened = opened; out.projectName = c.projectName; out.friendlyName = c.projectName; out.description = c.description; out.boards = c.boards; out.created = created; out.requestedFriendly = baseFriendly; out.friendly = friendly;
return out;
`);

/** 当前工程详情 */
export const T_projectInfo = make('T_projectInfo', `
const c = await ctx();
out.project = { uuid: c.projectUuid, name: c.projectName, description: c.description };
out.boards = c.boards;
try {
  const comps = await eda.sch_PrimitiveComponent.getAll(undefined, true);
  out.loadedComponents = comps.length;
  out.loadedPages = [...new Set(comps.map((x) => safe(() => x.getState_Designator(), '?')))].length;
} catch (e) { out.loadedComponents = null; }
return out;
`);

/** 工程列表（当前工作区内的工程 UUID 与简略信息） */
export const T_projectList = make('T_projectList', `
let uuids = [];
try { uuids = (await eda.dmt_Project.getAllProjectsUuid()) || []; } catch (e) { out.error = errMsg(e); }
out.projects = [];
for (const u of uuids.slice(0, 300)) {
  try { const b = await eda.dmt_Project.getProjectInfo(u); out.projects.push({ uuid: u, friendlyName: b && b.friendlyName, name: b && b.name, folderUuid: b && b.folderUuid, description: b && b.description }); }
  catch (e) { out.projects.push({ uuid: u, error: errMsg(e) }); }
}
return out;
`);

/** 保存全部文档并等待落盘 */
export const T_projectSave = make('T_projectSave', `
const c = await ctx();
out.saved = {};
try { if (has(eda.sch_Document, 'save')) { await eda.sch_Document.save(); out.saved.schematic = true; } } catch (e) { out.saved.schematic = errMsg(e); }
try { if (has(eda.pcb_Document, 'save')) { await eda.pcb_Document.save(); out.saved.pcb = true; } } catch (e) { out.saved.pcb = errMsg(e); }
try { if (has(eda.dmt_Project, 'waitForReady')) await eda.dmt_Project.waitForReady(c.projectUuid, 30000); } catch (e) {}
out.projectUuid = c.projectUuid; out.projectName = c.projectName;
return out;
`);

/** 等待工程/文档就绪（通用） */
export const T_waitReady = make('T_waitReady', `
const t0 = Date.now();
if (A.projectUuid && has(eda.dmt_Project, 'waitForReady')) out.projectReady = await eda.dmt_Project.waitForReady(A.projectUuid, A.timeoutMs || 30000);
if (A.docUuid) { try { await openDoc(A.docUuid, A.timeoutMs || 30000); out.docReady = true; } catch (e) { out.docReady = false; out.error = errMsg(e); } }
if (has(eda.sch_Document, 'waitForAllDocsConsistent')) { try { out.consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: A.timeoutMs || 30000 }); } catch (e) { out.consistent = errMsg(e); } }
out.durationMs = Date.now() - t0;
return out;
`);

/** 查询 API 文档（无 CLI 时通过扩展桥接也能查） */
export const T_docApi = make('T_docApi', `
if (!has(eda.sys_Tool, 'getApiDocs') && !has(eda.sys_Tool, 'getApiDocument')) {
  // 兼容：不同版本方法名不同，尝试常见入口
  const cands = ['getApiDocs', 'getApiDocument', 'getApiInfo', 'queryApi'];
  const k = cands.find((x) => has(eda.sys_Tool, x));
  if (!k) { out.available = Object.keys(eda.sys_Tool || {}); out.hint = '该版本没有文档查询 API，请使用离线索引 doc_api（来自 @jlceda/pro-api-types）'; return out; }
  out.result = await eda.sys_Tool[k](A.args || {});
  return out;
}
out.result = await eda.sys_Tool.getApiDocs(A.args || {});
return out;
`);
