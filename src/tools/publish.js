// ⚡ 电小樱 · 发布工具：把任意产物/报告推到 个人网站(Lyf·樱花主题) + 控制台 + 手机端，可触发推送
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { tool, callTool } from './registry.js';
import { publish, webhookPush } from '../core/publish.js';
import { renderAll, loadFeed } from '../web/site/gen.js';
import { sniffMime } from '../core/util.js';
import { reportMarkdown } from './workflow.js';

const TYPES = ['layout-preview', 'firmware-animation', 'report', 'fab-check', 'screenshot', 'bom', 'export', 'note'];

tool('publish_artifact', {
  title: '发布产物', group: 'publish',
  description: '⚡ 把文件/图片/文本发布到个人网站（Lyf · 樱花主题）、控制台与手机端，并（可选）触发手机推送（Server酱/Bark/企微）。files 支持 base64（image_b64）或本地路径。',
  schema: { type: z.enum(TYPES).optional().describe('产物类型（默认按文件推断）'), title: z.string().describe('标题，如 "v1.2 布局效果图"'), summary: z.string().optional().describe('一句话说明（会显示在网站卡片和推送里）'), files: z.array(z.string()).optional().describe('本地文件路径列表'), image_b64: z.string().optional().describe('PNG/JPEG base64（不需 data: 前缀）'), image_name: z.string().optional().describe('图片文件名，默认 image.png'), text: z.string().optional().describe('文本/Markdown 内容（存为 note.md）'), notify: z.boolean().optional().describe('触发 webhook 推送（默认 true）'), meta: z.any().optional() },
  async run(ctx, a) {
    const files = [];
    for (const f of a.files || []) { const p = path.resolve(f); if (!fs.existsSync(p)) return { ok: false, error: `文件不存在：${p}` }; const buf = fs.readFileSync(p); files.push({ name: path.basename(p), buffer: buf, mime: sniffMime(buf) }); }
    if (a.image_b64) { const b64 = a.image_b64.replace(/^data:[^;]+;base64,/, ''); const buf = Buffer.from(b64, 'base64'); files.push({ name: a.image_name || 'image.png', buffer: buf, mime: sniffMime(buf) }); }
    if (a.text) files.push({ name: 'note.md', string: a.text, mime: 'text/markdown' });
    if (!files.length) return { ok: false, error: '至少提供 files / image_b64 / text 之一' };
    let type = a.type; if (!type) { const n = files[0].name; type = /layout/i.test(n) ? 'layout-preview' : /\.gif$|fx_/i.test(n) ? 'firmware-animation' : /\.(png|jpe?g|svg)$/i.test(n) ? 'screenshot' : /\.csv$/i.test(n) ? 'bom' : /\.zip$|gerber/i.test(n) ? 'export' : 'report'; }
    const project = ctx.hub.current.project || 'default';
    const r = publish(ctx, { project, type, title: a.title, summary: a.summary, files, meta: a.meta, notify: a.notify !== false });
    return { ok: true, id: r.entry.id, type, project, files: r.files.map((f) => ({ name: f.name, size: f.size, mime: f.mime, url: r.urls.files[r.files.indexOf(f)] })), site: r.urls.site, home: r.urls.home, localPreview: r.localPreview, siteDir: r.siteDir.replace(/\\/g, '/'), artifactId: r.artifactId, tip: ctx.cfg.site?.baseUrl ? '网站 baseUrl 已配置，链接可直接分享' : '设置 site.baseUrl（或 env LCEDA_MCP_SITE_URL）后链接指向正式站点；本地可用 /site/ 预览' };
  },
});

