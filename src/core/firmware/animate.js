// ⚡ 电小樱 · 板载效果动画：把“效果清单 + PCB 器件位置”渲染成 GIF / 分镜 PNG / 可交互 HTML
import { Raster } from './render/raster.js';
import { encodeGif } from './render/gif.js';
import { evalEffect, hexToRgb, hsl, TIMELINE_SOURCE } from './effects.js';

const W = 1000, H = 620;
const PANEL_X = 700;
const LED_COLORS = { red: '#ff3b3b', green: '#39ff8e', blue: '#4aa8ff', yellow: '#ffd23f', white: '#ffffff', blue_led: '#4aa8ff' };

/** 画板子底图（不含动态效果），可缓存 */
export function drawBoardBase(components, board, { title = '板载效果预估', subtitle = '' } = {}) {
  const r = new Raster(W, H, '#140a1e');
  r.text(28, 22, 'SAKURA EDA', '#ff8fb8', 1); r.text(28, 36, 'FIRMWARE EFFECT PREVIEW', '#ffffff', 2);
  r.text(28, 58, subtitle || `${title}`, '#c4b5fd', 1);
  const bw = board?.wMm || 60, bh = board?.hMm || 40; const s = Math.min((PANEL_X - 80) / bw, (H - 140) / bh);
  const ox = 28 + ((PANEL_X - 28) - bw * s) / 2, oy = 90 + ((H - 120) - bh * s) / 2;
  const X = (x) => Math.round(ox + x * s), Y = (y) => Math.round(oy + (bh - y) * s);
  r.roundRect(X(0) - 6, Y(bh) - 6, bw * s + 12, bh * s + 12, 10, '#3b1d4f');
  r.fill(X(0), Y(bh), bw * s, bh * s, '#0b3d2e'); r.rect(X(0), Y(bh), bw * s, bh * s, '#fde68a', 1);
  for (let gx = 5; gx < bw; gx += 5) for (let gy = 0; gy < bh * s; gy += 8) r.set(X(gx), Y(bh) + gy, [255, 255, 255, 16]);
  for (let gy = 5; gy < bh; gy += 5) for (let gx = 0; gx < bw * s; gx += 8) r.set(X(0) + gx, Y(gy), [255, 255, 255, 16]);
  for (const c of components || []) {
    const w = (c.wMm || 2) * s, h = (c.hMm || 1) * s; const cx = X(c.xMm ?? 0), cy = Y(c.yMm ?? 0);
    const des = String(c.designator || '?'); const isLed = /^(LED|D)\d*/.test(des) && /led/i.test(c.type || c.footprint || des) || /^(LED)\d/i.test(des);
    const col = /^(U|IC)/.test(des) ? '#a78bfa' : /^(J|P|CN)/.test(des) ? '#f472b6' : /^(Y|X)/.test(des) ? '#fde68a' : /^(SW|K)/.test(des) ? '#86efac' : isLed ? '#7f1d1d' : /^(H|MH)/.test(des) ? '#6b7280' : '#93c5fd';
    if (/^(H|MH|MP)/.test(des)) { r.circle(cx, cy, Math.max(3, w / 2), '#d1d5db'); r.circle(cx, cy, Math.max(2, w / 3), '#140a1e'); continue; }
    r.roundRect(cx - w / 2, cy - h / 2, w, h, Math.min(3, h / 3), col); r.rect(cx - w / 2, cy - h / 2, w, h, '#ffffff', 1);
    if (w > 16 && h > 8) r.text(cx, cy, des, '#0f172a', 1, 'cc'); else r.text(cx, cy - h / 2 - 2, des, '#ffffff', 1, 'cb');
  }
  r.text(28, H - 20, 'ESTIMATED FROM FIRMWARE (STATIC ANALYSIS) - NOT A REAL-TIME SIMULATION', '#6b7280', 1);
  return { r, X, Y, s, bh };
}

/** 组件位置索引 */
const posIndex = (components) => { const m = new Map(); for (const c of components || []) m.set(String(c.designator || '').toUpperCase(), c); return m; };

