// ⚡ 电小樱 · 常用器件引脚速查（confidence: 'high' = 广为流传且多次核对；'reference' = 以实际符号为准）
// 这些数据用于“生成前的预检查”：AI 写连线前可以先查引脚名，再由 sch_place_block 用真实符号二次校验。

export const PINOUTS = [
  {
    id: 'ams1117-sot223', part: 'AMS1117-3.3 / AMS1117-ADJ', package: 'SOT-223', lcsc: 'C6186', confidence: 'high',
    pins: [{ n: 1, name: 'GND/ADJ', fn: '地或调整脚' }, { n: 2, name: 'VOUT', fn: '输出（与 tab 相连）' }, { n: 3, name: 'VIN', fn: '输入' }, { n: 'tab', name: 'VOUT', fn: '散热片=输出' }],
    notes: ['压差 1.1~1.3V，最大 1A，需要输出电容 ≥22uF（钽/陶瓷）保证稳定', '5V→3.3V@0.5A 发热 ≈0.85W，tab 必须铺铜'],
  },
  {
    id: 'stm32f103c8t6-lqfp48', part: 'STM32F103C8T6', package: 'LQFP48', lcsc: 'C8734', confidence: 'reference',
    pins: [
      { n: 1, name: 'VBAT' }, { n: 2, name: 'PC13' }, { n: 3, name: 'PC14' }, { n: 4, name: 'PC15' }, { n: 5, name: 'PD0/OSC_IN' }, { n: 6, name: 'PD1/OSC_OUT' }, { n: 7, name: 'NRST' }, { n: 8, name: 'VSSA' }, { n: 9, name: 'VDDA' },
      { n: 10, name: 'PA0' }, { n: 11, name: 'PA1' }, { n: 12, name: 'PA2' }, { n: 13, name: 'PA3' }, { n: 14, name: 'PA4' }, { n: 15, name: 'PA5' }, { n: 16, name: 'PA6' }, { n: 17, name: 'PA7' }, { n: 18, name: 'PB0' }, { n: 19, name: 'PB1' }, { n: 20, name: 'PB2/BOOT1' }, { n: 21, name: 'PB10' }, { n: 22, name: 'PB11' }, { n: 23, name: 'VSS' }, { n: 24, name: 'VDD' },
      { n: 25, name: 'PB12' }, { n: 26, name: 'PB13' }, { n: 27, name: 'PB14' }, { n: 28, name: 'PB15' }, { n: 29, name: 'PA8' }, { n: 30, name: 'PA9' }, { n: 31, name: 'PA10' }, { n: 32, name: 'PA11' }, { n: 33, name: 'PA12' }, { n: 34, name: 'PA13' }, { n: 35, name: 'VSS' }, { n: 36, name: 'VDD' },
      { n: 37, name: 'PA14' }, { n: 38, name: 'PA15' }, { n: 39, name: 'PB3' }, { n: 40, name: 'PB4' }, { n: 41, name: 'PB5' }, { n: 42, name: 'PB6' }, { n: 43, name: 'PB7' }, { n: 44, name: 'BOOT0' }, { n: 45, name: 'PB8' }, { n: 46, name: 'PB9' }, { n: 47, name: 'VSS' }, { n: 48, name: 'VDD' },
    ],
    notes: ['SWD: PA13=SWDIO, PA14=SWCLK', 'I2C1: PB6=SCL, PB7=SDA；SPI1: PA5/6/7；USART1: PA9=TX, PA10=RX'],
  },
  {
    id: 'ch340c-sop16', part: 'CH340C', package: 'SOP-16', lcsc: 'C84681', confidence: 'reference',
    pins: [{ n: 1, name: 'GND' }, { n: 2, name: 'TXD' }, { n: 3, name: 'RXD' }, { n: 4, name: 'V3' }, { n: 5, name: 'UD+' }, { n: 6, name: 'UD-' }, { n: 15, name: 'DTR#' }, { n: 16, name: 'VCC' }],
    notes: ['CH340C 内置晶振，无需外接', 'V3 接 0.1uF 到地（3.3V 供电时 V3 与 VCC 相连）', '其余脚为流控信号，可悬空'],
  },
  {
    id: 'usb-c-16p', part: 'USB-C 16P 母座 (TYPE-C-31-M-12)', package: 'USB-C-16P', lcsc: 'C165948', confidence: 'reference',
    pins: [{ name: 'VBUS', pads: 'A4,A9,B4,B9' }, { name: 'GND', pads: 'A1,A12,B1,B12' }, { name: 'CC1', pads: 'A5' }, { name: 'CC2', pads: 'B5' }, { name: 'D+', pads: 'A6,B6' }, { name: 'D-', pads: 'A7,B7' }, { name: 'SBU1', pads: 'A8' }, { name: 'SBU2', pads: 'B8' }],
    notes: ['16P 不含高速 TX/RX；受电端 CC1/CC2 各 5.1k', '不同厂家的符号命名不同（有的按 A1..B12 分脚）——按名称解析失败时读取真实引脚表'],
  },
  {
    id: 'esp32-c3', part: 'ESP32-C3 (MINI-1 / WROOM-02)', package: 'module', confidence: 'reference',
    pins: [{ name: 'GPIO2', note: 'strapping' }, { name: 'GPIO8', note: 'strapping' }, { name: 'GPIO9', note: 'strapping/BOOT' }, { name: 'GPIO18', note: 'USB D-' }, { name: 'GPIO19', note: 'USB D+' }, { name: 'GPIO20', note: 'UART0 RX' }, { name: 'GPIO21', note: 'UART0 TX' }, { name: 'EN', note: '复位' }],
    notes: ['strapping 脚上电电平决定启动模式，勿接强下拉/大电容', '模组天线区板下禁止铺铜/走线'],
  },
  {
    id: 'nmos-ao3400a', part: 'AO3400A (N-MOS)', package: 'SOT-23', lcsc: 'C20917', confidence: 'high',
    pins: [{ n: 1, name: 'G' }, { n: 2, name: 'S' }, { n: 3, name: 'D' }], notes: ['Vgs(th) 高阈值版本注意 3.3V 驱动是否完全导通'],
  },
  {
    id: 'ss34-sma', part: 'SS34 肖特基', package: 'SMA', lcsc: 'C8678', confidence: 'reference',
    pins: [{ n: 1, name: 'K(阴极)' }, { n: 2, name: 'A(阳极)' }], notes: ['丝印横线端为阴极'],
  },
];

