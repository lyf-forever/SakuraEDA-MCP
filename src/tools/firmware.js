// ⚡ 电小樱 · 固件工具：静态分析 → 板载效果清单 → 时间线动画（GIF / 分镜 / HTML）
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { tool, callTool, sharedState } from './registry.js';
import { analyzeFirmware } from '../core/firmware/analyze.js';
import { validateManifest, inferEffects, manifestTemplate, EFFECT_TYPES, PATTERNS } from '../core/firmware/effects.js';
import { renderAnimation } from '../core/firmware/animate.js';
import { inferFirmwareEffects } from '../core/ai/advisor.js';
import { publish } from '../core/publish.js';
import { artifactsDir } from '../core/util.js';

const MIL = 39.37;

/** 当前设计的板子/器件（供动画画底板） */
async function boardContext(ctx) {
  const out = { components: [], board: { wMm: 60, hMm: 40 } };
  const sc = await callTool(ctx, 'sch_get_components', { with_pins: false });
  if (sc.ok !== false && sc.components) out.components = sc.components.map((c) => ({ designator: c.designator, type: c.type, name: c.name, value: c.value, footprint: c.footprint }));
  const bi = await callTool(ctx, 'pcb_board_info', {});
  if (bi.ok !== false && bi.outline) out.board = { wMm: +(bi.outline.widthMil / MIL).toFixed(1), hMm: +(bi.outline.heightMil / MIL).toFixed(1) };
  else if (ctx.cfg.firmwareBoardMm) out.board = { wMm: ctx.cfg.firmwareBoardMm[0], hMm: ctx.cfg.firmwareBoardMm[1] };
  const pc = await callTool(ctx, 'pcb_get_components', { with_pads: false });
  if (pc.ok !== false && pc.components?.length) { const o = bi.outline; for (const c of pc.components) { const t = out.components.find((x) => x.designator === c.designator); if (t) { t.xMm = o ? +((c.x - o.xMin) / MIL).toFixed(2) : +(c.x / MIL).toFixed(2); t.yMm = o ? +((c.y - o.yMin) / MIL).toFixed(2) : +(c.y / MIL).toFixed(2); t.layer = c.layer; t.footprint = c.footprint || t.footprint; } } }
  return out;
}