/** 在 base 上绘制时刻 t 的所有效果 */
export function drawFrame(base, manifest, components, t) {
  const r = new Raster(W, H); r.data.set(base.r.data);
  const pos = posIndex(components);
  let panelY = 96; const panelW = W - PANEL_X - 28;
  for (const e of manifest.effects) {
    const st = evalEffect(e, t);
    const at = e.designator && pos.get(e.designator) ? pos.get(e.designator) : null;
    const px = at ? base.X(at.xMm) : null, py = at ? base.Y(at.yMm) : null;
    const tag = `${e.designator || e.pin || e.id}`;
    if (e.type === 'led' || e.type === 'rgb') {
      const color = e.type === 'rgb' ? (st.color || '#ffffff') : (e.color || '#ff3b3b'); const level = e.type === 'rgb' ? (st.color && st.color !== '#1a1024' ? 1 : 0.15) : st.level ?? 0;
      if (px !== null) { if (level > 0.02) r.glow(px, py, 26, color, Math.min(1, 0.4 + level * 0.6)); r.circle(px, py, 4, level > 0.5 ? '#ffffff' : [20, 10, 30]); }
      r.text(PANEL_X, panelY, `${tag} LED`, '#e5e7eb', 1); r.circle(PANEL_X + 70, panelY + 3, 6, level > 0.5 ? '#ffffff' : [60, 30, 50]); if (level > 0.02) r.glow(PANEL_X + 70, panelY + 3, 16, color, level); r.text(PANEL_X + 84, panelY, `${e.pattern} ${Math.round(level * 100)}%`, '#9ca3af', 1); panelY += 22;
    } else if (e.type === 'pwm') {
      if (px !== null) r.glow(px, py, 22, '#fb923c', st.duty);
      r.text(PANEL_X, panelY, `${tag} PWM`, '#e5e7eb', 1); r.rect(PANEL_X + 70, panelY - 2, panelW - 80, 9, '#4c1d95'); r.fill(PANEL_X + 70, panelY - 2, (panelW - 80) * st.duty, 9, '#fb923c'); r.text(PANEL_X + 70, panelY + 10, `${Math.round(st.duty * 100)}%`, '#9ca3af', 1); panelY += 30;
    } else if (e.type === 'buzzer') {
      if (px !== null && st.on) { r.glow(px, py, 24, '#fde68a', 0.8); r.circle(px, py, 8 + ((t / 60) % 3) * 4, [253, 230, 138, 120], false, 2); }
      r.text(PANEL_X, panelY, `${tag} BUZZER`, '#e5e7eb', 1); r.text(PANEL_X + 120, panelY, st.on ? `BEEP ${Math.round(st.freq)}Hz` : '---', st.on ? '#fde68a' : '#4b5563', 1); panelY += 22;
    } else if (e.type === 'servo') {
      const cx = PANEL_X + panelW / 2, cy = panelY + 42; r.circle(cx, cy, 34, '#2b1b2e'); r.circle(cx, cy, 34, '#a78bfa', false, 2); const ang = Math.PI * (1 + st.angle / 180);
      r.line(cx, cy, cx + Math.cos(ang) * 30, cy + Math.sin(ang) * 30, '#ff8fb8', 3); r.circle(cx, cy, 4, '#ffffff'); r.text(PANEL_X, panelY, `${tag} SERVO ${Math.round(st.angle)}deg`, '#e5e7eb', 1); panelY += 90;
    } else if (e.type === 'motor') {
      if (px !== null) { r.circle(px, py, 10, '#2b1b2e'); for (let k = 0; k < 3; k++) { const a = ((st.angle || 0) * Math.PI) / 180 + (k * Math.PI * 2) / 3; r.line(px, py, px + Math.cos(a) * 9, py + Math.sin(a) * 9, '#fb923c', 2); } }
      r.text(PANEL_X, panelY, `${tag} MOTOR`, '#e5e7eb', 1); const cx = PANEL_X + panelW - 20, cy = panelY + 3; for (let k = 0; k < 3; k++) { const a = ((st.angle || 0) * Math.PI) / 180 + (k * Math.PI * 2) / 3; r.line(cx, cy, cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, '#fb923c', 2); } r.text(PANEL_X + 120, panelY, `${Math.round((st.speed || 0) * 100)}%`, '#9ca3af', 1); panelY += 26;
    } else if (e.type === 'button') {
      if (px !== null) { r.circle(px, py, 9, st.pressed ? '#86efac' : '#1f2937'); r.circle(px, py, 9, '#86efac', false, 2); }
      r.text(PANEL_X, panelY, `${tag} BUTTON`, '#e5e7eb', 1); r.text(PANEL_X + 120, panelY, st.pressed ? 'PRESSED' : 'idle', st.pressed ? '#86efac' : '#4b5563', 1); panelY += 22;
    } else if (e.type === 'display') {
      const lines = st.lines || []; const dw = Math.min(panelW - 10, 150), dh = Math.round(dw / 2); const dx = PANEL_X + (panelW - dw) / 2, dy = panelY + 4;
      r.fill(dx - 4, dy - 4, dw + 8, dh + 8, '#1f2937'); r.rect(dx - 4, dy - 4, dw + 8, dh + 8, '#374151', 1); r.fill(dx, dy, dw, dh, '#052e16');
      lines.slice(0, 6).forEach((l, i) => r.text(dx + 6, dy + 6 + i * 11, String(l).slice(0, 22), '#39ff8e', 1));
      r.text(PANEL_X, dy + dh + 10, `${tag} DISPLAY (${e.pattern})`, '#e5e7eb', 1); panelY = dy + dh + 26;
    } else if (e.type === 'uart') {
      const lines = (e.history || st.lines || []).slice(-6); r.fill(PANEL_X, panelY, panelW, 9 + lines.length * 11, '#0f172a'); r.rect(PANEL_X, panelY, panelW, 9 + lines.length * 11, '#475569', 1);
      lines.forEach((l, i) => r.text(PANEL_X + 5, panelY + 5 + i * 11, `> ${String(l).slice(0, 30)}`, '#7dd3fc', 1));
      r.text(PANEL_X, panelY + 14 + lines.length * 11, `${tag} UART`, '#e5e7eb', 1); panelY += 30 + lines.length * 11;
    } else if (e.type === 'sensor') {
      const v = st.value ?? 0; const a = e.min ?? 0, b = e.max ?? 100; const k = (v - a) / Math.max(1e-9, b - a);
      r.text(PANEL_X, panelY, `${tag} SENSOR`, '#e5e7eb', 1); r.rect(PANEL_X, panelY + 12, panelW, 12, '#4c1d95'); r.fill(PANEL_X, panelY + 12, panelW * Math.min(1, Math.max(0, k)), 12, '#22d3ee'); r.text(PANEL_X + panelW - 60, panelY, `${v.toFixed(1)}${e.unit || ''}`, '#22d3ee', 1); panelY += 34;
    }
  }
  r.text(PANEL_X, H - 30, `t = ${(t / 1000).toFixed(2)} s / ${(manifest.loopMs / 1000).toFixed(1)} s loop`, '#6b7280', 1);
  return r;
}

