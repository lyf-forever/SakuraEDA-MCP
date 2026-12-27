#!/usr/bin/env node
// ⚡ 电小樱 · 固件效果演示生成器
// 1) 合成一个“演示固件”（examples/firmware-demo.bin，明确标注为合成数据：常见日志字符串 + 内嵌 LYF_FX1 清单）
// 2) 跑一遍 analyzeFirmware → inferEffects → renderAnimation，输出 GIF / 分镜 PNG / HTML 到 dataDir/artifacts/demo
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFirmware } from '../src/core/firmware/analyze.js';
import { inferEffects, validateManifest } from '../src/core/firmware/effects.js';
import { renderAnimation } from '../src/core/firmware/animate.js';
import { planLayout } from '../src/core/layout/planner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const outDir = process.argv[2] || path.join(ROOT, 'data', 'artifacts', 'demo');
fs.mkdirSync(outDir, { recursive: true });

const manifest = { format: 'lyf-fx/1', board: 'esp32c3-mini', title: 'ESP32-C3 Mini 板载效果', effects: [
  { id: 'led1', type: 'led', designator: 'D1', pin: 'GPIO2', pattern: 'blink', periodMs: 500, color: '#ff3b3b' },
  { id: 'log', type: 'uart', pattern: 'lines', periodMs: 900, text: ['[BOOT] esp32c3-mini v1.0', '[I2C] scan: 0x3C found', '[NET] wifi connected', '[LED] blink 2Hz'] },
  { id: 'oled', type: 'display', designator: 'U1', pattern: 'lines', periodMs: 1500, text: ['Hello Lyf', 'Temp 25.3C', 'WiFi OK'] },
  { id: 'sw', type: 'button', designator: 'SW1', pattern: 'press', periodMs: 3000, holdMs: 150 },
  { id: 'sns', type: 'sensor', pattern: 'wave', periodMs: 3000, min: 22, max: 28, unit: '°C' },
] };
const strings = ['ESP-IDF v5.1', 'esp_rom_get_reset_reason', 'uart_write_bytes', 'i2c_master_write', 'led blink 500ms', 'GPIO2', 'GPIO21', 'SSD1306 init', 'FreeRTOS', 'vTaskDelay', '系统初始化完成', '按键按下', 'wifi_sta_start', 'servo_write', '[BOOT] start'];
const elfHeader = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 40, 0, 1, 0, 0, 0, 0x80, 0, 0, 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0x34, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const buf = Buffer.concat([elfHeader, Buffer.from(strings.join('\0') + '\0'), Buffer.from('LYF_FX1:' + JSON.stringify(manifest) + '\0'), Buffer.alloc(300, 0x90)]);
const fwPath = path.join(ROOT, 'examples', 'firmware-demo.bin');
fs.writeFileSync(fwPath, buf);

const rep = analyzeFirmware(fs.readFileSync(fwPath), { fileName: 'firmware-demo.bin' });
console.log('format', rep.format, 'arch', rep.arch, 'bits', rep.bits, 'strings', rep.strings.total);
console.log('features', rep.features.map((f) => `${f.feature}:${f.confidence}`).join(' '));
console.log('pins', rep.pins.map((p) => p.pin).join(','));
console.log('manifest found', !!rep.effectsManifest, rep.effectsManifest?.effects?.length);
console.log('summary', rep.summary);

const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'esp32c3-mini.json'), 'utf8'));
const inf = inferEffects(rep, { components: spec.components });
console.log('inferred', inf.effects.map((e) => `${e.type}@${e.designator || e.pin || '-'} c=${e.confidence}`).join(' | '));

const v = validateManifest(manifest);
const plan = planLayout({ components: spec.components, nets: spec.nets, board: spec.board, constraints: spec.constraints });
const comps = plan.placements.map((p) => ({ designator: p.designator, xMm: p.xMm, yMm: p.yMm, wMm: p.wMm, hMm: p.hMm, type: p.role }));
const out = renderAnimation({ manifest: v.manifest, components: comps, board: spec.board, title: 'ESP32-C3 Mini 板载效果', subtitle: 'firmware-demo.bin（合成演示固件）' });
fs.writeFileSync(path.join(outDir, 'fx.gif'), out.gif);
fs.writeFileSync(path.join(outDir, 'fx_storyboard.png'), out.storyboard);
fs.writeFileSync(path.join(outDir, 'fx.html'), out.html);
fs.writeFileSync(path.join(outDir, 'fx_manifest.json'), JSON.stringify(v.manifest, null, 2));
fs.writeFileSync(path.join(outDir, 'fx_report.json'), JSON.stringify(rep, null, 2));
console.log(`✨ 写出 ${outDir}: fx.gif(${out.gif.length}B) fx_storyboard.png(${out.storyboard.length}B) fx.html(${out.html.length}B) frames=${out.frameCount}`);
