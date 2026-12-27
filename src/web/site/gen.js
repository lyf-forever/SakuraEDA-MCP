// ⚡ 电小樱 · 个人网站生成器（Lyf · 樱花主题）
// 目录结构：<siteDir>/index.html · projects/<slug>/index.html · projects/<slug>/files/* · data/feed.json · assets/*
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATE_DIR = path.resolve(__dirname, '..', '..', '..', 'site-template');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) => String(s || 'project').toLowerCase().replace(/[^\w\u4e00-\u9fa5.-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
const fmtTime = (iso) => { try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch { return iso; } };

export function loadFeed(siteDir) { try { return JSON.parse(fs.readFileSync(path.join(siteDir, 'data', 'feed.json'), 'utf8')); } catch { return { version: 1, entries: [] }; } }
export function saveFeed(siteDir, feed) { fs.mkdirSync(path.join(siteDir, 'data'), { recursive: true }); fs.writeFileSync(path.join(siteDir, 'data', 'feed.json'), JSON.stringify(feed, null, 1)); }
export function ensureAssets(siteDir) {
  const dst = path.join(siteDir, 'assets'); fs.mkdirSync(dst, { recursive: true });
  for (const f of ['sakura.css', 'sakura.js']) { const src = path.join(TEMPLATE_DIR, 'assets', f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dst, f)); }
  return dst;
}

const page = ({ title, site, body, desc = '' }) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${esc(site.title)}</title><meta name="description" content="${esc(desc)}"><meta name="theme-color" content="#140a1e"><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E🌸%3C/text%3E%3C/svg%3E"><link rel="stylesheet" href="${site.root}assets/sakura.css"></head>
<body><canvas id="petals"></canvas><div class="wrap">${body}</div><script src="${site.root}assets/sakura.js"></script></body></html>`;

export function renderHome(siteDir, cfg = {}) {
  const site = { title: cfg.title || 'Lyf', subtitle: cfg.subtitle || '樱花硬件实验室 · Sakura Hardware Lab', root: './' };
  const feed = loadFeed(siteDir);
  const projects = new Map();
  for (const e of feed.entries) { if (!projects.has(e.project)) projects.set(e.project, { name: e.project, title: e.projectTitle || e.project, entries: [], score: null, preview: null }); const p = projects.get(e.project); p.entries.push(e); if (e.meta?.health?.score != null) p.score = Math.max(p.score ?? 0, e.meta.health.score); if (e.type === 'layout-preview' && !p.preview) p.preview = e; }
  const cards = [...projects.values()].map((p) => `<a class="card" href="projects/${slug(p.name)}/"><h3>🌸 ${esc(p.title)}</h3><div class="meta">${p.entries.length} 条更新 · 最近 ${fmtTime(p.entries[0].t)}</div>${p.score != null ? `<div class="score">${p.score}<span style="font-size:14px;color:var(--plum-300)">/100 健康分</span></div>` : ''}${p.preview?.files?.[0] ? `<img loading="lazy" src="projects/${slug(p.name)}/files/${esc(p.preview.files[0])}" alt="布局预览">` : ''}<div style="margin-top:10px">${[...new Set(p.entries.map((e) => e.type))].map((t) => `<span class="badge ${t}">${typeLabel(t)}</span>`).join('')}</div></a>`).join('');
  const feedHtml = feed.entries.slice(0, 30).map((e) => `<li><time>${fmtTime(e.t)}</time><div><a href="projects/${slug(e.project)}/#${e.id}"><b>${esc(e.title)}</b></a><div style="color:var(--plum-300)">${esc(e.project)} · ${typeLabel(e.type)}</div></div></li>`).join('');
  const body = `<header class="hero"><div class="logo"><span class="bolt">⚡</span> ${esc(site.title)} <span style="font-size:26px">🌸</span></div><div class="tag"><b>${esc(site.subtitle)}</b><br>由 电小樱 SakuraEDA MCP 自动发布 · AI 硬件设计 · 布局效果图 · 固件效果动画</div><div style="flex:1"></div><span class="pill"><span class="dot"></span>在线 · ${feed.entries.length} 条作品</span></header>
<h2>项目</h2><div class="grid">${cards || '<div class="card">还没有项目，快去用 MCP 做一块板子吧～</div>'}</div>
<h2>动态</h2><ul class="feed">${feedHtml || '<li>暂无动态</li>'}</ul>
<footer><span>© ${new Date().getFullYear()} ${esc(site.title)} · ⚡ SakuraEDA MCP</span><span>made with 🌸 &amp; ⚡ by Lyf</span></footer>`;
  const html = page({ title: '首页', site, body, desc: site.subtitle });
  fs.writeFileSync(path.join(siteDir, 'index.html'), html);
  return html;
}

export function renderProject(siteDir, projectName, cfg = {}) {
  const site = { title: cfg.title || 'Lyf', subtitle: cfg.subtitle || '', root: '../../' };
  const feed = loadFeed(siteDir); const s = slug(projectName);
  const entries = feed.entries.filter((e) => e.project === projectName);
  const title = entries[0]?.projectTitle || projectName;
  const sections = entries.map((e) => {
    const files = (e.files || []).map((f) => { const ext = f.split('.').pop().toLowerCase(); const src = `files/${esc(f)}`; if (ext === 'gif' || ext === 'png' || ext === 'jpg') return `<div class="viewer"><img src="${src}" alt="${esc(e.title)}"></div>`; if (ext === 'svg') return `<div class="viewer"><img src="${src}" alt="${esc(e.title)}"></div>`; if (ext === 'html') return `<div class="viewer"><iframe src="${src}" loading="lazy"></iframe></div>`; if (ext === 'json') return `<details><summary>${esc(f)}</summary><pre>${esc(fs.readFileSync(path.join(siteDir, 'projects', s, 'files', f), 'utf8').slice(0, 20000))}</pre></details>`; if (ext === 'md') return `<div style="white-space:pre-wrap;font-size:14px;line-height:1.6">${esc(fs.readFileSync(path.join(siteDir, 'projects', s, 'files', f), 'utf8').slice(0, 12000))}</div>`; return `<p><a href="${src}" download>⬇ ${esc(f)}</a></p>`; }).join('');
    const meta = e.meta || {}; const health = meta.health ? `<div class="row"><span class="score">${meta.health.score}</span><span>${esc(meta.health.summary || '')}</span></div>` : '';
    return `<section id="${e.id}"><h2>${typeEmoji(e.type)} ${esc(e.title)} <span class="badge ${e.type}">${typeLabel(e.type)}</span></h2><div class="meta" style="color:var(--plum-300);font-size:13px">${fmtTime(e.t)}${e.meta?.transport ? ` · via ${esc(e.meta.transport)}` : ''}</div>${health}${e.summary ? `<p style="color:var(--sakura-100)">${esc(e.summary)}</p>` : ''}${files}</section>`;
  }).join('');
  const best = entries.map((e) => e.meta?.health?.score).filter((x) => x != null);
  const body = `<header class="hero"><div class="logo"><span class="bolt">⚡</span> ${esc(title)}</div><div style="flex:1"></div>${best.length ? `<span class="pill">最佳健康分 ${Math.max(...best)}</span>` : ''}<a class="btn secondary" href="${site.root}">← 返回首页</a></header><div class="tag">${esc(site.subtitle)}</div>${sections || '<p>暂无内容</p>'}<footer><a class="btn secondary" href="${site.root}">← 返回首页</a><span>⚡ SakuraEDA MCP · by Lyf</span></footer>`;
  const dir = path.join(siteDir, 'projects', s); fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
  const html = page({ title, site, body, desc: `${title} 的布局预览、固件效果动画与设计报告` });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  return { html, dir, url: `projects/${s}/` };
}

export function renderAll(siteDir, cfg) { ensureAssets(siteDir); const home = renderHome(siteDir, cfg); const feed = loadFeed(siteDir); const projects = [...new Set(feed.entries.map((e) => e.project))].map((p) => renderProject(siteDir, p, cfg)); return { home, projects }; }

const TYPE_LABEL = { 'layout-preview': '布局效果图', 'firmware-animation': '固件效果动画', 'report': '设计报告', 'fab-check': '投产检查', 'screenshot': '截图', 'bom': 'BOM', 'export': '生产文件', 'note': '笔记' };
const TYPE_EMOJI = { 'layout-preview': '🖼️', 'firmware-animation': '🎬', 'report': '📋', 'fab-check': '🏭', 'screenshot': '📸', 'bom': '🧾', 'export': '📦', 'note': '📝' };
export const typeLabel = (t) => TYPE_LABEL[t] || t; export const typeEmoji = (t) => TYPE_EMOJI[t] || '✨';
export { slug, esc, fmtTime };
