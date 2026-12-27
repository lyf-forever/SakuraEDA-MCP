// ⚡ 电小樱 · 内置模拟器内核（Mock EDA）
// 目的：没有 EDA、或 EDA 版本过低时，也能跑通“建工程→放器件→连线→DRC→导入PCB→布局→布线→导出”全流程，
//       用于教学演示、单元测试、布局/固件算法离线验证。
// 注意：这是简化模型（不是真实的电气/DRC 引擎），返回结果会带 simulated:true 标记。
import { Raster } from '../firmware/render/raster.js';
import { MM_TO_MIL } from '../util.js';

let seq = 1;
const nid = (p = '') => `${p}${(seq++).toString(16).padStart(6, '0')}${Math.random().toString(16).slice(2, 6)}`;

// ─────────────────────────── 器件目录（模拟） ───────────────────────────
// verified=true 表示 C 编号来自官方文档/接口实测；其余为“参考值”，真实设计请用 part_search 核实。
const R = (lcsc, mpn, value) => ({ lcsc, mpn, value, type: 'resistor', footprint: 'RES-0603', symbol: 'passive' });
const Cp = (lcsc, mpn, value) => ({ lcsc, mpn, value, type: 'capacitor', footprint: 'CAP-0603', symbol: 'passive' });
export const MOCK_CATALOG = [
  { ...R('C21190', '0603WAF1001T5E', '1kΩ'), verified: true },
  { ...R('C25804', '0603WAF1002T5E', '10kΩ'), verified: true },
  { ...R('C22976', '0603WAF1000T5E', '100Ω'), verified: false },
  { ...R('C22978', '0603WAF4700T5E', '470Ω'), verified: false },
  { ...R('C22975', '0603WAF2200T5E', '220Ω'), verified: false },
  { ...R('C25803', '0603WAF2002T5E', '20kΩ'), verified: false },
  { ...R('C23162', '0603WAF3300T5E', '330Ω'), verified: false },
  { ...R('C23186', '0603WAF5101T5E', '5.1kΩ'), verified: true },
  { ...Cp('C14663', 'CC0603KRX7R9BB104', '100nF'), verified: true },
  { ...Cp('C15849', 'CL10A105KB8NNNC', '1uF'), verified: false },
  { ...Cp('C15850', 'CL10A106KP8NNNC', '10uF'), verified: false },
  { ...Cp('C19702', 'CL10B104KB8NNNC', '100nF'), verified: false },
  { lcsc: 'C2934560', mpn: 'ESP32-C3-WROOM-02-N4', value: 'WiFi/BLE RISC-V', type: 'mcu', footprint: 'ESP32-C3-WROOM-02', symbol: 'ic19', verified: true, pinNames: { 1: '3V3', 2: 'EN', 3: 'IO4', 4: 'IO5', 5: 'IO6', 6: 'IO7', 7: 'IO8', 8: 'IO9', 9: 'GND', 10: 'IO10', 11: 'RXD', 12: 'TXD', 13: 'IO18', 14: 'IO19', 15: 'IO3', 16: 'IO2', 17: 'IO1', 18: 'IO0', 19: 'EP' } },
  { lcsc: 'C5116483', mpn: '2.54-1*4', value: 'Header 4P', type: 'connector', footprint: 'HDR-1x4', symbol: 'ic4', verified: false },
  { lcsc: 'HOLE-M3', mpn: 'MOUNT-HOLE-3.2mm', value: 'M3 mounting hole', type: 'mounting_hole', footprint: 'MOUNT-HOLE', symbol: 'none', verified: true },
  { lcsc: 'C6186', mpn: 'AMS1117-3.3', value: '3.3V 1A', type: 'ldo', footprint: 'SOT-223', symbol: 'sot223', verified: true, pins: [['1', 'GND', 'input'], ['2', 'VOUT', 'output'], ['3', 'VIN', 'input']] },
  { lcsc: 'C8734', mpn: 'STM32F103C8T6', value: 'Cortex-M3 72MHz', type: 'mcu', footprint: 'LQFP48', symbol: 'ic48', verified: false },
  { lcsc: 'C84681', mpn: 'CH340C', value: 'USB-UART', type: 'interface', footprint: 'SOP-16', symbol: 'ic16', verified: false, pinNames: { 1: 'GND', 2: 'TXD', 3: 'RXD', 4: 'V3', 5: 'D+', 6: 'D-', 16: 'VCC' } },
  { lcsc: 'C2286', mpn: 'KT-0603R', value: 'Red', type: 'led', footprint: 'LED-0603', symbol: 'led', verified: false },
  { lcsc: 'C72043', mpn: 'KT-0603G', value: 'Green', type: 'led', footprint: 'LED-0603', symbol: 'passive', verified: false },
  { lcsc: 'C72041', mpn: 'KT-0603B', value: 'Blue', type: 'led', footprint: 'LED-0603', symbol: 'passive', verified: false },
  { lcsc: 'C165948', mpn: 'TYPE-C-31-M-12', value: 'USB-C 16P', type: 'connector', footprint: 'USB-C-16P', symbol: 'ic16', verified: false, pinNames: { 1: 'A1B12', 2: 'A4B9', 3: 'CC1', 4: 'A6', 5: 'A7', 6: 'B6', 7: 'B7', 8: 'A8', 9: 'B4A9', 10: 'CC2', 11: 'B8', 12: 'B1A12', 13: 'GND', 14: 'GND', 15: 'GND', 16: 'GND' } },
  { lcsc: 'C221909', mpn: 'TS-1187A-B-A-B', value: 'Button', type: 'switch', footprint: 'SW-3x4', symbol: 'passive', verified: false },
  { lcsc: 'C115962', mpn: 'X50328MSB2GI', value: '8MHz', type: 'crystal', footprint: 'XTAL-5032', symbol: 'passive', verified: false },
  { lcsc: 'C84656', mpn: '1N4148W', value: '75V 300mA', type: 'diode', footprint: 'SOD-123', symbol: 'passive', verified: false },
  { lcsc: 'C20917', mpn: 'AO3401A', value: 'P-MOS', type: 'mosfet', footprint: 'SOT-23', symbol: 'sot23', verified: false },
  { lcsc: 'C2146', mpn: 'SS34', value: '40V 3A', type: 'diode', footprint: 'SMA', symbol: 'passive', verified: false },
];

// ─────────────────────────── 符号几何（10mil 单位，锚点=本体中心） ───────────────────────────
function symbolPins(kind, device) {
  const P = (number, name, x, y, side, type = 'passive') => ({ number, name, x, y, side, type, length: 14 });
  switch (kind) {
    case 'passive': return [P('1', '', -40, 0, 'L'), P('2', '', 40, 0, 'R')];
    case 'none': return [];
    case 'led': return [P('1', 'A', -40, 0, 'L'), P('2', 'K', 40, 0, 'R')];
    case 'sot23': return [P('1', 'G', -44, 14, 'L'), P('2', 'S', -44, -14, 'L'), P('3', 'D', 44, 0, 'R')];
    case 'sot223': return [P('1', device.pins[0][1], -48, 14, 'L', 'input'), P('2', device.pins[1][1], 48, 14, 'R', 'output'), P('3', device.pins[2][1], -48, -14, 'L', 'input')];
    default: {
      const n = Number((kind.match(/ic(\d+)/) || [])[1] || 8);
      const pins = [];
      const half = Math.floor(n / 2), extra = n % 2, pitch = 14, h = Math.max(half, 1) * pitch;
      for (let i = 0; i < half; i++) pins.push(P(String(i + 1), device.pinNames?.[i + 1] || (i === 0 && device.type === 'mcu' ? 'VDD' : ''), -44, h / 2 - pitch / 2 - i * pitch, 'L', i === 0 && device.type === 'mcu' ? 'power' : 'bidirectional'));
      for (let i = 0; i < half + extra; i++) pins.push(P(String(half + i + 1), device.pinNames?.[half + i + 1] || '', 44, -h / 2 + pitch / 2 + i * pitch, 'R', 'bidirectional'));
      return pins;
    }
  }
}
const BODY = (kind, device) => (kind === 'passive' ? { w: 56, h: 22 } : kind === 'sot23' ? { w: 70, h: 42 } : kind === 'sot223' ? { w: 80, h: 42 } : { w: 80, h: (Number((kind.match(/ic(\d+)/) || [])[1] || 8) / 2) * 14 + 16 });

