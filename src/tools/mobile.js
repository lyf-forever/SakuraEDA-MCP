// ⚡ 电小樱 · 移动端协作：手机扫码连 Hub → 看进度/效果图/动画、发指导、审批布局
import { z } from 'zod';
import os from 'node:os';
import QRCode from 'qrcode';
import { tool } from './registry.js';
import { sleep } from '../core/util.js';

/** 局域网地址（手机扫码用） */
export function lanUrls(cfg) {
  const port = cfg.hub?.port || 7357; const token = cfg.hub?.token || '';
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  const ips = []; const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
  const pref = ips.find((ip) => /^192\.168\./.test(ip)) || ips[0];
  return { local: `http://127.0.0.1:${port}/m/${q}`, lan: pref ? `http://${pref}:${port}/m/${q}` : null, dashboard: `http://127.0.0.1:${port}/`, lanIps: ips, token };
}

tool('mobile_status', {
  title: '📱手机端连接', group: 'mobile', readOnly: true,
  description: '📱 获取手机端（📱 Lyf · 樱花主题 PWA）的访问地址与二维码：同一 Wi‑Fi 下扫码即可远程查看进度/健康分/布局效果图/效果动画、发指导、审批布局。hub.enabled 时才有局域网地址。',
  schema: { qr: z.boolean().optional().describe('返回二维码 PNG（默认 true）') },
  async run(ctx, a) {
    const urls = lanUrls(ctx.cfg); const enabled = ctx.cfg.hub?.enabled !== false;
    let qr = null; if (a.qr !== false && urls.lan && enabled) { try { qr = await QRCode.toBuffer(urls.lan, { type: 'png', margin: 1, width: 320, color: { dark: '#b4285a', light: '#fff5f9' } }); } catch { qr = null; } }
    const pending = [...ctx.hub.approvals.values()].filter((x) => x.status === 'pending');
    return { ok: true, enabled, urls, hub: ctx.hubInfo ? ctx.hubInfo() : null, pendingApprovals: pending.map((x) => ({ id: x.id, title: x.title, type: x.type })), guidancePending: ctx.hub.guidance.filter((g) => !g.consumed).length, transport: ctx.transport?.mode, image: qr ? qr.toString('base64') : undefined, imageContent: !!qr, tip: enabled ? (urls.lan ? '手机连同一 Wi‑Fi 扫码；没有二维码就用 urls.lan' : '未检测到局域网 IP，只能本机访问') : '配置 hub.enabled=true（或 npx lceda-mcp hub）后可用手机端' };
  },
});

tool('guidance_take', {
  title: '读取手机端指导', group: 'mobile', readOnly: true,
  description: '⚡ 取一条手机端发来的“指导”（人类在手机上打的字，如 "把 LED 放到板边" / "先别布线，我看看效果图"）。每条只会被消费一次；wait_ms>0 时等待新指导（长轮询）。做完一步后主动问一下有没有新指导，是“远程指导”的关键。',
  schema: { wait_ms: z.number().optional().describe('最多等待多少毫秒（默认 0 立即返回，建议 5000~30000）') },
  async run(ctx, a) {
    const deadline = Date.now() + Math.min(a.wait_ms || 0, 55000); let g = null;
    while (!(g = ctx.hub.takeGuidance())) { if (Date.now() >= deadline) break; await sleep(400); }
    if (g) ctx.hub.log('guidance', `📖 AI 已读取指导：${g.text.slice(0, 60)}`, { id: g.id });
    return { ok: !!g, guidance: g, pending: ctx.hub.guidance.filter((x) => !x.consumed).length, tip: g ? '按指导行动；完成后用 publish_* / pcb_layout_preview 把结果推回手机' : (a.wait_ms ? '等待期间没有新指导' : '没有新指导（手机端在 /m/ 页面输入框发送）') };
  },
});

tool('approval_wait', {
  title: '等待手机端审批', group: 'mobile', readOnly: true,
  description: '等待手机端/控制台对某个审批（如布局效果图）做出决定。返回 approved / rejected / pending(超时) 与备注。',
  schema: { id: z.string().describe('审批 id（pcb_layout_preview(request_approval=true) 返回）'), timeout_ms: z.number().optional().describe('最多等待毫秒（默认 0=立即返回状态）') },
  async run(ctx, a) {
    const cur = ctx.hub.approvals.get(a.id); if (!cur) return { ok: false, error: `审批 ${a.id} 不存在` };
    const ap = (await ctx.hub.waitApproval(a.id, Math.min(a.timeout_ms || 0, 55000))) || cur;
    return { ok: true, approval: { id: ap.id, title: ap.title, status: ap.status, note: ap.note, type: ap.type }, tip: ap.status === 'approved' ? '执行：pcb_apply_layout(approval_id=…)' : ap.status === 'rejected' ? `按备注调整：${ap.note || '无备注'}` : '仍在等待；可再次 approval_wait(timeout_ms=30000)' };
  },
});

tool('approval_request', {
  title: '发起审批', group: 'mobile',
  description: '发起一个自定义审批（任意标题/数据）到手机端与控制台，例如 "即将覆铜并自动布线，是否继续？"。手机点批准/打回后用 approval_wait 读取。',
  schema: { title: z.string(), type: z.string().optional().describe('默认 confirm'), data: z.any().optional() },
  async run(ctx, a) { const ap = ctx.hub.requestApproval(a.type || 'confirm', a.title, a.data || {}); ctx.hub.current.pendingApproval = ap.id; return { ok: true, approval: { id: ap.id, title: ap.title, status: ap.status }, tip: `approval_wait(id="${ap.id}", timeout_ms=30000)` }; },
});

tool('guidance_reply', {
  title: '回复手机端', group: 'mobile',
  description: 'AI 给手机端回一条消息（显示在手机/控制台的事件流里），用于汇报进展或提问。',
  schema: { text: z.string().describe('回复内容'), ask: z.boolean().optional().describe('是否在等对方回复（手机端会高亮）') },
  async run(ctx, a) { ctx.hub.log('assistant', a.text, { ask: !!a.ask }); return { ok: true, tip: a.ask ? '用 guidance_take(wait_ms=20000) 等回复' : undefined }; },
});
