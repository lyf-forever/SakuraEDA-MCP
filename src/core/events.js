// ⚡ 电小樱 · 事件总线 / 状态中心 / 成就系统
// 所有工具执行都会在这里留下痕迹：控制台、手机端、个人网站都从这里取数据。
import { EventEmitter } from 'node:events';
import { nowIso, uid } from './util.js';

export const ACHIEVEMENTS = [
  { id: 'first_call', icon: '⚡', name: '初次通电', desc: '第一次调用电小樱工具', cond: (s) => s.toolCalls >= 1, xp: 10 },
  { id: 'first_search', icon: '🔍', name: '淘件新手', desc: '完成第一次器件搜索', cond: (s) => s.partsSearched >= 1, xp: 10 },
  { id: 'first_place', icon: '🧩', name: '落笔成图', desc: '放置第一个原理图器件', cond: (s) => s.componentsPlaced >= 1, xp: 20 },
  { id: 'ten_parts', icon: '🏗️', name: '小有规模', desc: '累计放置 10 个器件', cond: (s) => s.componentsPlaced >= 10, xp: 30 },
  { id: 'fifty_parts', icon: '🏙️', name: '电路城市', desc: '累计放置 50 个器件', cond: (s) => s.componentsPlaced >= 50, xp: 60 },
  { id: 'first_wire', icon: '🔌', name: '一线牵', desc: '画出第一根导线', cond: (s) => s.wiresDrawn >= 1, xp: 10 },
  { id: 'wire_100', icon: '🕸️', name: '走线织网', desc: '累计 100 根导线', cond: (s) => s.wiresDrawn >= 100, xp: 60 },
  { id: 'sch_drc_clean', icon: '✅', name: '原理图零瑕疵', desc: '原理图 DRC 全部通过', cond: (s) => s.schDrcPasses >= 1, xp: 50 },
  { id: 'first_move', icon: '📦', name: '搬进 PCB', desc: '第一次移动 PCB 器件', cond: (s) => s.pcbMoves >= 1, xp: 20 },
  { id: 'first_route', icon: '🛤️', name: '通车啦', desc: '完成第一次自动布线', cond: (s) => s.routesRun >= 1, xp: 50 },
  { id: 'pcb_drc_clean', icon: '🏅', name: 'PCB 零违规', desc: 'PCB DRC 全部通过', cond: (s) => s.pcbDrcPasses >= 1, xp: 100 },
  { id: 'first_export', icon: '📤', name: '交付工厂', desc: '导出第一份生产文件', cond: (s) => s.exports >= 1, xp: 30 },
  { id: 'first_preview', icon: '🖼️', name: '先看后动', desc: '生成第一张布局效果图', cond: (s) => s.previews >= 1, xp: 20 },
  { id: 'first_ai', icon: '🤖', name: 'AI 搭档', desc: '第一次呼叫 AI 智能助手', cond: (s) => s.aiCalls >= 1, xp: 20 },
  { id: 'first_firmware', icon: '🔥', name: '固件点火', desc: '分析第一个固件', cond: (s) => s.firmwareAnalyzed >= 1, xp: 30 },
  { id: 'first_animation', icon: '🎬', name: '效果导演', desc: '生成第一个板载效果动画', cond: (s) => s.animations >= 1, xp: 40 },
  { id: 'first_publish', icon: '🌸', name: '樱花上线', desc: '第一次发布到个人网站/手机端', cond: (s) => s.publishes >= 1, xp: 30 },
  { id: 'full_flow', icon: '🏆', name: '全流程通关', desc: '一键完成 选型→原理图→布局→布线→DRC→导出', cond: (s) => s.fullFlows >= 1, xp: 200 },
  { id: 'xp_1000', icon: '🌟', name: '千分达人', desc: '累计 1000 经验值', cond: (s) => s.xp >= 1000, xp: 0 },
];

export const LEVELS = [
  [0, '新手村萌新 🌱'], [100, '焊盘学徒 🔧'], [300, '走线达人 🛤️'], [700, '布局高手 📐'], [1500, 'PCB 宗师 🏆'], [3000, '硬件之神 ⚡'],
];