/**
 * 渲染动画产物
 * @returns {gif: Buffer, storyboard: Buffer, html: string, framesPng: Buffer[], manifest, files}
 */
export function renderAnimation({ manifest, components = [], board = { wMm: 60, hMm: 40 }, fps = 8, title = '板载效果预估', subtitle = '' }) {
  const base = drawBoardBase(components, board, { title, subtitle });
  const loopMs = Math.max(manifest.loopMs || 2000, 1000); const n = Math.max(8, Math.min(60, Math.round((loopMs / 1000) * fps)));
  const frames = []; const framesPng = []; const delay = Math.round(loopMs / n);
  // uart 使用累积历史
  const uartEffects = manifest.effects.filter((e) => e.type === 'uart');
  for (let i = 0; i < n; i++) {
    const t = (i * loopMs) / n;
    for (const e of uartEffects) { const shown = Math.floor(t / (e.periodMs / Math.max(1, (e.text || []).length))) + 1; e.history = (e.text || []).slice(0, Math.min(shown, (e.text || []).length)); }
    const r = drawFrame(base, manifest, components, t);
    frames.push({ rgb: r.toRgb(), delayMs: delay }); if (i % Math.max(1, Math.round(n / 12)) === 0 && framesPng.length < 12) framesPng.push(r.toPng());
  }
  const gif = encodeGif(W, H, frames, { loop: 0 });
  // 分镜：12 格缩略
  const cols = 4, rows = 3, tw = 320, th = Math.round((H / W) * tw); const sb = new Raster(cols * tw + (cols + 1) * 10, rows * th + (rows + 1) * 10 + 40, '#140a1e');
  sb.text(14, 12, 'STORYBOARD', '#ff8fb8', 2); sb.text(14, 30, `loop ${loopMs}ms · ${n} frames · ${manifest.effects.length} effects`, '#9ca3af', 1);
  framesPng.slice(0, cols * rows).forEach((buf, i) => { const thumb = new Raster(tw, th); const src = frames[Math.min(frames.length - 1, i * Math.max(1, Math.round(n / 12)))]; const srcW = W, srcH = H; for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const si = ((Math.floor((y * srcH) / th)) * srcW + Math.floor((x * srcW) / tw)) * 3; thumb.set(x, y, [src.rgb[si], src.rgb[si + 1], src.rgb[si + 2]]); } sb.blit(thumb, 10 + (i % cols) * (tw + 10), 50 + Math.floor(i / cols) * (th + 10)); });
  const html = buildHtml({ manifest, components, board, title, subtitle });
  return { gif, storyboard: sb.toPng(), html, framesPng, manifest, frameCount: n, loopMs, base: base.r.toPng() };
}

