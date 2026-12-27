// ⚡ 电小樱 · 工程管理工具
import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs';
import { tool } from './registry.js';
import * as T from '../eda/project.js';
import { hub } from '../core/events.js';

const setCtx = (ctx, info) => { if (info?.projectName) { ctx.hub.current.project = info.projectName; ctx.hub.current.projectUuid = info.uuid; ctx.hub.current.boards = info.boards; } };

tool('project_create', {
  title: '新建工程', group: 'project',
  description: '⚡ 在立创EDA专业版新建 .eprj3 工程（半离线/离线模式，本地文件夹工程），自动创建原理图+PCB+板子。name 只能用字母/数字/中划线。',
  schema: { name: z.string().describe('工程名（字母数字中划线），如 esp32c3-mini'), friendly_name: z.string().optional().describe('显示名（可中文）'), description: z.string().optional() },
  async run(ctx, a) {
    const r = await ctx.transport.invoke(T.T_projectCreate, { name: a.name, friendlyName: a.friendly_name, description: a.description });
    setCtx(ctx, r); hub.log('project', `📁 新建工程 ${r.projectName}`, { uuid: r.uuid, boards: r.boards?.length });
    return { ...r, tip: '下一步：sch_place_component / sch_place_block 放器件，或直接 auto_design 全自动' };
  },
});

tool('project_info', {
  title: '当前工程信息', group: 'project', readOnly: true,
  description: '返回当前工程的板子/原理图/图页/PCB 的 UUID 与名称（后续工具的 board/page 参数要用）',
  schema: {},
  async run(ctx, a) { const r = await ctx.transport.invoke(T.T_projectInfo); setCtx(ctx, r.project ? { projectName: r.project.name, uuid: r.project.uuid, boards: r.boards } : null); return r; },
});

tool('project_list', {
  title: '工程列表', group: 'project', readOnly: true,
  description: '列出 EDA 内打开过的工程 + 本地工程目录下的 .eprj/.eprj2/.eprj3 文件夹（可直接 project_open）',
  schema: {},
  async run(ctx) {
    const local = []; const dir = ctx.cfg.projectsDir;
    try { for (const d of fs.readdirSync(dir, { withFileTypes: true })) { if (!d.isDirectory()) continue; const inner = fs.readdirSync(path.join(dir, d.name)); const eprj = inner.find((f) => /\.eprj\d?$/i.test(f)); if (eprj) local.push({ name: d.name, path: path.join(dir, d.name, eprj).replace(/\\/g, '/'), format: path.extname(eprj), modified: fs.statSync(path.join(dir, d.name)).mtime.toISOString() }); else if (/\.eprj\d?$/i.test(d.name)) local.push({ name: d.name.replace(/\.eprj\d?$/i, ''), path: path.join(dir, d.name).replace(/\\/g, '/'), format: path.extname(d.name) }); } } catch (e) { /* ignore */ }
    let eda = []; try { const r = await ctx.transport.invoke(T.T_projectList); eda = r.projects || []; } catch (e) { /* ignore */ }
    return { ok: true, projectsDir: dir, local, eda, tip: 'project_open(path=<local[].path>) 打开本地工程' };
  },
});

tool('project_open', {
  title: '打开工程', group: 'project',
  description: '打开本地 .eprj3/.eprj2/.elib 工程（官方 CLI 模式会新开一个编辑器窗口）。桥接模式请在 EDA 里手动打开后再操作。',
  schema: { path: z.string().describe('工程文件绝对路径（正斜杠）'), headless: z.boolean().optional().describe('无窗口模式（仅 CLI）') },
  async run(ctx, a) {
    if (ctx.transport.mode === 'bridge') return { ok: false, error: '桥接模式：请在立创EDA专业版里手动打开工程（扩展跟随当前激活窗口），然后用 project_info 确认' };
    const s = await ctx.transport.openSession(a.path.replace(/\\/g, '/'), { headless: !!a.headless });
    let info = null; try { info = await ctx.transport.invoke(T.T_projectInfo); setCtx(ctx, info.project ? { projectName: info.project.name, uuid: info.project.uuid, boards: info.boards } : null); } catch (e) { info = { error: e.message }; }
    hub.log('project', `📂 打开工程 ${path.basename(a.path)}`, { path: a.path, session: s.sessionId });
    return { ok: true, session: s, info, tip: '工程树就绪后用 project_info / sch_get_components 查看内容' };
  },
});

tool('project_save', {
  title: '保存工程', group: 'project',
  description: '保存原理图与 PCB 并等待落盘（关键步骤后调用，避免丢改动）',
  schema: {},
  async run(ctx) { const r = await ctx.transport.invoke(T.T_projectSave); hub.log('project', '💾 工程已保存', { project: r.projectName }); return { ...r, tip: '可用 project_snapshot 做备份' }; },
});

tool('project_snapshot', {
  title: '工程快照备份', group: 'project',
  description: '把本地工程文件夹打包成 zip 快照到 dataDir/snapshots（执行自动布局/布线等大改动前建议先快照）',
  schema: { project_dir: z.string().optional().describe('工程文件夹（默认按当前工程名在 projectsDir 下查找）') },
  async run(ctx, a) {
    const name = ctx.hub.current.project;
    let dir = a.project_dir || (name ? path.join(ctx.cfg.projectsDir, name) : null);
    if (!dir || !fs.existsSync(dir)) return { ok: false, error: `找不到工程目录 ${dir}（模拟器模式没有磁盘工程）` };
    const out = path.join(ctx.cfg.dataDir, 'snapshots', `${path.basename(dir)}_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}.zip`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const { execFileSync } = await import('node:child_process');
    try { execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${dir.replace(/'/g, "''")}\\*' -DestinationPath '${out.replace(/'/g, "''")}' -Force`], { stdio: 'ignore' }); } catch (e) { return { ok: false, error: '打包失败：' + e.message }; }
    hub.log('project', '🧷 工程快照', { file: out });
    return { ok: true, snapshot: out.replace(/\\/g, '/'), size: fs.statSync(out).size };
  },
});