tool('firmware_analyze', {
  title: '固件静态分析', group: 'firmware', readOnly: true,
  description: '⚡ 导入编译好的固件（ELF / Intel HEX / BIN / UF2），做纯静态分析：架构/段/符号/字符串、识别外设特征（LED/UART/I2C/PWM/BLE…）、提取 GPIO 引脚线索、猜测框架、读取内嵌效果清单（魔数 LYF_FX1:）。不运行、不刷写，全部本地完成。结果缓存供 firmware_effects_infer 使用。',
  schema: { file: z.string().describe('固件文件路径（.elf/.hex/.bin/.uf2）'), max_strings: z.number().optional().describe('返回多少条样例字符串（默认 40）') },
  async run(ctx, a) {
    if (!a.file) return { ok: false, error: '需要 file 参数（固件路径）', tip: '没有固件？firmware_effects_template 生成效果清单模板也能做动画' };
    const file = path.resolve(String(a.file).replace(/^file:\/\/\//, ''));
    if (!fs.existsSync(file)) return { ok: false, error: `文件不存在：${file}` };
    const buf = fs.readFileSync(file); if (buf.length > 64 * 1024 * 1024) return { ok: false, error: '文件超过 64MB，不太像固件' };
    const report = analyzeFirmware(buf, { fileName: path.basename(file) });
    if (!report.ok) return report;
    sharedState.firmware = report; ctx.hub.current.firmware = { fileName: report.fileName, format: report.format, arch: report.arch, features: report.features?.length, pins: report.pins?.length, sha256: report.sha256, summary: report.summary };
    ctx.hub.track('firmwareAnalyzed'); ctx.hub.log('firmware', `🔬 固件分析：${report.summary}`, { file: report.fileName, features: report.features?.map((f) => f.feature).slice(0, 12) });
    return { ok: true, fileName: report.fileName, size: report.size, sha256: report.sha256, format: report.format, arch: report.arch, bits: report.bits, sections: report.sections?.slice(0, 12), symbolCount: report.symbols?.length ?? report.symbolCount, stringsCount: report.strings?.count ?? report.stringsCount, stringsSample: (report.strings?.samples || report.strings?.list || []).slice(0, a.max_strings || 40), features: report.features, pins: report.pins?.slice(0, 20), frameworkGuess: report.frameworkGuess, mcuFamily: report.mcuFamily, effectsManifest: report.effectsManifest, warnings: report.warnings, summary: report.summary, next: 'firmware_effects_infer 生成板载效果清单 → firmware_effects_render 出动画' };
  },
});

tool('firmware_effects_infer', {
  title: '⚡推断板载效果', group: 'firmware', readOnly: true,
  description: '⚡ 根据（最近一次）固件分析报告 + 当前设计的器件，推断板子“跑起来会是什么样”：LED 闪烁/呼吸、RGB 循环、PWM、蜂鸣器、舵机、电机、屏幕文本、串口日志、传感器曲线、按键。返回可编辑的效果清单（lyf-fx/1）。ai=true 让模型结合固件特征做更细的推断（输出经 schema 校验）。',
  schema: { ai: z.boolean().optional().describe('AI 推断（需配置 AI；失败自动回退规则版）'), hints: z.any().optional().describe('人工提示，如 {"D1":"呼吸灯 2s","U2":"OLED 显示温度"}'), use_manifest: z.boolean().optional().describe('固件内嵌了效果清单时优先使用（默认 true）') },
  async run(ctx, a) {
    const report = sharedState.firmware || ctx.hub.current.firmware;
    if (!report?.features) return { ok: false, error: '先 firmware_analyze(file=...) 分析固件', tip: '没有固件？用 firmware_effects_template 生成清单模板手填，再 firmware_effects_render' };
    const bx = await boardContext(ctx);
    if (a.use_manifest !== false && report.effectsManifest?.ok) { const v = validateManifest(report.effectsManifest.manifest || report.effectsManifest); sharedState.manifest = { ...v, source: 'embedded' }; ctx.hub.log('firmware', '🎬 使用固件内嵌效果清单', { effects: v.manifest?.effects?.length }); return { ok: true, source: 'embedded', ...v, components: bx.components.length, tip: 'firmware_effects_render(manifest=…) 生成动画；要改就编辑 effects 数组' }; }
    const rules = inferEffects(report, { components: bx.components, hints: a.hints });
    let ai = null;
    if (a.ai && ctx.ai?.configured) { try { ctx.hub.track('aiCalls'); const r = await inferFirmwareEffects(ctx.ai, { report, components: bx.components, hints: a.hints }); if (r.ok && r.effects?.length) { ai = r; const v = validateManifest({ format: 'lyf-fx/1', title: r.title, summary: r.summary, loopMs: r.loopMs, effects: r.effects.map((e) => ({ ...e, confidence: undefined, reason: e.reason })) }); if (v.ok) { sharedState.manifest = { ...v, source: 'ai', reasons: r.effects }; return { ok: true, source: 'ai', ...v, ruleBased: rules.effects, components: bx.components.length, tip: 'firmware_effects_render 生成动画；不满意改 effects 再 render' }; } } } catch (e) { ai = { ok: false, error: e.message }; } }
    sharedState.manifest = { ...rules, source: 'rules' };
    ctx.hub.log('firmware', `✨ 推断 ${rules.effects.length} 个板载效果`, { types: [...new Set(rules.effects.map((e) => e.type))] });
    return { ...rules, source: 'rules', aiFallback: ai, components: bx.components, tip: rules.ok ? 'firmware_effects_render(manifest=…) 出 GIF/分镜/HTML 并发布到手机/网站' : '没推断出效果：用 firmware_effects_template 取模板手填，或 ai=true 再试' };
  },
});

tool('firmware_effects_validate', {
  title: '校验效果清单', group: 'firmware', readOnly: true,
  schema: { manifest: z.any().describe('效果清单 JSON（format lyf-fx/1）') },
  description: '校验/规范化效果清单（类型、pattern、周期、颜色），返回补全默认值后的 manifest 与错误/警告。',
  async run(ctx, a) {
    let m = a.manifest; if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return { ok: false, error: '清单不是合法 JSON' }; } }
    const v = validateManifest(m); if (v.ok) sharedState.manifest = { ...v, source: 'manual' };
    return { ...v, types: EFFECT_TYPES, patterns: PATTERNS, tip: v.ok ? 'firmware_effects_render(manifest=…) 生成动画' : '按 errors 修正后重试' };
  },
});