// ─────────────────────────── 封装几何（mm，锚点=中心） ───────────────────────────
function footprintGeom(name) {
  const pad = (number, x, y, w = 0.6, h = 0.9, shape = 'rect') => ({ number: String(number), x, y, w, h, shape });
  const n = String(name || '');
  if (/0402/.test(n)) return { w: 1.0, h: 0.5, pads: [pad(1, -0.48, 0, 0.56, 0.5), pad(2, 0.48, 0, 0.56, 0.5)] };
  if (/0603/.test(n)) return { w: 1.6, h: 0.8, pads: [pad(1, -0.78, 0, 0.8, 0.8), pad(2, 0.78, 0, 0.8, 0.8)] };
  if (/0805/.test(n)) return { w: 2.0, h: 1.25, pads: [pad(1, -0.95, 0, 1.0, 1.2), pad(2, 0.95, 0, 1.0, 1.2)] };
  if (/SOT-23/.test(n)) return { w: 2.9, h: 1.3, pads: [pad(1, -0.95, 0.95, 0.6, 0.6), pad(2, 0.95, 0.95, 0.6, 0.6), pad(3, 0, -0.95, 0.6, 0.6)] };
  if (/SOT-223/.test(n)) return { w: 6.5, h: 3.5, pads: [pad(1, -2.3, 3.2, 1.2, 2.0), pad(2, 0, 3.2, 1.2, 2.0), pad(3, 2.3, 3.2, 1.2, 2.0), pad(4, 0, -3.2, 3.6, 2.0)] };
  if (/LQFP48/.test(n)) { const pads = []; for (let i = 0; i < 12; i++) { pads.push(pad(i + 1, -4.4, 2.75 - i * 0.5, 1.5, 0.3)); pads.push(pad(12 + i + 1, 2.75 - i * 0.5, 4.4, 0.3, 1.5)); pads.push(pad(24 + i + 1, 4.4, -2.75 + i * 0.5, 1.5, 0.3)); pads.push(pad(36 + i + 1, -2.75 + i * 0.5, -4.4, 0.3, 1.5)); } return { w: 7, h: 7, pads }; }
  if (/SOP-16|USB-C/.test(n)) { const pads = []; const isUsb = /USB-C/.test(n); for (let i = 0; i < 16; i++) pads.push(isUsb ? pad(i + 1, -3.9 + i * 0.5, -2.6, 0.3, 1.0) : pad(i + 1, i < 8 ? -1.95 : 1.95, 3.8 - (i % 8) * 1.27 * 0.0 + (i % 8) * 0 - 0, 0.6, 1.55)); if (!isUsb) { pads.forEach((p, i) => { p.y = 2.4 - (i % 8) * 0.65 + 0.65; }); } return { w: isUsb ? 9 : 10, h: isUsb ? 7.4 : 4, pads }; }
  if (/SW-3x4/.test(n)) return { w: 3.5, h: 3, pads: [pad('1', -1.6, 1.1), pad('1', 1.6, 1.1), pad('2', -1.6, -1.1), pad('2', 1.6, -1.1)] };
  if (/XTAL/.test(n)) return { w: 5, h: 3.2, pads: [pad(1, -1.9, 1.1, 1.6, 1.2), pad(2, 1.9, 1.1, 1.6, 1.2), pad(3, 1.9, -1.1, 1.6, 1.2), pad(4, -1.9, -1.1, 1.6, 1.2)] };
  if (/SOD-123/.test(n)) return { w: 2.7, h: 1.6, pads: [pad(1, -1.4, 0, 0.9, 0.8), pad(2, 1.4, 0, 0.9, 0.8)] };
  if (/SMA/.test(n)) return { w: 4.3, h: 2.6, pads: [pad(1, -2.0, 0, 1.5, 1.8), pad(2, 2.0, 0, 1.5, 1.8)] };
  if (/ESP32|WROOM/.test(n)) { const pads = []; for (let i = 0; i < 9; i++) { pads.push(pad(i + 1, -8.2, 6 - i * 1.5, 1.5, 0.9)); pads.push(pad(9 + i + 1, 8.2, 6 - i * 1.5, 1.5, 0.9)); } return { w: 18, h: 20, pads }; }
  if (/HDR-?1X(\d+)/i.test(n)) { const k = Number(n.match(/HDR-?1X(\d+)/i)[1]); const pads = []; for (let i = 0; i < k; i++) pads.push(pad(i + 1, -(k - 1) * 1.27 + i * 2.54, 0, 1.6, 1.6)); return { w: k * 2.54, h: 2.54, pads }; }
  if (/MOUNT|HOLE/i.test(n)) return { w: 5.6, h: 5.6, pads: [pad(1, 0, 0, 5.6, 5.6, 'circle')] };
  return { w: 2, h: 1.6, pads: [pad(1, -0.9, 0), pad(2, 0.9, 0)] };
}

// ─────────────────────────── 工具 ───────────────────────────
function rot(x, y, deg, mirror) { if (mirror) x = -x; const r = ((deg % 360) + 360) % 360; switch (r) { case 90: return [y, -x]; case 180: return [-x, -y]; case 270: return [-y, x]; default: return [x, y]; } }
const polyBounds = (pts) => { const xs = [], ys = []; for (let i = 0; i + 1 < pts.length; i += 2) { xs.push(pts[i]); ys.push(pts[i + 1]); } return { xMin: Math.min(...xs), yMin: Math.min(...ys), xMax: Math.max(...xs), yMax: Math.max(...ys) }; };
const nearEq = (a, b) => Math.abs(a - b) < 0.02; // 10mil 单位下的容差（导线坐标保留 2 位小数）
const onSeg = (px, py, x1, y1, x2, y2) => { if (nearEq(x1, x2)) return nearEq(px, x1) && py >= Math.min(y1, y2) - 0.02 && py <= Math.max(y1, y2) + 0.02; if (nearEq(y1, y2)) return nearEq(py, y1) && px >= Math.min(x1, x2) - 0.02 && px <= Math.max(x1, x2) + 0.02; return false; };
const clone = (o) => JSON.parse(JSON.stringify(o));

class MockFile extends Blob {
  constructor(parts, name, type = 'application/octet-stream') { super(parts, { type }); this.name = name; }
}

