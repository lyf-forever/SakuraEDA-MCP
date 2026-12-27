// ⚡ 电小樱 · 发布：把产物（布局效果图 / 固件动画 / 报告 / 截图）推到 个人网站 + 控制台 + 手机端(+可选推送)
import fs from 'node:fs';
import path from 'node:path';
import { renderAll, loadFeed, saveFeed, slug, typeLabel } from '../web/site/gen.js';
import { nowIso, uid, sniffMime } from './util.js';

/**
 * @param ctx {cfg, hub, siteBaseUrl?}
 * @param pub {project, type, title, summary?, files:[{name, buffer|base64|string, mime?}], meta?, notify?, pushText?}
 */
export function publish(ctx, pub) {
  const { cfg, hub } = ctx;
  const siteDir = cfg.site?.dir || path.join(cfg.dataDir, 'site');
  const s = slug(pub.project);
  const filesDir = path.join(siteDir, 'projects', s, 'files'); fs.mkdirSync(filesDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const files = [];
  for (const f of pub.files || []) {
    const name = `${stamp}_${f.name}`.replace(/[^\w.\-\u4e00-\u9fa5]+/g, '_');
    const buf = Buffer.isBuffer(f.buffer) ? f.buffer : f.base64 ? Buffer.from(f.base64, 'base64') : Buffer.from(String(f.string ?? ''), 'utf8');
    fs.writeFileSync(path.join(filesDir, name), buf);
    files.push({ name, size: buf.length, mime: f.mime || sniffMime(buf) });
  }
  const feed = loadFeed(siteDir);
  const entry = { id: uid(8), t: nowIso(), project: pub.project, projectTitle: pub.projectTitle || pub.project, type: pub.type, title: pub.title, summary: pub.summary || null, files: files.map((f) => f.name), meta: pub.meta || {} };
  feed.entries.unshift(entry); if (feed.entries.length > 500) feed.entries.length = 500;
  saveFeed(siteDir, feed);
  renderAll(siteDir, cfg.site);
  const base = (ctx.siteBaseUrl || cfg.site?.baseUrl || '').replace(/\/$/, '');
  const urls = { site: base ? `${base}/projects/${s}/` : null, home: base || null, files: files.map((f) => `${base}/projects/${s}/files/${f.name}`) };
  const art = hub.addArtifact({ type: pub.type, typeLabel: typeLabel(pub.type), title: pub.title, project: pub.project, url: urls.site, localUrl: `/site/projects/${s}/`, fileUrls: files.map((f) => `/site/projects/${s}/files/${f.name}`), fileNames: files.map((f) => f.name), meta: pub.meta, summary: pub.summary });
  hub.log('publish', `🌸 发布：${pub.title}`, { project: pub.project, type: pub.type, files: files.map((f) => f.name) });
  hub.track('publishes');
  if (pub.type === 'layout-preview') hub.track('previews');
  if (pub.type === 'firmware-animation') hub.track('animations');
  const current = hub.current; if (pub.type === 'layout-preview') current.lastPreview = { ...(current.lastPreview || {}), title: pub.title, url: art.localUrl, fileUrls: art.fileUrls, t: entry.t };
  if (pub.type === 'firmware-animation') current.lastAnimation = { ...(current.lastAnimation || {}), title: pub.title, url: art.localUrl, fileUrls: art.fileUrls, t: entry.t };
  let push = null;
  if (pub.notify !== false && cfg.site?.pushUrl) push = webhookPush(cfg.site.pushUrl, { title: `🌸 ${pub.title}`, content: pub.pushText || pub.summary || `项目 ${pub.project} 有新内容：${typeLabel(pub.type)}`, url: urls.site || urls.files[0] || '', project: pub.project }).then((r) => (push = r)).catch((e) => ({ ok: false, error: e.message }));
  return { ok: true, entry, files: files.map((f) => ({ ...f, path: path.join(filesDir, f.name) })), siteDir, projectDir: path.join(siteDir, 'projects', s), urls, artifactId: art.id, localPreview: `/site/projects/${s}/` };
}

/** 通用 Webhook 推送（Server酱 / Bark / PushPlus / 企业微信机器人 等兼容：title/content/url） */
export async function webhookPush(url, { title, content, url: link }) {
  if (!url) return { ok: false, error: 'no pushUrl' };
  const isWx = /qyapi\.weixin\.qq\.com/.test(url); const isPushPlus = /pushplus/.test(url); const isBark = /bark\./i.test(url); const isServerChan = /sctapi\.ftqq\.com/.test(url);
  try {
    let res;
    if (isBark) { res = await fetch(`${url.replace(/\/$/, '')}/${encodeURIComponent(title)}/${encodeURIComponent(content)}?url=${encodeURIComponent(link)}`); }
    else if (isWx) { res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msgtype: 'news', news: { articles: [{ title, description: content, url: link }] } }) }); }
    else { const body = isPushPlus ? { title, content, topic: '' } : isServerChan ? { title, desp: `${content}\n\n[打开查看](${link})` } : { title, content, url: link }; res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
    const text = await res.text().catch(() => '');
    return { ok: res.ok, status: res.status, response: text.slice(0, 200) };
  } catch (e) { return { ok: false, error: e.message }; }
}
