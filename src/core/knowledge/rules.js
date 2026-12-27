// ⚡ 电小樱 · 工艺规则 / 成本模型 / 设计检查清单
// 来源：嘉立创（JLCPCB/嘉立创下单助手）公开工艺参数的常见值。标注 reference 的请在下单前到官网核对最新值。
import { mmToMil } from '../util.js';

export const JLC_CAPABILITY = {
  _source: '嘉立创工艺能力（2025 常见值，reference；下单前以官网为准）',
  minTraceWidthMil: 6, minSpaceMil: 6, // 经济型 6/6mil；精密可到 3.5/3.5
  minViaDrillMm: 0.3, minViaDiameterMm: 0.6, // 常规 0.3/0.6；激光微孔 0.15/0.2 需加价
  minHoleToHoleMm: 0.5,
  copperToEdgeMm: 0.3, // 铜到板边 ≥0.3mm（推荐 0.5）
  minBoardMm: 10, maxBoardMm: 500,
  thicknessOptionsMm: [0.8, 1.0, 1.2, 1.6, 2.0],
  minSilkTextMm: 0.8, minSilkLineWidthMm: 0.15, // 丝印文字最小高/宽（实际建议 ≥1mm/0.2mm）
  minSmtPackage: '0201',
  minAnnularRingMm: 0.13,
  layers: [1, 2, 4, 6, 8],
  castellated: true,
};

/** SMT 贴片费用模型（嘉立创“经济型”常见规则，reference） */
export const SMT_COST = {
  _source: '嘉立创 SMT 经济型计费参考（会变动，下单前核对）',
  setupFeeCny: 50, // 工程费（5 片起贴常见为 ¥50）
  basicPartLoading: 0, // 基础库器件不打件费（按焊点计价另算）
  extendedPartLoadingCny: 3, // 扩展库器件：每种 ¥3 上料费
  extendedMinQuantity: 20, // 扩展库器件常要求 ≥20 个/种，不足按 20 计
  stencilFeeCny: 30,
};

/** PCB 价格粗估（5×10cm 以内 2 层最常见档位，reference） */
export function estimatePcbCost({ sizeMm: { w, h } = {}, layers = 2, qty = 5, color = 'green', thickness = 1.6 }) {
  const area = (w || 50) * (h || 50);
  let base = qty >= 5 ? 30 : 0; // 常见活动价：5 片 ¥30 左右（含税另计）
  if (area > 100 * 100) base *= Math.ceil(area / 10000);
  if (layers === 4) base = Math.max(base, 100 * Math.ceil(qty / 5));
  if (layers >= 6) base = Math.max(base, 300 * Math.ceil(qty / 5));
  const extras = (color !== 'green' ? 0 : 0) + (thickness !== 1.6 ? 0 : 0);
  return { estimateCny: base + extras, note: '粗略估算，仅用于比较方案；以下单页实时价格为准' };
}

/** 常见设计规则模板（线宽/间距 via），用于 auto_design 的 engineConfig */
export const RULE_TEMPLATES = {
  default_2layer: { traceMil: 10, powerMil: 24, clearanceMil: 8, viaHoleMil: 12, viaDiaMil: 24, classes: [{ name: 'PWR', nets: [], width: 24 }, { name: 'SIG', nets: [], width: 10 }] },
  compact_2layer: { traceMil: 8, powerMil: 20, clearanceMil: 6, viaHoleMil: 10, viaDiaMil: 22 },
  heavy_power: { traceMil: 12, powerMil: 60, clearanceMil: 10, viaHoleMil: 16, viaDiaMil: 32 },
};

/** 走线载流判据：使用 IPC-2221（见 calc_trace_width / calc_current_density），默认允许温升 */
export const TRACE_TEMP_RISE_C = 10;

/** 网络“角色”识别：用于布局/线宽/电流估算 */
export function classifyNet(name) {
  const n = String(name || '').toUpperCase();
  if (/^(GND|AGND|PGND|DGND|VSS|Earth|Earth_GND|PGND)/.test(n)) return { role: 'ground', power: true, current: 0.5 };
  if (/^(VCC|VDD|3V3|3\.3V|5V|VBUS|VIN|12V|24V|VBAT|AVDD|DVDD|VDDA)/.test(n)) return { role: 'power', power: true, current: 0.5 };
  if (/^(SDA|SCL)/.test(n)) return { role: 'i2c', power: false };
  if (/^(USB_|DP|DM|D\+|D-)/.test(n)) return { role: 'usb', power: false, differential: true };
  if (/^(XTAL|OSC)/.test(n)) return { role: 'clock', power: false };
  if (/^(SWD|SWCLK|SWDIO|TCK|TMS|TDI|TDO|NRST|RST|RESET|BOOT|EN)/.test(n)) return { role: 'debug', power: false };
  if (/^(UART|TX|RX|U[0-9]_TXD|U[0-9]_RXD|USART)/.test(n)) return { role: 'uart', power: false };
  if (/^(MISO|MOSI|SCK|CS|SS|SPI)/.test(n)) return { role: 'spi', power: false };
  if (/^(PWM|MOTOR|LED|BUZ)/.test(n)) return { role: 'drive', power: false };
  return { role: 'signal', power: false };
}

/** 设计评审清单（规则型检查项，AI 评审会叠加在这些结果之上） */
export const REVIEW_CHECKLIST = [
  { id: 'power_decoupling', severity: 'error', text: '每个 IC 电源引脚附近是否有 100nF 去耦？' },
  { id: 'pullup_i2c', severity: 'error', text: 'I2C 的 SDA/SCL 是否有上拉（4.7k/10k）？' },
  { id: 'pullup_reset', severity: 'warn', text: '复位脚是否有上拉/滤波（或确认使用内部）？' },
  { id: 'boot_config', severity: 'warn', text: 'BOOT0/启动选择脚是否有确定电平？' },
  { id: 'usb_cc', severity: 'error', text: 'USB-C 受电端 CC1/CC2 是否各 5.1k 下拉？' },
  { id: 'esd', severity: 'warn', text: '对外接口（USB/UART 排针）是否有 ESD 保护？' },
  { id: 'xtal_keepout', severity: 'warn', text: '晶振下方是否禁止走线并包地？' },
  { id: 'test_points', severity: 'info', text: '关键电源/信号是否有测试点？' },
  { id: 'power_budget', severity: 'warn', text: '电源预算：LDO/DCDC 的功耗与发热是否可接受？' },
  { id: 'silkscreen', severity: 'info', text: '丝印是否标注版本号、接口定义、极性？' },
  { id: 'mounting', severity: 'info', text: '安装孔与板边连接器位置是否确认？' },
];

export const FAB_CHECKS = [
  { id: 'outline_closed', label: '板框闭合且仅一条' },
  { id: 'min_size', label: '板尺寸在 10×10mm ~ 500×500mm 之间' },
  { id: 'copper_to_edge', label: '铜到板边 ≥0.3mm' },
  { id: 'min_trace', label: '线宽 ≥6mil、间距 ≥6mil' },
  { id: 'min_via', label: '过孔 ≥0.3/0.6mm（孔/外径）' },
  { id: 'silk_text', label: '丝印文字 ≥0.8mm 高（建议 ≥1mm）' },
  { id: 'no_zero_drills', label: '无 0 孔径/非金属化异常' },
  { id: 'unrouted', label: '无未布线网络（飞线为 0）' },
  { id: 'drc_clean', label: 'DRC 零错误' },
  { id: 'layer_count', label: '层数与下单一致（2/4 层）' },
];

export const MM = { mil: mmToMil(1) };