class SchComponent {
  constructor(doc, dev, x, y, rotation, mirror, opts = {}) {
    this.doc = doc; this.id = nid('sch'); this.dev = dev; this.x = x; this.y = y; this.rotation = rotation; this.mirror = mirror;
    this.designator = opts.designator || ''; this.other = opts.other || {}; this.addIntoBom = true; this.addIntoPcb = true; this.type = opts.type || 'component'; this.net = opts.net || null;
  }
  get pins() { const sig = `${this.x},${this.y},${this.rotation},${this.mirror},${this.type}`; if (this._pins && this._pinSig === sig) return this._pins; this._pinSig = sig; this._pins = this.#calcPins(); return this._pins; }
  #calcPins() { if (this.type !== 'component') { return [{ number: '1', name: this.net || '', x: this.x, y: this.y, rotation: 0, length: 0, type: 'power' }]; } const pins = symbolPins(this.dev.symbol, this.dev); const body = BODY(this.dev.symbol, this.dev); return pins.map((p) => { const [dx, dy] = rot(p.x, p.y, this.rotation, this.mirror); return { number: p.number, name: p.name, x: this.x + dx, y: this.y + dy, rotation: this.rotation, length: p.length, type: p.type, bodyW: body.w, bodyH: body.h }; }); }
  getState_PrimitiveId() { return this.id; } getState_Designator() { return this.designator; } getState_Name() { return this.dev.mpn; } getState_ComponentType() { return this.type; }
  getState_X() { return this.x; } getState_Y() { return this.y; } getState_Rotation() { return this.rotation; } getState_Mirror() { return this.mirror; } getState_Net() { return this.net; }
  getState_SupplierId() { return this.dev.lcsc; } getState_Supplier() { return 'LCSC'; } getState_ManufacturerId() { return this.dev.mpn; } getState_Manufacturer() { return this.dev.mfr || 'Mock'; }
  getState_AddIntoBom() { return this.addIntoBom; } getState_AddIntoPcb() { return this.addIntoPcb; } getState_Footprint() { return { name: this.dev.footprint }; } getState_OtherProperty() { return { Value: this.dev.value, ...this.other }; }
  getState_SubPartName() { return ''; } getState_UniqueId() { return this.id; } getState_Symbol() { return { name: this.dev.mpn }; } getState_Component() { return { name: this.dev.mpn }; } getState_PrimitiveType() { return 1; }
}
class SchWire { constructor(doc, points, net) { this.id = nid('w'); this.doc = doc; this.points = points.map(Number); this.net = net || ''; } getState_PrimitiveId() { return this.id; } getState_Net() { return this.net; } getState_Line() { return this.points.slice(); } getState_PrimitiveType() { return 2; } }
class PcbComponent {
  constructor(doc, dev, layer, x, y, rotation, opts = {}) { this.id = nid('pcb'); this.doc = doc; this.dev = dev; this.layer = layer; this.x = x; this.y = y; this.rotation = rotation; this.locked = false; this.designator = opts.designator || ''; this.geom = footprintGeom(dev.footprint); }
  get pads() { return this.geom.pads.map((p) => { const [dx, dy] = rot(p.x * MM_TO_MIL, p.y * MM_TO_MIL, this.rotation, this.layer === 2); return { number: p.number, x: this.x + dx, y: this.y + dy, net: this.doc.padNet(this.id, p.number), w: p.w, h: p.h, shape: p.shape, layer: this.layer === 2 ? (this.geom.pads.length > 2 ? 'multi' : 'bottom') : 'multi', hole: 0 }; }); }
  bbox() { const [w, h] = this.rotation % 180 === 0 ? [this.geom.w, this.geom.h] : [this.geom.h, this.geom.w]; return { xMin: this.x - (w * MM_TO_MIL) / 2, yMin: this.y - (h * MM_TO_MIL) / 2, xMax: this.x + (w * MM_TO_MIL) / 2, yMax: this.y + (h * MM_TO_MIL) / 2 }; }
  getState_PrimitiveId() { return this.id; } getState_Designator() { return this.designator; } getState_Name() { return this.dev.mpn; } getState_Layer() { return this.layer; } getState_X() { return this.x; } getState_Y() { return this.y; } getState_Rotation() { return this.rotation; }
  getState_PrimitiveLock() { return this.locked; } getState_AddIntoBom() { return true; } getState_Footprint() { return { name: this.dev.footprint }; } getState_SupplierId() { return this.dev.lcsc; } getState_ManufacturerId() { return this.dev.mpn; } getState_Pads() { return this.pads.length; }
}
class Pad { constructor(c, p) { this.c = c; this.p = p; } getState_PrimitiveId() { return `${this.c.id}-${this.p.number}`; } getState_PadNumber() { return this.p.number; } getState_X() { return this.p.x; } getState_Y() { return this.p.y; } getState_Net() { return this.p.net; } getState_Layer() { return this.p.layer; } getState_Rotation() { return this.c.rotation; } getState_Hole() { return this.p.hole || 0; } getState_Pad() { return { width: this.p.w * MM_TO_MIL, height: this.p.h * MM_TO_MIL, shape: this.p.shape }; } }
class PcbLine { constructor(doc, net, layer, x1, y1, x2, y2, width) { Object.assign(this, { id: nid('l'), doc, net, layer, x1, y1, x2, y2, width }); } getState_PrimitiveId() { return this.id; } getState_Net() { return this.net; } getState_Layer() { return this.layer; } getState_StartX() { return this.x1; } getState_StartY() { return this.y1; } getState_EndX() { return this.x2; } getState_EndY() { return this.y2; } getState_LineWidth() { return this.width; } }
class PcbVia { constructor(doc, net, x, y, hole, diameter) { Object.assign(this, { id: nid('v'), doc, net, x, y, hole, diameter }); } getState_PrimitiveId() { return this.id; } getState_Net() { return this.net; } getState_X() { return this.x; } getState_Y() { return this.y; } getState_HoleDiameter() { return this.hole; } getState_Diameter() { return this.diameter; } }
class PcbPoly { constructor(doc, net, layer, points, width) { Object.assign(this, { id: nid('p'), doc, net, layer, width, points: points.map(Number) }); } getState_PrimitiveId() { return this.id; } getState_Net() { return this.net; } getState_Layer() { return this.layer; } getState_Line() { return this.points.slice(); } getState_LineWidth() { return this.width; } }
class PcbString { constructor(doc, layer, x, y, text, size) { Object.assign(this, { id: nid('s'), doc, layer, x, y, text, size }); } getState_PrimitiveId() { return this.id; } getState_Layer() { return this.layer; } getState_X() { return this.x; } getState_Y() { return this.y; } getState_Text() { return this.text; } getState_FontSize() { return this.size; } getState_Rotation() { return 0; } }
const wrapPin = (p, id) => ({ getState_PrimitiveId: () => `${id}-${p.number}`, getState_PinNumber: () => p.number, getState_PinName: () => p.name, getState_X: () => p.x, getState_Y: () => p.y, getState_Rotation: () => p.rotation, getState_PinLength: () => p.length, getState_pinType: () => p.type, getState_NoConnected: () => !!p.noConnect, setState_NoConnected: (v) => { p.noConnect = !!v; return wrapPin(p, id); }, getState_Net: () => p.net || '', raw: p });

// ─────────────────────────── 文档 ───────────────────────────
class SchDoc {
  constructor(name) { this.uuid = nid('pg'); this.name = name; this.components = new Map(); this.wires = new Map(); this.labels = []; this.texts = []; this.saved = true; }
  allSegments() { const segs = []; for (const w of this.wires.values()) for (let i = 0; i + 3 < w.points.length; i += 2) segs.push({ wire: w, x1: w.points[i], y1: w.points[i + 1], x2: w.points[i + 2], y2: w.points[i + 3] }); return segs; }
  pointNets(px, py) { return this.allSegments().filter((s) => onSeg(px, py, s.x1, s.y1, s.x2, s.y2)).map((s) => s.wire.net); }
  /** 引脚所在网络名：单引脚的匿名网络视为未连接（返回 ''） */
  netOf(c, p, r) { const root = r.pinNet.get(`${c.id}:${p.number}`); const name = r.rootName.get(root); if (!name) return ''; const list = r.nets.find((x) => x.name === name); return list && list.pins.length < 2 && name.startsWith('$') ? '' : name; }
  computeNets() {
    const segs = this.allSegments(); const parent = new Map(); const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
    const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(a, b); };
    const key = (x, y) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    for (const s of segs) for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) if (!parent.has(key(x, y))) parent.set(key(x, y), key(x, y));
    for (const s of segs) { uni(key(s.x1, s.y1), key(s.x2, s.y2)); for (const k of [...parent.keys()]) { const [kx, ky] = k.split(',').map(Number); if (onSeg(kx / 1000, ky / 1000, s.x1, s.y1, s.x2, s.y2)) uni(k, key(s.x1, s.y1)); } }
    const names = new Map();
    const named = (k, n) => { const r = find(k); if (n) { if (!names.has(r)) names.set(r, new Set()); names.get(r).add(n); } };
    for (const l of this.labels) { if (!parent.has(key(l.x, l.y))) parent.set(key(l.x, l.y), key(l.x, l.y)); for (const s of segs) if (onSeg(l.x, l.y, s.x1, s.y1, s.x2, s.y2)) uni(key(l.x, l.y), key(s.x1, s.y1)); named(key(l.x, l.y), l.net); }
    for (const w of this.wires.values()) if (w.net) named(key(w.points[0], w.points[1]), w.net);
    const pinNet = new Map(); let auto = 0;
    for (const c of this.components.values()) for (const p of c.pins) { const k = key(p.x, p.y); if (!parent.has(k)) parent.set(k, k); for (const s of segs) if (onSeg(p.x, p.y, s.x1, s.y1, s.x2, s.y2)) uni(k, key(s.x1, s.y1)); for (const l of this.labels) if (l.x === p.x && l.y === p.y) { uni(k, key(l.x, l.y)); named(k, l.net); } if (c.type !== 'component') named(k, c.net); pinNet.set(`${c.id}:${p.number}`, find(k)); }
    const roots = [...new Set(pinNet.values())]; const rootName = new Map(); for (const r of roots) { const ns = names.get(r); if (ns && ns.size) rootName.set(r, [...ns].sort()[0]); else { auto += 1; rootName.set(r, `$${auto}`); } }
    const nets = new Map();
    for (const c of this.components.values()) { if (c.type !== 'component') continue; for (const p of c.pins) { const r = pinNet.get(`${c.id}:${p.number}`); const n = rootName.get(r); if (!nets.has(n)) nets.set(n, []); nets.get(n).push({ designator: c.designator || '?', number: p.number, pinName: p.name }); } }
    return { nets: [...nets.entries()].map(([name, pins]) => ({ name, pins })), pinNet, rootName };
  }
}
class PcbDoc {
  constructor(name) { this.uuid = nid('pcb'); this.name = name; this.components = new Map(); this.lines = new Map(); this.vias = new Map(); this.polylines = new Map(); this.pours = []; this.regions = []; this.strings = new Map(); this.jobs = new Map(); this.saved = true; this.layers = [{ id: 1, name: 'Top Layer', type: 'SIGNAL', layerStatus: 1 }, { id: 2, name: 'Bottom Layer', type: 'SIGNAL', layerStatus: 1 }, { id: 3, name: 'Top Silkscreen', type: 'SILK', layerStatus: 1 }, { id: 11, name: 'Board Outline', type: 'BOARD_OUTLINE', layerStatus: 1 }]; }
  padNet(cid, number) { for (const c of this.components.values()) if (c.id === cid) return (c.padNets || {})[number] || ''; return ''; }
  outline() { const pts = []; for (const p of this.polylines.values()) if (p.layer === 11) pts.push(...p.points); return pts.length ? polyBounds(pts) : null; }
}