export const PASSIVE_PACKAGES = {
  '0201': { wMm: 0.6, hMm: 0.3, power: '1/20W' }, '0402': { wMm: 1.0, hMm: 0.5, power: '1/16W' }, '0603': { wMm: 1.6, hMm: 0.8, power: '1/10W' }, '0805': { wMm: 2.0, hMm: 1.25, power: '1/8W' }, '1206': { wMm: 3.2, hMm: 1.6, power: '1/4W' }, '1210': { wMm: 3.2, hMm: 2.5, power: '1/2W' },
};

/** 由位号前缀推断器件类别（用于布局/线宽/电流估算） */
export function classifyByDesignator(des) {
  const p = String(des || '').match(/^[A-Za-z]+/)?.[0].toUpperCase() || '';
  const map = { R: 'resistor', C: 'capacitor', L: 'inductor', D: 'diode', LED: 'led', Q: 'transistor', U: 'ic', IC: 'ic', Y: 'crystal', X: 'xtal', J: 'connector', P: 'connector', CN: 'connector', SW: 'switch', S: 'switch', F: 'fuse', FB: 'ferrite', TP: 'testpoint', K: 'relay', M: 'motor', BZ: 'buzzer', BT: 'battery', ANT: 'antenna', RV: 'varistor', TVS: 'esd' };
  return map[p] || (p.length > 1 ? map[p.slice(0, 1)] || 'other' : 'other');
}

export function searchPinouts(q) {
  const s = String(q || '').toLowerCase();
  if (!s) return PINOUTS.map(({ pins, ...rest }) => rest);
  return PINOUTS.filter((p) => [p.part, p.package, p.lcsc, p.id].join(' ').toLowerCase().includes(s) || p.pins.some((x) => String(x.name).toLowerCase().includes(s)));
}