tool('firmware_effects_template', {
  title: '效果清单模板', group: 'firmware', readOnly: true,
  description: '生成效果清单模板（用当前设计里的位号自动填充 LED/屏幕/蜂鸣器/按键等），照着改就能做出自己的“预期效果”。',
  schema: { designators: z.array(z.string()).optional().describe('只包含这些位号') },
  async run(ctx, a) {
    const bx = await boardContext(ctx); const t = manifestTemplate(); const effects = [];
    const pick = (re) => bx.components.filter((c) => re.test(c.designator) && (!a.designators || a.designators.includes(c.designator)));
    for (const c of pick(/^D(?!\D)/).slice(0, 3)) effects.push({ id: c.designator.toLowerCase(), type: 'led', designator: c.designator, pattern: effects.length ? 'breathe' : 'blink', periodMs: 1000 + effects.length * 500, color: ['#ff3b3b', '#3bff8f', '#4da3ff'][effects.length % 3] });
    for (const c of pick(/^(U|LCD|DS|OLED)/).filter((x) => /oled|lcd|display|seg|tft/i.test(x.name || x.value || x.footprint || '')).slice(0, 1)) effects.push({ id: 'display', type: 'display', designator: c.designator, pattern: 'lines', periodMs: 1500, text: ['Hello Lyf', 'SakuraEDA', 'v1.0'] });
    for (const c of pick(/^(BZ|LS|SP)/).slice(0, 1)) effects.push({ id: 'buzzer', type: 'buzzer', designator: c.designator, pattern: 'beep', periodMs: 2000, freq: 2731 });
    for (const c of pick(/^(SW|K|BTN)/).slice(0, 2)) effects.push({ id: c.designator.toLowerCase(), type: 'button', designator: c.designator, pattern: 'press', periodMs: 3000 });
    if (!effects.length) effects.push(...t.effects.slice(0, 2));
    const m = { format: 'lyf-fx/1', board: ctx.hub.current.project || t.board, title: `${ctx.hub.current.project || '板子'} 预期效果`, effects: [...effects, { id: 'log', type: 'uart', pattern: 'lines', periodMs: 900, text: ['[BOOT] init', '[OK] ready', '[LOOP] running'] }] };
    const v = validateManifest(m);
    return { ok: true, manifest: v.manifest || m, effectsSchema: { types: EFFECT_TYPES, patterns: PATTERNS, fields: 'id,type,designator,pin,pattern,periodMs,color,text,min,max,minDeg,maxDeg,freq,duty,holdMs,unit' }, examples: t.effects, tip: '改好后 firmware_effects_render(manifest=…)' };
  },
});