// ─────────────────────────── 模拟器主类 ───────────────────────────
export class MockEda {
  constructor(opts = {}) {
    this.simulated = true;
    this.opts = opts;
    this.projects = new Map(); this.current = null; this.active = null; this.tabs = new Map(); this.log = [];
    this.jobs = new Map();
    this.eda = this.#build();
  }
  note(msg) { this.log.push({ t: new Date().toISOString(), msg }); if (this.log.length > 500) this.log.shift(); }
  #proj() { if (!this.current) throw new Error('没有打开的工程：请先在立创EDA专业版打开一个工程，或调用 project_create 新建'); return this.current; }
  #sch() { if (!this.active || this.active.type !== 'sch') throw new Error('当前没有激活的原理图文档：请先 openDocument 图页'); return this.active.doc; }
  #pcb() { if (!this.active || this.active.type !== 'pcb') throw new Error('当前没有激活的 PCB 文档：请先 openDocument PCB'); return this.active.doc; }
  #findDevice(q) {
    const list = MOCK_CATALOG; const kw = String(q.keyword || '').toUpperCase(); const cnum = String(q.lcsc || '').toUpperCase();
    if (cnum) return list.filter((d) => d.lcsc === cnum);
    if (!kw) return list.slice();
    return list.filter((d) => d.mpn.toUpperCase().includes(kw) || d.value.toUpperCase().includes(kw) || d.type.toUpperCase().includes(kw)).sort((a, b) => (a.mpn.toUpperCase().startsWith(kw) ? -1 : 0) - (b.mpn.toUpperCase().startsWith(kw) ? -1 : 0));
  }
  #devItem(d) { return { uuid: `dev-${d.lcsc}`, libraryUuid: 'sys-lib', name: d.mpn, title: d.mpn, supplierId: d.lcsc, supplier: 'LCSC', manufacturer: d.mfr || 'Mock', footprint: { name: d.footprint }, symbol: { name: d.mpn }, description: d.value, raw: d }; }

  #build() {
    const self = this;
    const env = { getEditorCurrentVersion: () => '4.1.128-sim', isClient: () => true, isHalfOfflineMode: () => true, getEditorCurrentVersionSemver: () => '4.1.128' };
    const fs = {
      getProjectsPaths: () => [self.opts.projectsDir || 'C:/Users/Public/Documents/LCEDA-Pro/projects'], getLibrariesPaths: () => [], getEdaPath: () => 'C:/lceda-pro', getDocumentsPath: () => '~/Documents',
      existsPathInFileSystem: async () => false, deleteFileInFileSystem: async () => true,
      saveFileToFileSystem: async (uri, data) => { try { const { default: fsn } = await import('node:fs'); const path = (await import('node:path')).default; const dir = path.dirname(uri); fsn.mkdirSync(dir, { recursive: true }); fsn.writeFileSync(uri, Buffer.from(await data.arrayBuffer())); return true; } catch (e) { return false; } },
      readFileFromFileSystem: async () => { throw new Error('not impl'); }, listFilesOfFileSystem: async () => [],
    };
    return {
      simulated: true,
      sys_Environment: env,
      sys_FileSystem: fs,
      sys_Timer: { setTimeoutTimer: (_id, ms, cb) => { setTimeout(cb, Math.min(ms, 50)); return true; } },
      sys_Tool: {},
      sys_Log: { log: (...a) => self.note(a.join(' ')) },
      dmt_Project: {
        createProject: async (friendlyName, projectName, _t, _f, description, _c, _fmt) => { const uuid = nid('prj'); const name = String(projectName || friendlyName).toLowerCase().replace(/[^a-z0-9-]/g, '-'); const schUuid = nid('sch'); const pcbUuid = nid('pcb'); const page = new SchDoc('P1'); const pcbDoc = new PcbDoc('PCB1'); pcbDoc.uuid = pcbUuid; self.projects.set(uuid, { uuid, friendlyName, name, description, boards: [{ name: 'Board1', schematic: { uuid: schUuid, name: 'Schematic1', pages: [{ uuid: page.uuid, name: page.name }] }, pcb: { uuid: pcbUuid, name: 'PCB1' } }], docs: new Map([[page.uuid, page]]), pcbs: new Map([[pcbUuid, pcbDoc]]) }); return uuid; },
        openProject: async (uuid) => { const p = self.projects.get(uuid); if (!p) throw new Error('工程不存在'); self.current = p; self.active = null; return true; },
        waitForReady: async () => true, getReadyState: async () => 'READY',
        getCurrentProjectInfo: async () => (self.current ? { uuid: self.current.uuid, name: self.current.name, description: self.current.description, data: self.current.boards.map((b) => ({ itemType: 'BOARD', name: b.name, schematic: { itemType: 'SCHEMATIC', uuid: b.schematic.uuid, name: b.schematic.name, page: b.schematic.pages }, pcb: { itemType: 'PCB', uuid: b.pcb.uuid, name: b.pcb.name } })) } : undefined),
        getAllProjectsUuid: async () => [...self.projects.keys()], getProjectInfo: async (u) => { const p = self.projects.get(u); return p ? { friendlyName: p.friendlyName, name: p.name, description: p.description } : undefined; },
      },
      dmt_Schematic: { createSchematic: async () => { const p = self.#proj(); const s = new SchDoc('P1'); const su = nid('sch'); p.boards.push({ name: `Board${p.boards.length + 1}`, schematic: { uuid: su, name: `Schematic${p.boards.length + 1}`, pages: [{ uuid: s.uuid, name: s.name }] }, pcb: undefined }); p.docs.set(s.uuid, s); return su; }, createSchematicPage: async (su) => { const p = self.#proj(); const b = p.boards.find((x) => x.schematic.uuid === su); const d = new SchDoc(`P${b.schematic.pages.length + 1}`); b.schematic.pages.push({ uuid: d.uuid, name: d.name }); p.docs.set(d.uuid, d); return d.uuid; }, getAllSchematicPagesInfo: async () => self.#proj().boards.flatMap((b) => b.schematic.pages), getSchematicInfo: async () => ({}) },
      dmt_Pcb: { createPcb: async () => { const p = self.#proj(); const d = new PcbDoc(`PCB${p.pcbs.size + 1}`); p.pcbs.set(d.uuid, d); p.boards.push({ name: `Board${p.boards.length + 1}`, schematic: undefined, pcb: { uuid: d.uuid, name: d.name } }); return d.uuid; }, getPcbInfo: async () => ({}) },
      dmt_Board: { createBoard: async (schUuid, pcbUuid) => { const p = self.#proj(); const bs = p.boards.find((b) => b.schematic && b.schematic.uuid === schUuid); const bp = p.boards.find((b) => b.pcb && b.pcb.uuid === pcbUuid); const name = `Board${p.boards.length + 1 - (bp ? 1 : 0)}`; if (bs && bp) { bs.pcb = bp.pcb; p.boards = p.boards.filter((b) => b !== bp); bs.name = name; return name; } if (bs) { bs.pcb = { uuid: pcbUuid, name: p.pcbs.get(pcbUuid)?.name }; return bs.name; } return name; } },
      dmt_EditorControl: {
        openDocument: async (uuid) => { const p = self.#proj(); const tab = nid('tab'); if (p.docs.has(uuid)) { self.active = { type: 'sch', doc: p.docs.get(uuid) }; self.tabs.set(tab, self.active); } else if (p.pcbs.has(uuid)) { self.active = { type: 'pcb', doc: p.pcbs.get(uuid) }; self.tabs.set(tab, self.active); } else if ([...p.docs.values()].some((d) => d.name === uuid)) { self.active = { type: 'sch', doc: [...p.docs.values()].find((d) => d.name === uuid) }; self.tabs.set(tab, self.active); } else throw new Error(`openDocument: 未知文档 ${uuid}`); return tab; },
        activateDocument: async (tab) => { self.active = self.tabs.get(tab) || self.active; return !!self.active; },
        waitForDocumentReady: async () => true, getDocumentReadyState: async () => 'READY',
        zoomToAllPrimitives: async () => true, zoomToBoardOutline: async () => true, zoomToRegion: async () => true, zoomTo: async () => true,
        getCurrentRenderedAreaImage: async () => new Blob([self.#render()], { type: 'image/png' }),
      },
      lib_LibrariesList: { getSystemLibraryUuid: async () => 'sys-lib' },
      lib_Device: {
        search: async (key) => self.#findDevice({ keyword: key }).map((d) => self.#devItem(d)),
        getByLcscIds: async (ids) => ids.flatMap((c) => self.#findDevice({ lcsc: c }).map((d) => self.#devItem(d))),
        searchByProperties: async (props) => self.#findDevice({ lcsc: props.supplierId || '', keyword: props.name || '' }).map((d) => self.#devItem(d)),
        batchSearchDevices: async () => [],
      },
      sch_PrimitiveComponent: {
        create: async (dev, x, y, _sub, rotation = 0, mirror = false, bom = true, pcb = true) => { const d = self.#findDevice({ lcsc: dev.supplierId })[0] || MOCK_CATALOG[0]; const c = new SchComponent(self.#sch(), d, x, y, rotation, mirror); c.addIntoBom = bom; c.addIntoPcb = pcb; self.#sch().components.set(c.id, c); return c; },
        createNetFlag: async (kind, net, x, y, rotation = 0) => { const c = new SchComponent(self.#sch(), MOCK_CATALOG[0], x, y, rotation, false, { type: kind === 'Ground' ? 'netflag-gnd' : 'netflag', net }); self.#sch().components.set(c.id, c); return c; },
        modify: async (id, props) => { const c = self.#sch().components.get(id); if (!c) throw new Error('器件不存在'); if (props.x !== undefined) c.x = props.x; if (props.y !== undefined) c.y = props.y; if (props.rotation !== undefined) c.rotation = props.rotation; if (props.mirror !== undefined) c.mirror = props.mirror; if (props.designator !== undefined) c.designator = props.designator; if (props.addIntoBom !== undefined) c.addIntoBom = props.addIntoBom; if (props.addIntoPcb !== undefined) c.addIntoPcb = props.addIntoPcb; if (props.otherProperty) Object.assign(c.other, props.otherProperty); if (props.footprint) c.dev = { ...c.dev, footprint: props.footprint.name }; self.#sch().saved = false; return c; },
        get: async (ids) => ids.map((i) => self.#sch().components.get(i)).filter(Boolean),
        getAll: async (type) => { const all = [...self.#sch().components.values()]; if (type) return all.filter((c) => c.type === type || (type === 'netflag' && c.type.startsWith('netflag'))); return all; },
        getAllPinsByPrimitiveId: async (id) => { const c = self.#sch().components.get(id); if (!c) return undefined; const r = self.#sch().computeNets(); for (const p of c.pins) p.net = self.#sch().netOf(c, p, r); return c.pins.map((p) => wrapPin(p, id)); },
        delete: async (ids) => { for (const i of [].concat(ids)) self.#sch().components.delete(typeof i === 'string' ? i : i.id); return true; },
      },
      sch_SourcePin: { setNoConnect: async ({ primitiveId, pinId, noConnect = true } = {}) => { const c = self.#sch().components.get(primitiveId); const p = c && c.pins.find((x) => `${primitiveId}-${x.number}` === pinId || x.number === String(pinId).split('-').pop()); if (!p) return { ok: false, error: { message: '引脚不存在' } }; p.noConnect = !!noConnect; return { ok: true, data: { primitiveId, pinId, noConnect: !!noConnect } }; } },
      sch_PrimitiveWire: {
        create: async (line, net) => { const w = new SchWire(self.#sch(), [].concat(line), net); self.#sch().wires.set(w.id, w); return w; },
        getAll: async (net) => [...self.#sch().wires.values()].filter((w) => !net || w.net === net),
        delete: async (ids) => { for (const i of [].concat(ids)) self.#sch().wires.delete(typeof i === 'string' ? i : i.id); return true; },
      },
      sch_PrimitiveAttribute: { createNetLabel: async (x, y, net) => { const l = { id: nid('nl'), x, y, net }; self.#sch().labels.push(l); return { getState_PrimitiveId: () => l.id }; } },
      sch_PrimitiveText: { create: async (x, y, text) => { const t = { id: nid('tx'), x, y, text }; self.#sch().texts.push(t); return { getState_PrimitiveId: () => t.id }; } },
      sch_Document: {
        save: async () => { if (self.active?.doc) self.active.doc.saved = true; return true; }, waitForAllDocsConsistent: async () => ({ ok: true }),
        autoLayout: async () => ({ success: true, simulated: true }), autoRouting: async () => ({ success: true, nets: 0, simulated: true }),
      },
      sch_Drc: { check: async (strict) => { const doc = self.#sch(); const { nets, pinNet } = doc.computeNets(); const errs = []; let i = 0; const des = new Map(); for (const c of doc.components.values()) { if (c.type !== 'component') continue; if (c.designator && des.has(c.designator)) errs.push({ type: 'error', rule: 'DUPLICATE_DESIGNATOR', net: undefined, primitives: [{ primitiveId: c.id, designator: c.designator }], explanation: `位号重复 ${c.designator}` }); des.set(c.designator, c); for (const p of c.pins) { const connected = (doc.pointNets(p.x, p.y).length > 0) || doc.labels.some((l) => l.x === p.x && l.y === p.y) || [...doc.components.values()].some((o) => o !== c && o.type !== 'component' && o.x === p.x && o.y === p.y) || [...doc.wires.values()].some((w) => { for (let k = 0; k + 1 < w.points.length; k += 2) if (w.points[k] === p.x && w.points[k + 1] === p.y) return true; return false; }); if (!connected && !p.noConnect && strict !== false && p.type !== 'passive') errs.push({ type: 'warn', rule: 'PIN_NOT_CONNECTED', net: undefined, primitives: [{ primitiveId: c.id, designator: c.designator, pinNumber: p.number, x: p.x, y: p.y }], explanation: `${c.designator || '?'} 引脚 ${p.number}${p.name ? '(' + p.name + ')' : ''} 未连接` }); } } return errs; } },
      sch_Netlist: { getNetlist: async () => { const doc = self.#sch(); const { nets, pinNet, rootName } = doc.computeNets(); return JSON.stringify({ components: [...doc.components.values()].filter((c) => c.type === 'component').map((c) => ({ designator: c.designator, name: c.dev.mpn, footprint: c.dev.footprint, supplierId: c.dev.lcsc, pins: c.pins.map((p) => ({ pinNumber: p.number, pinName: p.name, net: doc.netOf(c, p, { nets, pinNet, rootName }) || '' })) })) }); } },
      sch_ManufactureData: {
        getBomFile: async (name = 'bom', format = 'csv') => { const doc = self.#sch(); const rows = ['Designator,Name,Footprint,LCSC,Quantity']; const g = new Map(); for (const c of doc.components.values()) { if (c.type !== 'component' || !c.addIntoBom) continue; const k = c.dev.lcsc; if (!g.has(k)) g.set(k, { des: [], dev: c.dev }); g.get(k).des.push(c.designator); } for (const v of g.values()) rows.push(`${v.des.join(' ')},${v.dev.mpn},${v.dev.footprint},${v.dev.lcsc},${v.des.length}`); const text = rows.join('\n'); return new MockFile([text], `${name}.${format === 'csv' ? 'csv' : 'xlsx'}`, format === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); },
        getNetlistFile: async (name = 'net', type = 'Protel2') => { const doc = self.#sch(); const { nets } = doc.computeNets(); const text = nets.map((n) => `[${n.name}]\n${n.pins.map((p) => `${p.designator}-${p.number}`).join('\n')}`).join('\n'); return new MockFile([text], `${name}.net`, 'text/plain'); },
        getPngFile: async (name = 'sch', _res) => new MockFile([self.#render()], `${name}.png`, 'image/png'), getSvgFile: async (name = 'sch') => new MockFile([self.#svg()], `${name}.svg`, 'image/svg+xml'), getPdfFile: async (name = 'sch') => new MockFile([`%PDF-1.4 simulated ${name}`], `${name}.pdf`, 'application/pdf'),
      },
      pcb_MathPolygon: { createPolygon: (pts) => ({ pts: [].concat(pts) }) },
      pcb_PrimitivePolyline: { create: async (net, layer, poly, width = 10) => { const nums = poly.pts.filter((p) => typeof p === 'number'); const p = new PcbPoly(self.#pcb(), net, layer, nums, width); self.#pcb().polylines.set(p.id, p); return p; }, getAll: async (_n, layer) => [...self.#pcb().polylines.values()].filter((p) => layer === undefined || p.layer === layer), delete: async (ids) => { for (const i of [].concat(ids)) self.#pcb().polylines.delete(typeof i === 'string' ? i : i.id); return true; } },
      pcb_PrimitiveComponent: {
        getAll: async () => [...self.#pcb().components.values()], create: async () => { throw new Error('sim: 请用 importChanges'); },
        modify: async (id, props) => { const c = self.#pcb().components.get(id); if (!c) throw new Error('器件不存在'); for (const k of ['x', 'y', 'rotation', 'layer', 'designator']) if (props[k] !== undefined) c[k] = props[k]; if (props.primitiveLock !== undefined) c.locked = props.primitiveLock; return c; },
        getAllPinsByPrimitiveId: async (id) => { const c = self.#pcb().components.get(id); return c ? c.pads.map((p) => new Pad(c, p)) : undefined; },
      },
      pcb_PrimitiveLine: { create: async (net, layer, x1, y1, x2, y2, width = 10) => { const l = new PcbLine(self.#pcb(), net, layer, x1, y1, x2, y2, width); self.#pcb().lines.set(l.id, l); return l; }, getAll: async (net, layer) => [...self.#pcb().lines.values()].filter((l) => (!net || l.net === net) && (layer === undefined || l.layer === layer)), delete: async (ids) => { for (const i of [].concat(ids)) self.#pcb().lines.delete(typeof i === 'string' ? i : i.id); return true; } },
      pcb_PrimitiveVia: { create: async (net, x, y, hole = 12, diameter = 24) => { const v = new PcbVia(self.#pcb(), net, x, y, hole, diameter); self.#pcb().vias.set(v.id, v); return v; }, getAll: async (net) => [...self.#pcb().vias.values()].filter((v) => !net || v.net === net), delete: async (ids) => { for (const i of [].concat(ids)) self.#pcb().vias.delete(typeof i === 'string' ? i : i.id); return true; } },
      pcb_PrimitivePour: { create: async (net, layer, poly) => { self.#pcb().pours.push({ id: nid('pour'), net, layer, pts: poly.pts }); return { getState_PrimitiveId: () => self.#pcb().pours.at(-1).id }; } },
      pcb_PrimitiveRegion: { create: async (layer, poly, rules, name) => { self.#pcb().regions.push({ id: nid('reg'), layer, rules, name, pts: poly.pts }); return { getState_PrimitiveId: () => self.#pcb().regions.at(-1).id }; } },
      pcb_PrimitiveString: { create: async (layer, x, y, text, _f, size = 45, _lw) => { const s = new PcbString(self.#pcb(), layer, x, y, text, size); self.#pcb().strings.set(s.id, s); return s; }, getAll: async (layer) => [...self.#pcb().strings.values()].filter((s) => layer === undefined || s.layer === layer) },
      pcb_Net: { getAllNets: async () => { const nets = new Map(); for (const c of self.#pcb().components.values()) for (const p of c.pads) if (p.net) { if (!nets.has(p.net)) nets.set(p.net, { net: p.net, padCount: 0 }); nets.get(p.net).padCount++; } return [...nets.values()]; }, getAllNetsName: async () => [...new Set([...self.#pcb().components.values()].flatMap((c) => c.pads.map((p) => p.net)).filter(Boolean))] },
      pcb_Layer: { getAllLayers: async () => self.#pcb().layers },
      pcb_Document: {
        importChanges: async () => { const pcb = self.#pcb(); const p = self.#proj(); const board = p.boards.find((b) => b.pcb?.uuid === pcb.uuid); const sch = board?.schematic?.pages.map((pg) => p.docs.get(pg.uuid)).filter(Boolean) || []; let added = 0, i = 0; for (const doc of sch) { const { nets, pinNet, rootName } = doc.computeNets(); for (const c of doc.components.values()) { if (c.type !== 'component' || !c.addIntoPcb) continue; let pc = [...pcb.components.values()].find((x) => x.designator === c.designator && c.designator); if (!pc) { const col = i % 10, row = Math.floor(i / 10); pc = new PcbComponent(pcb, c.dev, 1, -1500 + col * 500, -1500 + row * 400, 0, { designator: c.designator }); pcb.components.set(pc.id, pc); added++; i++; } pc.padNets = {}; for (const pin of c.pins) { const r = pinNet.get(`${c.id}:${pin.number}`); const n = rootName.get(r); pc.padNets[pin.number] = n && !n.startsWith('$') ? n : ''; } pc.schRef = c.id; } } self.note(`importChanges: +${added}`); return true; },
        save: async () => true, zoomToBoardOutline: async () => true,
        startAutoRouting: async (props) => { const job = { jobId: nid('job'), state: 'running', polls: 0, props: props || {} }; self.jobs.set(job.jobId, job); return { jobId: job.jobId }; },
        getAutoJobStatus: async (id) => { const j = self.jobs.get(id); if (!j) return null; j.polls++; if (j.polls >= 2) { if (j.state === 'running') { j.state = 'completed'; self.#autoRoute(j); } } return { jobId: j.jobId, state: j.state, progress: Math.min(100, j.polls * 50) }; },
        getAutoJobLog: async (id) => ({ logs: ['sim: routing done'], result: 'ok' }), cancelAutoJob: async (id) => { const j = self.jobs.get(id); if (j) j.state = 'canceled'; return true; },
        getRatlines: async () => { const pcb = self.#pcb(); const byNet = new Map(); for (const c of pcb.components.values()) for (const p of c.pads) if (p.net) byNet.set(p.net, (byNet.get(p.net) || 0) + 1); const routed = new Set([...pcb.lines.values()].map((l) => l.net)); const list = []; for (const [net, n] of byNet) if (!routed.has(net)) for (let i = 1; i < n; i++) list.push({ net }); return { list, total: list.length }; },
        beginCommandGroup: async (name) => ({ groupId: nid('grp'), name }), commitCommandGroup: async () => true, rollbackCommandGroup: async () => true, clearRouting: async () => { self.#pcb().lines.clear(); self.#pcb().vias.clear(); return true; },
        autoLayout: async () => ({ success: true, simulated: true }), fanout: async () => ({ success: 0, simulated: true }),
      },
      pcb_Drc: { check: async () => { const pcb = self.#pcb(); const o = pcb.outline(); const v = []; const comps = [...pcb.components.values()]; comps.forEach((c, i) => { const b = c.bbox(); if (o && (b.xMin < o.xMin || b.yMin < o.yMin || b.xMax > o.xMax || b.yMax > o.yMax)) v.push({ globalIndex: String(v.length), explanation: `器件 ${c.designator} 超出板框`, rule: 'BOARD_OUTLINE', primitives: [{ primitiveId: c.id, designator: c.designator, x: c.x, y: c.y, layer: c.layer }] }); for (const d of comps.slice(i + 1)) { if (d.layer !== c.layer) continue; const e = d.bbox(); if (b.xMin < e.xMax - 1 && e.xMin < b.xMax - 1 && b.yMin < e.yMax - 1 && e.yMin < b.yMax - 1) v.push({ globalIndex: String(v.length), explanation: `${c.designator} 与 ${d.designator} 重叠`, rule: 'COMPONENT_CLEARANCE', clearance: 0, minDistance: 0, primitives: [{ primitiveId: c.id, designator: c.designator, x: c.x, y: c.y, layer: c.layer }, { primitiveId: d.id, designator: d.designator, x: d.x, y: d.y, layer: d.layer }] }); } }); for (const c of comps) for (const p of c.pads) { if (p.net && ![...pcb.lines.values()].some((l) => l.net === p.net && Math.abs(l.x1 - p.x) < 30 && Math.abs(l.y1 - p.y) < 30)) v.push({ globalIndex: String(v.length), explanation: "Common", rule: "Common", errorType: "No Connection", obj1: String(p.number), obj1Type: "SMD Pad", primitives: [{ primitiveId: c.id, designator: c.designator, x: p.x, y: p.y, layer: c.layer }] }); }
return v; }, checkDetailed: async () => { const pcb = self.#pcb(); const o = pcb.outline(); const v = []; const comps = [...pcb.components.values()]; comps.forEach((c, i) => { const b = c.bbox(); if (o && (b.xMin < o.xMin || b.yMin < o.yMin || b.xMax > o.xMax || b.yMax > o.yMax)) v.push({ globalIndex: String(v.length), explanation: "器件 " + c.designator + " 超出板框", ruleName: "BOARD_OUTLINE", errorType: "Outline", primitives: [{ primitiveId: c.id, designator: c.designator }] }); for (const d of comps.slice(i + 1)) { if (d.layer !== c.layer) continue; const e = d.bbox(); if (b.xMin < e.xMax - 1 && e.xMin < b.xMax - 1 && b.yMin < e.yMax - 1 && e.yMin < b.yMax - 1) v.push({ globalIndex: String(v.length), explanation: c.designator + " 与 " + d.designator + " 重叠", ruleName: "COMPONENT_CLEARANCE", errorType: "Clearance", primitives: [{ primitiveId: c.id, designator: c.designator }, { primitiveId: d.id, designator: d.designator }] }); } }); return { state: v.length ? "failed" : "passed", totalCount: v.length, violations: v }; } },
      pcb_ManufactureData: {
        getGerberFile: async (name = 'pcb') => new MockFile([`Simulated Gerber package for ${name}`], `${name}_Gerber.zip`, 'application/zip'),
        getBomFile: async (name = 'bom', format = 'csv') => { const pcb = self.#pcb(); const g = new Map(); for (const c of pcb.components.values()) { if (!g.has(c.dev.lcsc)) g.set(c.dev.lcsc, { des: [], dev: c.dev, layer: c.layer }); g.get(c.dev.lcsc).des.push(c.designator); } const text = ['Designator,LCSC,Footprint,Layer,Qty', ...[...g.values()].map((v) => `${v.des.join(' ')},${v.dev.lcsc},${v.dev.footprint},${v.layer === 1 ? 'Top' : 'Bottom'},${v.des.length}`)].join('\n'); return new MockFile([text], `${name}.${format}`, 'text/csv'); },
        getPickAndPlaceFile: async (name = 'cpl', format = 'csv') => { const pcb = self.#pcb(); const text = ['Designator,Val,Package,Mid X,Mid Y,Layer,Rotation', ...[...pcb.components.values()].map((c) => `${c.designator},${c.dev.mpn},${c.dev.footprint},${(c.x / MM_TO_MIL).toFixed(4)},${(-c.y / MM_TO_MIL).toFixed(4)},${c.layer === 1 ? 'Top' : 'Bottom'},${c.rotation}`)].join('\n'); return new MockFile([text], `${name}.${format}`, 'text/csv'); },
        get3DFile: async (name = 'pcb') => new MockFile([`ISO-10303-21 simulated step ${name}`], `${name}.step`, 'application/step'), getPdfFile: async (name = 'pcb') => new MockFile([`%PDF-1.4 simulated pcb ${name}`], `${name}.pdf`, 'application/pdf'),
        getPngFile: async (name = 'pcb') => new MockFile([self.#render()], `${name}.png`, 'image/png'), getInteractiveBomFile: async (name = 'ibom') => new MockFile([`<html>sim ibom</html>`], `${name}.html`, 'text/html'), getNetlistFile: async (name = 'net') => new MockFile(['sim netlist'], `${name}.net`, 'text/plain'),
        getPcbOrderUrl: async () => 'https://www.jlc.com/', getSmtComponentsOrderUrl: async () => 'https://www.jlc.com/', getComponentsOrderUrl: async () => 'https://www.szlcsc.com/', getLayoutOrderUrl: async () => undefined, get3DShellOrderUrl: async () => undefined,
      },
    };
  }

  #autoRoute(job) {
    const pcb = this.active?.type === 'pcb' ? this.active.doc : [...(this.current?.pcbs.values() || [])][0];
    if (!pcb) return;
    const byNet = new Map();
    for (const c of pcb.components.values()) for (const p of c.pads) if (p.net) { if (!byNet.has(p.net)) byNet.set(p.net, []); byNet.get(p.net).push(p); }
    const widthByClass = job.props?.engineConfig?.classes || [];
    for (const [net, pads] of byNet) { const w = widthByClass.find((c) => (c.nets || []).includes(net))?.width || (/^(GND|VCC|5V|3V3|VBUS|VIN)/i.test(net) ? 24 : 10); for (let i = 1; i < pads.length; i++) { const a = pads[i - 1], b = pads[i]; const l1 = new PcbLine(pcb, net, 1, a.x, a.y, b.x, a.y, w); pcb.lines.set(l1.id, l1); if (a.y !== b.y) { const l2 = new PcbLine(pcb, net, 1, b.x, a.y, b.x, b.y, w); pcb.lines.set(l2.id, l2); } } }
  }

  #render() {
    if (this.active?.type === 'sch') return this.#renderSch(this.active.doc);
    if (this.active?.type === 'pcb') return this.#renderPcb(this.active.doc);
    const r = new Raster(640, 400, '#ffffff'); r.text(320, 200, 'NO DOCUMENT (SIM)', '#999999', 2, 'cc'); return r.toPng();
  }
  #svg() { return '<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="20">simulated</text></svg>'; }
  #renderSch(doc) {
    const comps = [...doc.components.values()];
    const xs = comps.flatMap((c) => [c.x]), ys = comps.flatMap((c) => [c.y]);
    const x0 = Math.min(0, ...xs) - 300, y0 = Math.min(0, ...ys) - 300, x1 = Math.max(0, ...xs) + 300, y1 = Math.max(0, ...ys) + 300;
    const W = 1280, H = 800, s = Math.min(W / (x1 - x0), H / (y1 - y0));
    const tx = (x) => Math.round((x - x0) * s), ty = (y) => Math.round(H - (y - y0) * s);
    const r = new Raster(W, H, '#fbfbff');
    for (let gx = 0; gx < W; gx += 20) for (let gy = 0; gy < H; gy += 20) r.set(gx, gy, [225, 228, 240]);
    for (const w of doc.wires.values()) { const pts = []; for (let i = 0; i + 1 < w.points.length; i += 2) pts.push([tx(w.points[i]), ty(w.points[i + 1])]); if (pts.length) r.polyline(pts, w.net ? '#2563eb' : '#3b82f6', 2); if (w.net) r.text(pts[0][0] + 4, pts[0][1] - 10, w.net, '#1d4ed8', 1); }
    for (const c of comps) {
      if (c.type !== 'component') { r.circle(tx(c.x), ty(c.y), 5, '#b91c1c'); r.text(tx(c.x) + 8, ty(c.y) - 4, c.net || '', '#b91c1c', 1); continue; }
      const body = BODY(c.dev.symbol, c.dev); const bw = body.w * s, bh = body.h * s; const bx0 = tx(c.x) - bw / 2, by0 = ty(c.y) - bh / 2; r.rect(bx0, by0, bw, bh, '#7c3aed', 2);
      for (const p of c.pins) { const ex = Math.max(bx0, Math.min(bx0 + bw, tx(p.x))), ey = Math.max(by0, Math.min(by0 + bh, ty(p.y))); r.line(tx(p.x), ty(p.y), ex, ey, '#6b7280', 1); r.circle(tx(p.x), ty(p.y), 2, '#111827'); r.text(tx(p.x) + (p.x < c.x ? -24 : 4), ty(p.y) - 3, p.number, '#374151', 1); }
      r.text(tx(c.x), by0 - 12, `${c.designator || '?'}`, '#111827', 1, 'cb'); r.text(tx(c.x), by0 + bh + 4, c.dev.mpn, '#6b21a8', 1, 'ct');
    }
    for (const l of doc.labels) r.text(tx(l.x) + 4, ty(l.y) - 10, l.net, '#059669', 1);
    r.text(12, 12, 'SIMULATED SCHEMATIC', '#9ca3af', 1);
    return r.toPng();
  }
  #renderPcb(pcb) {
    const o = pcb.outline() || { xMin: -2000, yMin: -2000, xMax: 4000, yMax: 3000 };
    const W = 1280, H = 800, pad = 60, s = Math.min((W - 2 * pad) / (o.xMax - o.xMin), (H - 2 * pad) / (o.yMax - o.yMin));
    const tx = (x) => Math.round(pad + (x - o.xMin) * s), ty = (y) => Math.round(H - pad - (y - o.yMin) * s);
    const r = new Raster(W, H, '#0f172a');
    r.fill(tx(o.xMin), ty(o.yMax), (o.xMax - o.xMin) * s, (o.yMax - o.yMin) * s, '#14532d'); r.rect(tx(o.xMin), ty(o.yMax), (o.xMax - o.xMin) * s, (o.yMax - o.yMin) * s, '#fde68a', 2);
    for (const z of pcb.regions) { const nums = z.pts.filter((v) => typeof v === 'number'); if (nums.length >= 4) { const b = polyBounds(nums); r.fill(tx(b.xMin), ty(b.yMax), (b.xMax - b.xMin) * s, (b.yMax - b.yMin) * s, [239, 68, 68, 110]); } }
    for (const z of pcb.pours) { const nums = z.pts.filter((v) => typeof v === 'number'); if (nums.length >= 4) { const b = polyBounds(nums); r.fill(tx(b.xMin), ty(b.yMax), (b.xMax - b.xMin) * s, (b.yMax - b.yMin) * s, [30, 120, 80, 255]); } }
    for (const l of pcb.lines.values()) r.line(tx(l.x1), ty(l.y1), tx(l.x2), ty(l.y2), l.layer === 1 ? '#f59e0b' : '#38bdf8', Math.max(1, Math.round(l.width * s)));
    for (const v of pcb.vias.values()) r.circle(tx(v.x), ty(v.y), Math.max(2, (v.diameter / 2) * s), '#e5e7eb');
    for (const c of pcb.components.values()) { const b = c.bbox(); r.fill(tx(b.xMin), ty(b.yMax), (b.xMax - b.xMin) * s, (b.yMax - b.yMin) * s, c.layer === 1 ? '#1f2937' : '#374151'); r.rect(tx(b.xMin), ty(b.yMax), (b.xMax - b.xMin) * s, (b.yMax - b.yMin) * s, c.layer === 1 ? '#9ca3af' : '#64748b', 1); for (const p of c.pads) r.fill(tx(p.x) - (p.w * MM_TO_MIL * s) / 2, ty(p.y) - (p.h * MM_TO_MIL * s) / 2, p.w * MM_TO_MIL * s, p.h * MM_TO_MIL * s, '#eab308'); r.text(tx(c.x), ty(c.y), c.designator, '#ffffff', 1, 'cc'); }
    r.text(12, 12, 'SIMULATED PCB', '#94a3b8', 1);
    return r.toPng();
  }
}
