// 核心引擎测试：布局规划 / 健康评分 / 规则评审 / 固件分析→效果→动画
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planLayout, estimateFootprint } from '../src/core/layout/planner.js';
import { renderPlanPng, renderPlanSvg } from '../src/core/layout/preview.js';
import { designHealth, analyzePcbLayout, withSizes } from '../src/core/health.js';
import { ruleReview, fabCheck } from '../src/core/review.js';
import { analyzeFirmware } from '../src/core/firmware/analyze.js';
import { validateManifest, inferEffects, evalEffect } from '../src/core/firmware/effects.js';
import { renderAnimation } from '../src/core/firmware/animate.js';
import { expandBlock, getBlock } from '../src/core/knowledge/blocks.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'esp32c3-mini.json'), 'utf8'));

test('封装尺寸估算：已知封装优先、pads 不小于本体', () => {
  assert.deepEqual([estimateFootprint('SOT-223').wMm, estimateFootprint('SOT-223').hMm], [6.5, 3.5]);
  assert.equal(estimateFootprint('ESP32-C3-WROOM-02').wMm, 18);
  const byPads = estimateFootprint('SOP-16', [{ x: 0, y: 0, pad: { width: 24, height: 60 } }, { x: 400, y: 0, pad: { width: 24, height: 60 } }]);
  assert.ok(byPads.wMm >= 10 && byPads.hMm >= 4, JSON.stringify(byPads));
});

test('布局规划：零重叠、全部在板内、安装孔在板角、连接器靠边', () => {
  const plan = planLayout({ components: spec.components, nets: spec.nets, board: { wMm: 55, hMm: 32, marginMm: 2 }, constraints: spec.constraints, seed: 7 });
  assert.ok(plan.placements.length === spec.components.length);
  assert.equal(plan.metrics.overlaps, 0); assert.equal(plan.metrics.outside, 0);
  assert.ok(plan.metrics.hpwlMm > 0 && plan.metrics.utilization > 0.2);
  for (const d of ['H1', 'H2']) { const p = plan.placements.find((x) => x.designator === d); assert.ok(p && p.reason, d + ' 应有摆放理由'); assert.ok(p.xMm < 10 || p.xMm > 45, d + ' 应在板角'); }
  const j1 = plan.placements.find((x) => x.designator === 'J1'); assert.ok(j1.xMm < 12, 'USB 连接器应靠左边：x=' + j1.xMm);
  for (const p of plan.placements) assert.ok(p.reason && p.reason.length > 3, p.designator + ' 缺少理由');
});

test('布局效果图：PNG/SVG 可渲染', () => {
  const plan = planLayout({ components: spec.components, nets: spec.nets, board: { wMm: 55, hMm: 32, marginMm: 2 }, constraints: spec.constraints, seed: 7 });
  plan._netPins = new Map(spec.nets.map((n) => [n.name, n.pins])); plan.constraints = spec.constraints;
  const png = renderPlanPng(plan, { subtitle: 'test' }); assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.ok(png.length > 5000);
  const svg = renderPlanSvg(plan, { title: 't' }); assert.match(svg, /<svg/); assert.match(svg, /J1/);
});

test('健康评分 + 规则评审 + 投产检查：对完整设计给高分，对空设计给低分', () => {
  const good = { components: spec.components.map((c) => ({ designator: c.designator, type: c.type, mpn: c.value, footprint: c.footprint, pins: [] })), nets: spec.nets.map((n) => ({ name: n.name, pins: n.pins })), schDrc: { passed: true, count: 0, errors: [] }, pcb: { components: withSizes(spec.components.map((c) => ({ designator: c.designator, x: 500, y: 500, footprint: c.footprint }))), outline: { widthMil: 55 * 39.37, heightMil: 32 * 39.37, xMin: 0, yMin: 0, xMax: 55 * 39.37, yMax: 32 * 39.37 }, overlaps: 0, outside: 0, tracks: { lines: 120, vias: 6 }, vias: 6, unrouted: 0, drc: { count: 0 }, minTraceMil: 6, layers: 2, hasGndPour: true, silkText: 2 } };
  const h = designHealth(good); assert.ok(h.score >= 70, 'score=' + h.score + ' ' + h.summary); assert.ok(['S', 'A', 'B'].includes(h.grade));
  const rules = ruleReview(good); assert.equal(rules.fails.length, 0, JSON.stringify(rules.fails.map((f) => f.id)));
  const fab = fabCheck(good); assert.ok(fab.checks.some((c) => c.ok === true));
  const empty = designHealth({}); assert.ok(empty.score < 25 && empty.grade === 'D' || empty.grade === 'C');
});

test('analyzePcbLayout 能发现重叠与出界', () => {
  const comps = withSizes([{ designator: 'R1', x: 0, y: 0, footprint: '0603' }, { designator: 'R2', x: 0, y: 0, footprint: '0603' }, { designator: 'R3', x: 5000, y: 5000, footprint: '0603' }]);
  const r = analyzePcbLayout(comps, { xMin: 0, yMin: 0, xMax: 1000, yMax: 1000 }); assert.ok(r.overlaps >= 1 && r.outside >= 1);
});

test('电路积木：展开后器件有 C 编号与连线', () => {
  const blk = getBlock('led_indicator'); assert.ok(blk);
  const ex = expandBlock(blk, { vcc: '3V3', r1: '1k' }); assert.ok(ex.parts.length >= 2 && ex.nets.length >= 1); assert.ok(ex.parts.every((p) => p.lcsc || p.name));
});

test('固件：分析演示固件 → 推断效果 → 校验清单 → 渲染动画', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'examples', 'firmware-demo.bin'));
  const report = analyzeFirmware(buf, { fileName: 'firmware-demo.bin' }); assert.equal(report.ok, true); assert.ok(report.features.length > 0, '应识别出外设特征'); assert.ok(report.summary);
  const inf = inferEffects(report, { components: [{ designator: 'D1', type: 'led' }, { designator: 'U2', type: 'display' }] });
  assert.ok(inf.effects.length > 0, JSON.stringify(inf));
  const v = validateManifest(inf.manifest); assert.equal(v.ok, true, JSON.stringify(v.errors));
  const s = evalEffect(inf.manifest.effects[0], 1234); assert.ok(s && typeof s === 'object');
  const anim = renderAnimation({ manifest: v.manifest, components: [{ designator: 'D1', type: 'led', xMm: 10, yMm: 10 }], board: { wMm: 55, hMm: 32 }, fps: 6 });
  assert.equal(anim.gif.subarray(0, 6).toString(), 'GIF89a'); assert.ok(anim.frameCount >= 8); assert.ok(anim.storyboard.length > 1000); assert.match(anim.html, /<canvas/);
});