export class Hub extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(50);
    this.stats = { toolCalls: 0, partsSearched: 0, componentsPlaced: 0, wiresDrawn: 0, schDrcRuns: 0, schDrcPasses: 0, pcbMoves: 0, routesRun: 0, pcbDrcRuns: 0, pcbDrcPasses: 0, exports: 0, previews: 0, aiCalls: 0, firmwareAnalyzed: 0, animations: 0, publishes: 0, fullFlows: 0, errors: 0, xp: 0 };
    this.unlocked = new Set();
    this.history = [];
    this.maxHistory = 400;
    this.current = { transport: null, project: null, projectUuid: null, schematic: null, page: null, pageUuid: null, pcb: null, pcbUuid: null, health: null, lastImage: null, lastPreview: null, lastAnimation: null, firmware: null };
    this.artifacts = []; // {id,type,title,file,url,project,t}
    this.guidance = []; // 来自手机端的“指导”
    this.approvals = new Map(); // id -> {id,title,status,note,createdAt,decidedAt,type,data}
    this.startedAt = nowIso();
  }

  /** 记录一次统计并检查成就 */
  track(key, n = 1) {
    if (!(key in this.stats)) this.stats[key] = 0;
    this.stats[key] += n;
    if (key !== 'xp') this.stats.xp += n * (XP_PER[key] || 5);
    this.checkAchievements();
  }

  checkAchievements() {
    for (const a of ACHIEVEMENTS) {
      if (!this.unlocked.has(a.id) && a.cond(this.stats)) {
        this.unlocked.add(a.id);
        if (a.xp) this.stats.xp += a.xp;
        this.emit('achievement', a);
        this.log('achievement', `成就解锁：${a.icon} ${a.name}`, { id: a.id, desc: a.desc });
      }
    }
  }

  level() {
    let lv = LEVELS[0];
    for (const l of LEVELS) if (this.stats.xp >= l[0]) lv = l;
    const idx = LEVELS.indexOf(lv);
    const next = LEVELS[idx + 1];
    return { xp: this.stats.xp, level: idx + 1, title: lv[1], nextXp: next ? next[0] : null, progress: next ? Math.min(1, (this.stats.xp - lv[0]) / (next[0] - lv[0])) : 1 };
  }

  log(type, title, data = {}) {
    const ev = { t: nowIso(), type, title, data };
    this.history.push(ev);
    if (this.history.length > this.maxHistory) this.history.shift();
    this.emit('event', ev);
    return ev;
  }

  /** 手机端/控制台发来的指导 */
  pushGuidance(text, from = 'mobile') {
    const g = { id: uid(8), text: String(text || '').slice(0, 2000), from, t: nowIso(), consumed: false };
    this.guidance.push(g);
    if (this.guidance.length > 100) this.guidance.shift();
    this.log('guidance', `新指导：${g.text.slice(0, 60)}`, g);
    return g;
  }
  takeGuidance() {
    const g = this.guidance.find((x) => !x.consumed);
    if (g) g.consumed = true;
    return g || null;
  }

  /** 审批流：布局效果图 → 手机端批准 */
  requestApproval(type, title, data = {}) {
    const a = { id: uid(8), type, title, status: 'pending', note: '', createdAt: nowIso(), decidedAt: null, data };
    this.approvals.set(a.id, a);
    if (this.approvals.size > 50) this.approvals.delete(this.approvals.keys().next().value);
    this.log('approval.requested', `待审批：${title}`, { id: a.id, type });
    this.emit('approval', a);
    return a;
  }
  decideApproval(id, status, note = '') {
    const a = this.approvals.get(id);
    if (!a) return null;
    a.status = status; a.note = note; a.decidedAt = nowIso();
    this.log('approval.decided', `${status === 'approved' ? '✅ 已批准' : '❌ 已打回'}：${a.title}`, { id, note });
    this.emit('approval', a);
    return a;
  }
  waitApproval(id, timeoutMs = 0) {
    const a = this.approvals.get(id);
    if (!a) return Promise.resolve(null);
    if (a.status !== 'pending' || !(timeoutMs > 0)) return Promise.resolve(a); // timeoutMs=0 → 立即返回当前状态（避免永久挂起）
    return new Promise((resolve) => {
      const onDecide = (x) => { if (x.id === id) { cleanup(); resolve(x); } };
      const timer = setTimeout(() => { cleanup(); resolve(this.approvals.get(id)); }, timeoutMs);
      const cleanup = () => { this.off('approval', onDecide); clearTimeout(timer); };
      this.on('approval', onDecide);
    });
  }

  addArtifact(a) {
    const art = { id: uid(8), t: nowIso(), ...a };
    this.artifacts.unshift(art);
    if (this.artifacts.length > 200) this.artifacts.pop();
    this.emit('artifact', art);
    return art;
  }

  snapshot() {
    return { startedAt: this.startedAt, now: nowIso(), stats: { ...this.stats }, level: this.level(), achievements: ACHIEVEMENTS.map((a) => ({ ...a, unlocked: this.unlocked.has(a.id) })), current: { ...this.current }, recent: this.history.slice(-60).reverse(), artifacts: this.artifacts.slice(0, 60), guidance: this.guidance.slice(-20), approvals: [...this.approvals.values()].slice(-20) };
  }
}

const XP_PER = { toolCalls: 2, partsSearched: 2, componentsPlaced: 3, wiresDrawn: 1, schDrcPasses: 20, pcbMoves: 2, routesRun: 20, pcbDrcPasses: 30, exports: 10, previews: 10, aiCalls: 10, firmwareAnalyzed: 15, animations: 20, publishes: 15, fullFlows: 100 };

export const hub = new Hub();