tool('publish_report', {
  title: '发布设计报告', group: 'publish',
  description: '⚡ 生成并发布一份报告到网站/手机：kind=health（健康评分）/ review（规则评审）/ fab（投产检查）/ full（全部，可叠加 AI 解说）。Markdown + JSON 双格式。',
  schema: { kind: z.enum(['health', 'review', 'fab', 'full']).optional().describe('默认 full'), ai_narrate: z.boolean().optional().describe('AI 写一段解说（需配置 AI）'), title: z.string().optional(), notify: z.boolean().optional() },
  async run(ctx, a) {
    const kind = a.kind || 'full';
    const design = await callTool(ctx, 'design_health', { ai_narrate: !!a.ai_narrate, publish_report: false });
    if (design.ok === false) return design;
    let rules = null, fab = null;
    if (kind === 'review' || kind === 'full') rules = (await callTool(ctx, 'design_review', { publish_report: false })).rules;
    if (kind === 'fab' || kind === 'full') fab = await callTool(ctx, 'fab_ready_check', { publish_report: false });
    const title = a.title || `${ctx.hub.current.project || '设计'} ${{ health: '健康报告', review: '评审报告', fab: '投产检查', full: '设计报告' }[kind]} · ${design.grade} 级 ${design.score} 分`;
    const markdown = reportMarkdown(title, { health: design, rules, fab, narration: design.narration, project: ctx.hub.current.project });
    const project = ctx.hub.current.project || 'default';
    const r = publish(ctx, { project, type: 'report', title, summary: design.summary, files: [{ name: 'report.md', string: markdown, mime: 'text/markdown' }, { name: 'report.json', string: JSON.stringify({ health: design, rules, fab }, null, 1), mime: 'application/json' }], meta: { score: design.score, grade: design.grade, kind }, notify: a.notify !== false });
    return { ok: true, title, kind, score: design.score, grade: design.grade, site: r.urls.site, localPreview: r.localPreview, report: r.files.find((f) => f.name.endsWith('.md'))?.path.replace(/\\/g, '/'), markdown: markdown.slice(0, 1500), artifactId: r.artifactId };
  },
});

tool('site_status', {
  title: '个人网站状态', group: 'publish', readOnly: true,
  description: '查看个人网站（樱花主题）的目录、条目、配置，以及最近发布的产物。',
  schema: {},
  async run(ctx) {
    const dir = ctx.cfg.site?.dir || path.join(ctx.cfg.dataDir, 'site'); const feed = loadFeed(dir);
    const projects = {}; for (const e of feed.entries) projects[e.project] = (projects[e.project] || 0) + 1;
    return { ok: true, siteDir: dir.replace(/\\/g, '/'), exists: fs.existsSync(path.join(dir, 'index.html')), title: ctx.cfg.site?.title, subtitle: ctx.cfg.site?.subtitle, baseUrl: ctx.siteBaseUrl || ctx.cfg.site?.baseUrl || null, pushConfigured: !!ctx.cfg.site?.pushUrl, autoPublish: ctx.cfg.site?.autoPublish !== false, entries: feed.entries.length, projects, recent: feed.entries.slice(0, 10).map((e) => ({ t: e.t, project: e.project, type: e.type, title: e.title, files: e.files })), tip: 'site_rebuild 重新生成；把 siteDir 部署到任意静态托管（GitHub Pages / Vercel / Nginx）即可上线' };
  },
});

tool('site_rebuild', {
  title: '重建个人网站', group: 'publish',
  description: '按 feed 重新生成全部静态页面（改主题/标题后用）。',
  schema: {},
  async run(ctx) { const dir = ctx.cfg.site?.dir || path.join(ctx.cfg.dataDir, 'site'); const r = renderAll(dir, ctx.cfg.site); ctx.hub.log('publish', '🌐 网站已重建', { dir }); return { ok: true, siteDir: dir.replace(/\\/g, '/'), ...r, preview: '/site/' }; },
});

tool('push_notify', {
  title: '手机推送', group: 'publish',
  description: '通过 webhook 给手机推一条通知（Server酱 / Bark / PushPlus / 企业微信机器人，在配置 site.pushUrl）。',
  schema: { title: z.string(), content: z.string(), url: z.string().optional().describe('点击打开的链接') },
  async run(ctx, a) { if (!ctx.cfg.site?.pushUrl) return { ok: false, error: '未配置 site.pushUrl', tip: 'Server酱: https://sctapi.ftqq.com/<SENDKEY>.send · Bark: https://api.day.app/<KEY> · 企微: https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…' }; const r = await webhookPush(ctx.cfg.site.pushUrl, a); ctx.hub.log('publish', `📲 推送：${a.title}`, { ok: r.ok }); return { ...r }; },
});