/** 自包含 HTML：优先用 canvas 实时渲染（复用同一份 evalEffect 源码），不支持时回退 GIF */
function buildHtml({ manifest, components, board, title, subtitle, gifB64 }) {
  const data = JSON.stringify({ manifest, components, board }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#140a1e;color:#e5e7eb;font-family:ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif}canvas{width:100%;max-width:1000px;display:block;margin:0 auto}h1{font-size:18px;margin:14px 16px 4px;color:#ffb7c5}p{margin:0 16px 10px;color:#9ca3af;font-size:12px}</style></head>
<body><h1>🌸⚡ ${esc(title)}</h1><p>${esc(subtitle)} · 固件静态推断的板载效果预估，非实时仿真</p><canvas id="c" width="${W}" height="${H}"></canvas>
<script>${TIMELINE_SOURCE}
const D=${data};const c=document.getElementById('c'),ctx=c.getContext('2d');
function rr(x,y,w,h,r,fill,stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke()}}
function glow(x,y,r,color,a){const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color+'ff');g.addColorStop(1,color+'00');ctx.globalAlpha=a;ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);ctx.globalAlpha=1}
function hexA(h){h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');return h}
function board(){const b=D.board||{wMm:60,hMm:40};const bw=b.wMm,bh=b.hMm;const s=Math.min((${PANEL_X}-80)/bw,(${H}-140)/bh);const ox=28+((${PANEL_X}-28)-bw*s)/2,oy=90+((${H}-120)-bh*s)/2;const X=x=>ox+x*s,Y=y=>oy+(bh-y)*s;rr(X(0)-6,Y(bh)-6,bw*s+12,bh*s+12,10,'#3b1d4f');rr(X(0),Y(bh),bw*s,bh*s,0,'#0b3d2e','#fde68a');return{X,Y,s}}
const B=board();const pos=new Map((D.components||[]).map(c=>[String(c.designator||'').toUpperCase(),c]));
function frame(t){ctx.fillStyle='#140a1e';ctx.fillRect(0,0,${W},${H});ctx.fillStyle='#ff8fb8';ctx.font='10px monospace';ctx.fillText('SAKURA EDA',28,22);ctx.fillStyle='#fff';ctx.font='20px monospace';ctx.fillText('FIRMWARE EFFECT PREVIEW',28,38);ctx.fillStyle='#c4b5fd';ctx.font='10px monospace';ctx.fillText(D.manifest.title||'',28,58);
for(const c of D.components||[]){const w=(c.wMm||2)*B.s,h=(c.hMm||1)*B.s,cx=B.X(c.xMm??0),cy=B.Y(c.yMm??0),d=String(c.designator||'?');if(/^(H|MH|MP)/.test(d)){ctx.fillStyle='#d1d5db';ctx.beginPath();ctx.arc(cx,cy,Math.max(3,w/2),0,7);ctx.fill();ctx.fillStyle='#140a1e';ctx.beginPath();ctx.arc(cx,cy,Math.max(2,w/3),0,7);ctx.fill();continue}const col=/^(U|IC)/.test(d)?'#a78bfa':/^(J|P|CN)/.test(d)?'#f472b6':/^(Y|X)/.test(d)?'#fde68a':/^(SW|K)/.test(d)?'#86efac':/^(LED)/.test(d)?'#7f1d1d':'#93c5fd';rr(cx-w/2,cy-h/2,w,h,Math.min(3,h/3),col,'#fff');ctx.fillStyle=w>16&&h>8?'#0f172a':'#fff';ctx.font='8px monospace';ctx.textAlign='center';ctx.fillText(d,cx,w>16&&h>8?cy+3:cy-h/2-3);ctx.textAlign='left'}
let py=96;const PW=${W}-${PANEL_X}-28;const lab=(s,y,col)=>{ctx.fillStyle=col||'#e5e7eb';ctx.font='9px monospace';ctx.fillText(s,${PANEL_X},y)};
for(const e of D.manifest.effects){const st=evalEffect(e,t),at=e.designator&&pos.get(e.designator),px=at?B.X(at.xMm):null,pyy=at?B.Y(at.yMm):null,tag=e.designator||e.pin||e.id;
if(e.type==='led'||e.type==='rgb'){const color=e.type==='rgb'?(st.color||'#fff'):(e.color||'#ff3b3b');const lv=e.type==='rgb'?(st.color!=='#1a1024'?1:0.15):(st.level||0);if(px!==null&&lv>0.02)glow(px,pyy,26,hexA(color),Math.min(1,0.4+lv*0.6));lab(tag+' LED',py);ctx.fillStyle=lv>0.5?'#fff':'#3c122a';ctx.beginPath();ctx.arc(${PANEL_X}+70,py+3,6,0,7);ctx.fill();if(lv>0.02)glow(${PANEL_X}+70,py+3,16,hexA(color),lv);lab(e.pattern+' '+Math.round(lv*100)+'%',py+12,'#9ca3af');py+=24}
else if(e.type==='pwm'){if(px!==null)glow(px,pyy,22,'fb923c',st.duty);lab(tag+' PWM',py);ctx.fillStyle='#4c1d95';ctx.fillRect(${PANEL_X}+70,py-2,PW-80,9);ctx.fillStyle='#fb923c';ctx.fillRect(${PANEL_X}+70,py-2,(PW-80)*st.duty,9);lab(Math.round(st.duty*100)+'%',py+12,'#9ca3af');py+=30}
else if(e.type==='buzzer'){if(px!==null&&st.on){glow(px,pyy,24,'fde68a',0.8)}lab(tag+' BUZZER',py);lab(st.on?('BEEP '+Math.round(st.freq)+'Hz'):'---',py+12,st.on?'#fde68a':'#4b5563');py+=28}
else if(e.type==='servo'){const cx=${PANEL_X}+PW/2,cy=py+42;ctx.strokeStyle='#a78bfa';ctx.beginPath();ctx.arc(cx,cy,34,0,7);ctx.stroke();const a=Math.PI*(1+st.angle/180);ctx.strokeStyle='#ff8fb8';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+Math.cos(a)*30,cy+Math.sin(a)*30);ctx.stroke();ctx.lineWidth=1;lab(tag+' SERVO '+Math.round(st.angle)+'deg',py);py+=90}
else if(e.type==='motor'){lab(tag+' MOTOR '+Math.round((st.speed||0)*100)+'%',py);py+=22}
else if(e.type==='button'){if(px!==null){ctx.fillStyle=st.pressed?'#86efac':'#1f2937';ctx.beginPath();ctx.arc(px,pyy,9,0,7);ctx.fill()}lab(tag+' BUTTON',py);lab(st.pressed?'PRESSED':'idle',py+12,st.pressed?'#86efac':'#4b5563');py+=26}
else if(e.type==='display'){const ls=st.lines||[];const dw=Math.min(PW-10,150),dh=Math.round(dw/2),dx=${PANEL_X}+(PW-dw)/2,dy=py+4;rr(dx-4,dy-4,dw+8,dh+8,0,'#1f2937','#374151');rr(dx,dy,dw,dh,0,'#052e16');ctx.fillStyle='#39ff8e';ls.slice(0,6).forEach((l,i)=>ctx.fillText(String(l).slice(0,22),dx+6,dy+10+i*11));lab(tag+' DISPLAY',dy+dh+12);py=dy+dh+28}
else if(e.type==='uart'){const ls=(st.lines||[]).slice(-6);ctx.fillStyle='#0f172a';ctx.fillRect(${PANEL_X},py,PW,9+ls.length*11);ctx.strokeStyle='#475569';ctx.strokeRect(${PANEL_X},py,PW,9+ls.length*11);ctx.fillStyle='#7dd3fc';ls.forEach((l,i)=>ctx.fillText('> '+String(l).slice(0,30),${PANEL_X}+5,py+11+i*11));lab(tag+' UART',py+20+ls.length*11);py+=34+ls.length*11}
else if(e.type==='sensor'){const v=st.value||0,a=e.min??0,b=e.max??100,k=(v-a)/Math.max(1e-9,b-a);lab(tag+' SENSOR',py);ctx.fillStyle='#4c1d95';ctx.fillRect(${PANEL_X},py+12,PW,12);ctx.fillStyle='#22d3ee';ctx.fillRect(${PANEL_X},py+12,PW*Math.min(1,Math.max(0,k)),12);lab(v.toFixed(1)+(e.unit||''),py+12,'#22d3ee');py+=36}}
ctx.fillStyle='#6b7280';ctx.font='9px monospace';ctx.fillText('t = '+(t/1000).toFixed(2)+' s / '+(D.manifest.loopMs/1000).toFixed(1)+' s loop',${PANEL_X},${H}-30)}
const t0=performance.now();(function tick(){frame((performance.now()-t0)%(D.manifest.loopMs));requestAnimationFrame(tick)})();
</script><noscript><p style='padding:16px'>需要启用 JavaScript 才能播放动画；GIF 版本见同目录 fx.gif</p></noscript></body></html>`;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