tool('firmware_effects_render', {
  title: '🎬生成效果动画', group: 'firmware',
  description: '🎬 按效果清单渲染“板子跑起来的样子”：GIF 动图 + 12 格分镜 PNG + 自包含 HTML（手机可看）+ 首帧 PNG；可发布到控制台/手机端/个人网站（并触发推送）。manifest 省略时用最近一次推断/校验的清单。返回分镜图。',
  schema: { manifest: z.any().optional(), fps: z.number().optional().describe('帧率，默认 8'), title: z.string().optional(), publish: z.boolean().optional().describe('发布到网站/手机/控制台（默认 true）'), notify: z.boolean().optional().describe('触发 webhook 推送（默认 true）'), use_board: z.boolean().optional().describe('按当前 PCB 器件位置画底板（默认 true）') },
  async run(ctx, a) {
    let manifest = a.manifest ? (typeof a.manifest === 'string' ? JSON.parse(a.manifest) : a.manifest) : sharedState.manifest?.manifest;
    if (a.manifest) { const v = validateManifest(manifest); if (!v.ok) return { ok: false, ...v }; manifest = v.manifest; }
    if (!manifest?.effects?.length) return { ok: false, error: '没有效果清单：先 firmware_effects_infer / firmware_effects_template，或传 manifest', template: manifestTemplate() };
    const bx = a.use_board === false ? { components: [], board: { wMm: 60, hMm: 40 } } : await boardContext(ctx);
    const title = a.title || manifest.title || `${ctx.hub.current.project || '板子'} 板载效果预估`;
    let r; try { r = renderAnimation({ manifest, components: bx.components, board: bx.board, fps: a.fps || 8, title, subtitle: `${ctx.hub.current.project || ''} · lyf-fx/1 · ${manifest.effects.length} effects` }); } catch (e) { return { ok: false, error: '渲染失败：' + e.message }; }
    const dir = artifactsDir(ctx.cfg.dataDir, ctx.hub.current.project || 'default'); fs.mkdirSync(dir, { recursive: true });
    const base = `firmware_fx_${Date.now()}`; const gif = path.join(dir, base + '.gif'), sb = path.join(dir, base + '_storyboard.png'), html = path.join(dir, base + '.html');
    fs.writeFileSync(gif, r.gif); fs.writeFileSync(sb, r.storyboard); fs.writeFileSync(html, r.html); const first = path.join(dir, base + '_frame0.png'); fs.writeFileSync(first, r.framesPng[0]);
    sharedState.manifest = { ...(sharedState.manifest || {}), manifest: r.manifest, rendered: { gif, storyboard: sb, html } };
    ctx.hub.track('animations'); ctx.hub.current.lastAnimation = { title, gif, storyboard: sb };
    let pub = null;
    if (a.publish !== false) pub = publish(ctx, { project: ctx.hub.current.project || 'default', type: 'firmware-animation', title, summary: manifest.summary || `${manifest.effects.length} 个效果：${[...new Set(manifest.effects.map((e) => e.type))].join(' / ')} · 循环 ${r.loopMs}ms`, files: [{ name: 'effects.gif', buffer: r.gif, mime: 'image/gif' }, { name: 'storyboard.png', buffer: r.storyboard, mime: 'image/png' }, { name: 'effects.html', buffer: Buffer.from(r.html), mime: 'text/html' }, { name: 'manifest.json', string: JSON.stringify(r.manifest, null, 1), mime: 'application/json' }], meta: { effects: manifest.effects.map((e) => ({ id: e.id, type: e.type, designator: e.designator, pattern: e.pattern })), loopMs: r.loopMs, frames: r.frameCount }, notify: a.notify !== false, pushText: `${manifest.effects.length} 个效果 · ${[...new Set(manifest.effects.map((e) => e.type))].join('/')}` });
    ctx.hub.log('firmware', `🎬 效果动画：${r.frameCount} 帧 / ${(r.gif.length / 1024).toFixed(0)}KB`, { effects: manifest.effects.length });
    return { ok: true, title, effects: manifest.effects.length, types: [...new Set(manifest.effects.map((e) => e.type))], frameCount: r.frameCount, loopMs: r.loopMs, gif: gif.replace(/\\/g, '/'), storyboard: sb.replace(/\\/g, '/'), html: html.replace(/\\/g, '/'), gifSize: r.gif.length, image: r.storyboard.toString('base64'), imageContent: true, published: pub ? { site: pub.urls, artifactId: pub.artifactId, localUrl: pub.localPreview } : null, manifest: r.manifest, tip: pub ? '手机端/网站已同步；想改效果：编辑 manifest 再 render，或 firmware_effects_infer(hints=…)' : '想发布：publish=true' };
  },
});
