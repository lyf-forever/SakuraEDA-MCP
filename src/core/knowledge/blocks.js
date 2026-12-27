// ⚡ 电小樱 · 知识库 / 电路积木（Circuit Blocks）
// 设计原则：
//   1. 积木里的 IC 引脚尽量用“引脚名”（pin:'VIN'）引用，放置后 sch_place_block 会用真实符号的引脚表
//      按 名称→编号 解析；解析不到就报告实际引脚表让 AI 调整——避免“背错引脚号”接错线。
//   2. 器件的 C 编号带 verified 标记：true=来自官方文档/接口实测；false=参考值，下单前务必 part_search 核实。
//   3. 坐标为原理图单位（10mil）；位置只是“初始摆法”，之后可用 sch_auto_layout 整理。

const P = (ref, role, lcsc, value, footprint, note, verified = false) => ({ ref, role, lcsc, value, footprint, note, verified });

export const POWER_NETS = new Set(['GND', 'VCC', 'VDD', '3V3', '3.3V', '5V', '5VA', 'VIN', 'VBUS', 'VDDA', 'AVDD', 'DVDD', 'VBAT', '12V', '3V3_AUX', 'AGND', 'PGND', 'VSS', 'V+']);
export const isPowerNet = (n) => POWER_NETS.has(String(n || '').toUpperCase().replace(/^NET-/i, '')) || /^(VCC|VDD|GND|VBUS|VIN|\d+(\.\d+)?V)/i.test(String(n || ''));

export const BLOCKS = [
  {
    id: 'led_indicator', name: 'LED 指示灯', emoji: '💡', category: 'basic', confidence: 'high',
    description: '电源 → 限流电阻 → LED → GND。最经典的板载状态指示。',
    params: { vcc: { default: '3V3', desc: '电源网络名' }, current: { default: '5mA', desc: '目标电流' }, vled: { default: '2.0V', desc: 'LED 正向压降' }, color: { default: 'red', desc: 'red|green|blue|yellow|white' } },
    parts: [P('R', 'resistor', 'C21190', '1k', '0603', '限流电阻', true), P('D', 'led', 'C2286', 'Red', '0603', '指示灯', false)],
    layout: [{ ref: 'R', dx: 0, dy: 0, rotation: 0 }, { ref: 'D', dx: 320, dy: 0, rotation: 0 }],
    nets: [
      { name: '{vcc}', pins: [{ ref: 'R', pin: 1 }] },
      { name: 'LED_A', pins: [{ ref: 'R', pin: 2 }, { ref: 'D', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'D', pin: 2 }] },
    ],
    pcbHints: { D: { near: 'board-edge', silkscreen: true, label: 'LED' }, R: { near: 'D' } },
    notes: ['R = (Vcc − Vf) / I；3.3V / 2.0V / 5mA ≈ 260Ω → 取 270Ω 或 1k(低亮省电)', 'LED 靠板边放，丝印标注功能，别被外壳挡住'],
  },
  {
    id: 'voltage_divider', name: '电阻分压', emoji: '🔋', category: 'basic', confidence: 'high',
    description: 'R1 上、R2 下的经典分压，用于 ADC 采样 / 电平粗略转换。',
    params: { vin: { default: 'VIN', desc: '输入网络' }, vout: { default: 'ADC_IN', desc: '输出网络' }, r1: { default: '10k' }, r2: { default: '10k' } },
    parts: [P('R1', 'resistor', 'C25804', '10k', '0603', '上臂', true), P('R2', 'resistor', 'C25804', '10k', '0603', '下臂', true)],
    layout: [{ ref: 'R1', dx: 0, dy: 0, rotation: 90 }, { ref: 'R2', dx: 0, dy: -320, rotation: 90 }],
    nets: [
      { name: '{vin}', pins: [{ ref: 'R1', pin: 1 }] },
      { name: '{vout}', pins: [{ ref: 'R1', pin: 2 }, { ref: 'R2', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'R2', pin: 2 }] },
    ],
    pcbHints: { R1: { near: 'R2' }, R2: { near: 'R1' } },
    notes: ['Vout = Vin·R2/(R1+R2)', 'ADC 采样时注意输入阻抗：分压输出阻抗建议 < 10kΩ，或加 100nF 滤波'],
  },
  {
    id: 'rc_lowpass', name: 'RC 低通滤波', emoji: '🌊', category: 'basic', confidence: 'high',
    description: '串联 R + 对地 C，截止频率 fc = 1/(2πRC)。',
    params: { input: { default: 'SIG_IN' }, output: { default: 'SIG_OUT' }, r: { default: '1k' }, c: { default: '100nF' } },
    parts: [P('R', 'resistor', 'C21190', '1k', '0603', '串联电阻', true), P('C', 'capacitor', 'C14663', '100nF', '0603', '滤波电容', true)],
    layout: [{ ref: 'R', dx: 0, dy: 0 }, { ref: 'C', dx: 320, dy: -200, rotation: 90 }],
    nets: [
      { name: '{input}', pins: [{ ref: 'R', pin: 1 }] },
      { name: '{output}', pins: [{ ref: 'R', pin: 2 }, { ref: 'C', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'C', pin: 2 }] },
    ],
    pcbHints: { C: { near: 'R' } },
    notes: ['fc = 1/(2πRC)：1k + 100nF ≈ 1.59kHz', '放在接收端附近，C 的地回流路径要短'],
  },
  {
    id: 'ldo_3v3', name: 'LDO 3.3V 稳压 (AMS1117)', emoji: '⚡', category: 'power', confidence: 'high',
    description: 'AMS1117-3.3 + 输入 10uF + 输出 22uF，5V→3.3V，最大 1A。',
    params: { vin: { default: '5V' }, vout: { default: '3V3' }, cin: { default: '10uF' }, cout: { default: '22uF' } },
    parts: [P('U', 'ldo', 'C6186', 'AMS1117-3.3', 'SOT-223', '线性稳压器', true), P('C1', 'capacitor', 'C15850', '10uF', '0603', '输入电容', false), P('C2', 'capacitor', 'C45783', '22uF', '0805', '输出电容', false)],
    layout: [{ ref: 'U', dx: 600, dy: 0 }, { ref: 'C1', dx: 0, dy: -200, rotation: 90 }, { ref: 'C2', dx: 1200, dy: -200, rotation: 90 }],
    nets: [
      { name: '{vin}', pins: [{ ref: 'U', pin: 'VIN' }, { ref: 'C1', pin: 1 }] },
      { name: '{vout}', pins: [{ ref: 'U', pin: 'VOUT' }, { ref: 'C2', pin: 1 }] },
      { name: 'GND', pins: [{ ref: 'U', pin: 'GND' }, { ref: 'C1', pin: 2 }, { ref: 'C2', pin: 2 }] },
    ],
    pcbHints: { U: { thermal: true }, C1: { near: 'U', pin: 'VIN' }, C2: { near: 'U', pin: 'VOUT' } },
    notes: ['压差 × 电流 = 发热：5V→3.3V @500mA 要散掉 0.85W，SOT-223 的 tab 要铺铜', '输入输出电容紧贴引脚，地回流最短', 'AMS1117 SOT-223：1=GND 2=VOUT 3=VIN（tab=VOUT）'],
  },
  {
    id: 'decoupling_bank', name: '去耦电容组', emoji: '🧯', category: 'power', confidence: 'high',
    description: '每个电源脚一颗 100nF + 一个 10uF 大电容，电源净化的标配。',
    params: { vcc: { default: '3V3' }, count: { default: 4, desc: '100nF 数量' } },
    parts: [P('C1', 'capacitor', 'C14663', '100nF', '0603', '去耦 ×N', true), P('CB', 'capacitor', 'C15850', '10uF', '0603', '储能大电容', false)],
    expand: (p) => [...Array.from({ length: Number(p.count) || 4 }, (_, i) => ({ ref: `C${i + 1}`, role: 'capacitor', lcsc: 'C14663', value: '100nF', footprint: '0603', note: '去耦', verified: true, dx: (i % 4) * 200, dy: i < 4 ? 0 : -200 })), { ref: 'CB', role: 'capacitor', lcsc: 'C15850', value: '10uF', footprint: '0603', note: '储能', verified: false, dx: 900, dy: 0 }],
    nets: [{ name: '{vcc}', pins: [{ ref: 'C*', pin: 1 }, { ref: 'CB', pin: 1 }] }, { name: 'GND', pins: [{ ref: 'C*', pin: 2 }, { ref: 'CB', pin: 2 }] }],
    pcbHints: { 'C*': { near: 'IC-power-pin' }, CB: { near: 'power-inlet' } },
    notes: ['100nF 贴每个 IC 的电源脚，10uF 放在电源入口', '值不必纠结：0.1uF 陶瓷 + 10uF 钽/陶瓷是万能组合'],
  },
  {
    id: 'rc_reset', name: 'RC 复位电路', emoji: '🔄', category: 'mcu', confidence: 'high',
    description: '10k 上拉 + 100nF 对地，上电复位延时；可选按键复位。',
    params: { vcc: { default: '3V3' }, rst: { default: 'NRST' }, button: { default: true } },
    parts: [P('R', 'resistor', 'C25804', '10k', '0603', '上拉', true), P('C', 'capacitor', 'C14663', '100nF', '0603', '复位延时', true), P('SW', 'switch', 'C221909', 'RESET', '3x4', '复位按键(可选)', false)],
    layout: [{ ref: 'R', dx: 0, dy: 300, rotation: 90 }, { ref: 'C', dx: 0, dy: -300, rotation: 90 }, { ref: 'SW', dx: 300, dy: -300 }],
    nets: [
      { name: '{vcc}', pins: [{ ref: 'R', pin: 1 }] },
      { name: '{rst}', pins: [{ ref: 'R', pin: 2 }, { ref: 'C', pin: 1 }, { ref: 'SW', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'C', pin: 2 }, { ref: 'SW', pin: 2 }] },
    ],
    pcbHints: { C: { near: 'MCU-NRST' }, SW: { near: 'board-edge' } },
    notes: ['很多 MCU 内置上拉与复位滤波，可省 R/C 只留按键', '按键到 MCU 的走线远离高频信号'],
  },
  {
    id: 'crystal_unit', name: '晶振负载电容', emoji: '🕒', category: 'mcu', confidence: 'high',
    description: '无源晶振 + 两颗负载电容（CL=(C1·C2)/(C1+C2)+Cstray）。',
    params: { freq: { default: '8MHz' }, cl: { default: '12pF' }, net_in: { default: 'OSC_IN' }, net_out: { default: 'OSC_OUT' } },
    parts: [P('Y', 'crystal', 'C115962', '8MHz', '5032', '无源晶振', false), P('C1', 'capacitor', 'C1653', '18pF', '0603', '负载电容 1', false), P('C2', 'capacitor', 'C1653', '18pF', '0603', '负载电容 2', false)],
    layout: [{ ref: 'Y', dx: 300, dy: 0 }, { ref: 'C1', dx: 0, dy: -260, rotation: 90 }, { ref: 'C2', dx: 600, dy: -260, rotation: 90 }],
    nets: [
      { name: '{net_in}', pins: [{ ref: 'Y', pin: 1 }, { ref: 'C1', pin: 1 }], wire: true },
      { name: '{net_out}', pins: [{ ref: 'Y', pin: 3 }, { ref: 'C2', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'C1', pin: 2 }, { ref: 'C2', pin: 2 }, { ref: 'Y', pin: 2 }, { ref: 'Y', pin: 4 }] },
    ],
    pcbHints: { Y: { near: 'MCU-OSC', keepout: true }, C1: { near: 'Y' }, C2: { near: 'Y' } },
    notes: ['CL=12pF、Cstray≈3pF → C1=C2=18pF', '晶振下方所有层禁止走线，包地并单点接地'],
  },
  {
    id: 'button_input', name: '按键输入', emoji: '🔘', category: 'input', confidence: 'high',
    description: '按键对地 + 10k 上拉（或用内部上拉）+ 可选 100nF 硬件消抖。',
    params: { vcc: { default: '3V3' }, net: { default: 'KEY' }, pullup: { default: true }, debounceCap: { default: true } },
    parts: [P('SW', 'switch', 'C221909', 'KEY', '3x4', '轻触按键', false), P('R', 'resistor', 'C25804', '10k', '0603', '上拉', true), P('C', 'capacitor', 'C14663', '100nF', '0603', '消抖', true)],
    layout: [{ ref: 'SW', dx: 300, dy: 0 }, { ref: 'R', dx: 0, dy: 300, rotation: 90 }, { ref: 'C', dx: 0, dy: -300, rotation: 90 }],
    nets: [
      { name: '{vcc}', pins: [{ ref: 'R', pin: 1 }] },
      { name: '{net}', pins: [{ ref: 'SW', pin: 1 }, { ref: 'R', pin: 2 }, { ref: 'C', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'SW', pin: 2 }, { ref: 'C', pin: 2 }] },
    ],
    pcbHints: { SW: { near: 'board-edge', silkscreen: true } },
    notes: ['按键放板边方便按压，旁边丝印标注功能', '长走线按键建议加 100nF + 串 100Ω 防 ESD'],
  },
  {
    id: 'i2c_bus', name: 'I2C 总线上拉', emoji: '🔗', category: 'interface', confidence: 'high',
    description: 'SDA/SCL 各一颗 4.7k 上拉，带排针引出。',
    params: { vcc: { default: '3V3' }, rp: { default: '4.7k' }, header: { default: true } },
    parts: [P('R1', 'resistor', 'C23162', '4.7k', '0603', 'SDA 上拉', false), P('R2', 'resistor', 'C23162', '4.7k', '0603', 'SCL 上拉', false), P('J', 'header', 'C27450', 'HDR-1x4', '2.54mm', 'I2C 接口', false)],
    layout: [{ ref: 'R1', dx: 0, dy: 200, rotation: 90 }, { ref: 'R2', dx: 300, dy: 200, rotation: 90 }, { ref: 'J', dx: 900, dy: 0 }],
    nets: [
      { name: '{vcc}', pins: [{ ref: 'R1', pin: 1 }, { ref: 'R2', pin: 1 }, { ref: 'J', pin: 1 }] },
      { name: 'SDA', pins: [{ ref: 'R1', pin: 2 }, { ref: 'J', pin: 2 }], wire: true },
      { name: 'SCL', pins: [{ ref: 'R2', pin: 2 }, { ref: 'J', pin: 3 }], wire: true },
      { name: 'GND', pins: [{ ref: 'J', pin: 4 }] },
    ],
    pcbHints: { J: { edge: 'any', silkscreen: true } },
    notes: ['Rp 范围由总线电容决定（calc_i2c_pullup）：100kHz/200pF 约 1.5k~5.9k', '上拉靠近主机侧'],
  },
  {
    id: 'usb_c_sink', name: 'USB-C 供电输入 (母座)', emoji: '🔌', category: 'interface', confidence: 'reference',
    description: '16P USB-C 母座作为受电端：VBUS/GND 并联，CC1/CC2 各 5.1k 下拉，D+/D- 引出。',
    params: { vbus: { default: 'VBUS' }, dp: { default: 'USB_DP' }, dm: { default: 'USB_DM' } },
    parts: [P('J', 'connector', 'C165948', 'TYPE-C-31-M-12', 'USB-C-16P', 'USB-C 母座', false), P('R1', 'resistor', 'C25804', '5.1k', '0603', 'CC1 下拉', false), P('R2', 'resistor', 'C25804', '5.1k', '0603', 'CC2 下拉', false)],
    layout: [{ ref: 'J', dx: 0, dy: 0 }, { ref: 'R1', dx: 500, dy: 200, rotation: 90 }, { ref: 'R2', dx: 500, dy: -200, rotation: 90 }],
    nets: [
      { name: '{vbus}', pins: [{ ref: 'J', pin: 'VBUS' }] },
      { name: '{dp}', pins: [{ ref: 'J', pin: 'D+' }] }, { name: '{dm}', pins: [{ ref: 'J', pin: 'D-' }] },
      { name: 'CC1', pins: [{ ref: 'J', pin: 'CC1' }, { ref: 'R1', pin: 1 }], wire: true },
      { name: 'CC2', pins: [{ ref: 'J', pin: 'CC2' }, { ref: 'R2', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'J', pin: 'GND' }, { ref: 'R1', pin: 2 }, { ref: 'R2', pin: 2 }] },
    ],
    pcbHints: { J: { edge: 'fixed', silkscreen: true, keepout: true } },
    notes: ['引脚按名称解析：真实符号可能把 VBUS 分成 A4/A9/B4/B9，CC 为 A5(CC1)/B5(CC2)——解析失败时工具会给出真实引脚表', '受电端必须 CC1/CC2 各 5.1k，否则充电器不给 5V', 'USB 母座放板边，封装方向/沉板注意'],
  },
  {
    id: 'usb_serial_ch340c', name: 'USB 转串口 CH340C', emoji: '📟', category: 'interface', confidence: 'reference',
    description: 'CH340C（内置晶振）+ USB-C + 去耦，TXD/RXD 接 MCU。',
    params: { dp: { default: 'USB_DP' }, dm: { default: 'USB_DM' }, tx: { default: 'MCU_RX' }, rx: { default: 'MCU_TX' } },
    parts: [P('U', 'usb-uart', 'C84681', 'CH340C', 'SOP-16', 'USB-UART', false), P('C1', 'capacitor', 'C14663', '100nF', '0603', '去耦', true), P('C2', 'capacitor', 'C15849', '1uF', '0603', 'V3 去耦', false)],
    layout: [{ ref: 'U', dx: 500, dy: 0 }, { ref: 'C1', dx: 0, dy: -300 }, { ref: 'C2', dx: 1000, dy: -300 }],
    nets: [
      { name: 'VBUS', pins: [{ ref: 'U', pin: 'VCC' }, { ref: 'C1', pin: 1 }] },
      { name: '{dp}', pins: [{ ref: 'U', pin: 'UD+' }] }, { name: '{dm}', pins: [{ ref: 'U', pin: 'UD-' }] },
      { name: '{tx}', pins: [{ ref: 'U', pin: 'TXD' }] }, { name: '{rx}', pins: [{ ref: 'U', pin: 'RXD' }] },
      { name: 'GND', pins: [{ ref: 'U', pin: 'GND' }, { ref: 'C1', pin: 2 }, { ref: 'C2', pin: 2 }] },
      { name: 'V3', pins: [{ ref: 'U', pin: 'V3' }, { ref: 'C2', pin: 1 }], wire: true },
    ],
    pcbHints: { U: { near: 'USB-connector' } },
    notes: ['CH340C 引脚按名称解析（TXD/RXD/UD+/UD-/V3/GND/VCC）', 'D+/D- 差分走线等长，远离晶振/电感'],
  },
  {
    id: 'auto_download', name: '一键下载电路 (DTR/RTS)', emoji: '⬇️', category: 'interface', confidence: 'reference',
    description: 'NodeMCU 经典双三极管自动复位/下载电路：DTR/RTS 组合控制 EN 与 GPIO0。',
    params: { en: { default: 'EN' }, io0: { default: 'GPIO0' }, vcc: { default: '3V3' } },
    parts: [P('Q1', 'npn', 'C2146', 'S8050', 'SOT-23', 'NPN', false), P('Q2', 'npn', 'C2146', 'S8050', 'SOT-23', 'NPN', false), P('R1', 'resistor', 'C25804', '10k', '0603', '', true), P('R2', 'resistor', 'C25804', '10k', '0603', '', true), P('R3', 'resistor', 'C25804', '10k', '0603', 'EN 上拉', true), P('R4', 'resistor', 'C25804', '10k', '0603', 'IO0 上拉', true)],
    layout: [{ ref: 'Q1', dx: 0, dy: 0 }, { ref: 'Q2', dx: 0, dy: -500 }, { ref: 'R1', dx: -300, dy: 0 }, { ref: 'R2', dx: -300, dy: -500 }, { ref: 'R3', dx: 400, dy: 200, rotation: 90 }, { ref: 'R4', dx: 400, dy: -300, rotation: 90 }],
    nets: [
      { name: 'DTR', pins: [{ ref: 'R2', pin: 1 }, { ref: 'Q1', pin: 'E' }] }, { name: 'RTS', pins: [{ ref: 'R1', pin: 1 }, { ref: 'Q2', pin: 'E' }] },
      { name: '{en}', pins: [{ ref: 'Q1', pin: 'C' }, { ref: 'R3', pin: 2 }] }, { name: '{io0}', pins: [{ ref: 'Q2', pin: 'C' }, { ref: 'R4', pin: 2 }] },
      { name: '{vcc}', pins: [{ ref: 'R3', pin: 1 }, { ref: 'R4', pin: 1 }] },
      { name: 'B1', pins: [{ ref: 'R1', pin: 2 }, { ref: 'Q1', pin: 'B' }], wire: true }, { name: 'B2', pins: [{ ref: 'R2', pin: 2 }, { ref: 'Q2', pin: 'B' }], wire: true },
    ],
    pcbHints: { Q1: { near: 'Q2' }, Q2: { near: 'Q1' } },
    notes: ['Q1: B←RTS(10k), C→EN, E→DTR；Q2: B←DTR(10k), C→GPIO0, E→RTS', '很多模组已内置该电路，外接 CH340 时才需要'],
  },
  {
    id: 'mosfet_switch', name: 'N-MOS 低边开关', emoji: '🎚️', category: 'power', confidence: 'reference',
    description: 'AO3400A 低边驱动负载（LED 灯带/继电器/电机），含栅极电阻、下拉、续流二极管。',
    params: { ctrl: { default: 'CTRL' }, vload: { default: '12V' }, load: { default: 'LOAD' } },
    parts: [P('Q', 'nmos', 'C20917', 'AO3400A', 'SOT-23', 'N-MOS', false), P('Rg', 'resistor', 'C25804', '100Ω', '0603', '栅极电阻', false), P('Rp', 'resistor', 'C25804', '10k', '0603', '下拉', true), P('D', 'diode', 'C84656', '1N4148W', 'SOD-123', '续流(感性负载)', false)],
    layout: [{ ref: 'Q', dx: 400, dy: 0 }, { ref: 'Rg', dx: 0, dy: 0 }, { ref: 'Rp', dx: 100, dy: -250, rotation: 90 }, { ref: 'D', dx: 700, dy: 250, rotation: 90 }],
    nets: [
      { name: '{ctrl}', pins: [{ ref: 'Rg', pin: 1 }] }, { name: 'GATE', pins: [{ ref: 'Rg', pin: 2 }, { ref: 'Q', pin: 'G' }, { ref: 'Rp', pin: 1 }], wire: true },
      { name: '{vload}', pins: [{ ref: 'D', pin: 2 }] }, { name: '{load}', pins: [{ ref: 'Q', pin: 'D' }, { ref: 'D', pin: 1 }], wire: true },
      { name: 'GND', pins: [{ ref: 'Q', pin: 'S' }, { ref: 'Rp', pin: 2 }] },
    ],
    pcbHints: { Q: { thermal: true, current: true } },
    notes: ['AO3400A 引脚：1=G 2=S 3=D（按名称解析）', '感性负载必须续流二极管，大电流加粗走线/铺铜'],
  },
  {
    id: 'rgb_led', name: '共阴 RGB 指示灯', emoji: '🌈', category: 'basic', confidence: 'high',
    description: '三路限流电阻 + 共阴 RGB LED，PWM 调色。',
    params: { vcc: { default: '3V3' } },
    parts: [P('R1', 'resistor', 'C25804', '1k', '0603', 'R 限流', false), P('R2', 'resistor', 'C25804', '1k', '0603', 'G 限流', false), P('R3', 'resistor', 'C25804', '1k', '0603', 'B 限流', false), P('D', 'rgb-led', 'C2287', 'RGB-CCC', '0603', '共阴 RGB', false)],
    layout: [{ ref: 'R1', dx: 0, dy: 300 }, { ref: 'R2', dx: 0, dy: 0 }, { ref: 'R3', dx: 0, dy: -300 }, { ref: 'D', dx: 400, dy: 0 }],
    nets: [
      { name: 'RGB_R', pins: [{ ref: 'R1', pin: 1 }] }, { name: 'RGB_G', pins: [{ ref: 'R2', pin: 1 }] }, { name: 'RGB_B', pins: [{ ref: 'R3', pin: 1 }] },
      { name: 'LED_R', pins: [{ ref: 'R1', pin: 2 }, { ref: 'D', pin: 'R' }], wire: true }, { name: 'LED_G', pins: [{ ref: 'R2', pin: 2 }, { ref: 'D', pin: 'G' }], wire: true }, { name: 'LED_B', pins: [{ ref: 'R3', pin: 2 }, { ref: 'D', pin: 'B' }], wire: true },
      { name: 'GND', pins: [{ ref: 'D', pin: 'CA' }] },
    ],
    pcbHints: { D: { near: 'board-edge' } },
    notes: ['RGB LED 引脚名按真实符号解析（R/G/B + CA），共阳接法则电源与 GND 对调'],
  },
  {
    id: 'esd_usb', name: 'USB ESD 保护', emoji: '🛡️', category: 'interface', confidence: 'reference',
    description: 'USBLC6-2SC6 对 D+/D-/VBUS 做 ESD 保护。',
    params: { dp: { default: 'USB_DP' }, dm: { default: 'USB_DM' } },
    parts: [P('U', 'esd', 'C2827662', 'USBLC6-2SC6', 'SOT-23-6', 'ESD', false)],
    layout: [{ ref: 'U', dx: 0, dy: 0 }],
    nets: [
      { name: 'VBUS', pins: [{ ref: 'U', pin: 'VBUS' }] }, { name: 'GND', pins: [{ ref: 'U', pin: 'GND' }] },
      { name: '{dp}', pins: [{ ref: 'U', pin: 'I/O1' }] }, { name: '{dm}', pins: [{ ref: 'U', pin: 'I/O2' }] },
    ],
    pcbHints: { U: { near: 'USB-connector' } },
    notes: ['ESD 器件尽量靠近连接器，放在连接器与被保护器件之间'],
  },
  {
    id: 'mcu_stm32f103_min', name: 'STM32F103C8T6 最小系统', emoji: '🧠', category: 'mcu', confidence: 'reference',
    description: 'LQFP48 最小系统：去耦、复位、BOOT0、晶振、SWD、LED。',
    params: { vcc: { default: '3V3' } },
    parts: [P('U', 'mcu', 'C8734', 'STM32F103C8T6', 'LQFP48', 'MCU', false), P('C1', 'capacitor', 'C14663', '100nF', '0603', '', true), P('C2', 'capacitor', 'C14663', '100nF', '0603', '', true), P('C3', 'capacitor', 'C14663', '100nF', '0603', '', true), P('C4', 'capacitor', 'C14663', '100nF', '0603', '', true), P('CB', 'capacitor', 'C15850', '10uF', '0603', '', false), P('R', 'resistor', 'C25804', '10k', '0603', 'NRST 上拉', true), P('Cr', 'capacitor', 'C14663', '100nF', '0603', 'NRST 滤波', true), P('Rb', 'resistor', 'C25804', '10k', '0603', 'BOOT0 下拉', true)],
    layout: [{ ref: 'U', dx: 800, dy: 0 }, { ref: 'C1', dx: 0, dy: 600 }, { ref: 'C2', dx: 200, dy: 600 }, { ref: 'C3', dx: 400, dy: 600 }, { ref: 'C4', dx: 600, dy: 600 }, { ref: 'CB', dx: 800, dy: 600 }, { ref: 'R', dx: 1600, dy: -200, rotation: 90 }, { ref: 'Cr', dx: 1600, dy: -500, rotation: 90 }, { ref: 'Rb', dx: 1600, dy: -800, rotation: 90 }],
    nets: [
      { name: '{vcc}', pins: [{ ref: 'U', pin: 'VDD' }, { ref: 'U', pin: 'VDDA' }, { ref: 'U', pin: 'VBAT' }, { ref: 'C1', pin: 1 }, { ref: 'C2', pin: 1 }, { ref: 'C3', pin: 1 }, { ref: 'C4', pin: 1 }, { ref: 'CB', pin: 1 }, { ref: 'R', pin: 1 }] },
      { name: 'GND', pins: [{ ref: 'U', pin: 'VSS' }, { ref: 'U', pin: 'VSSA' }, { ref: 'C1', pin: 2 }, { ref: 'C2', pin: 2 }, { ref: 'C3', pin: 2 }, { ref: 'C4', pin: 2 }, { ref: 'CB', pin: 2 }, { ref: 'Cr', pin: 2 }, { ref: 'Rb', pin: 2 }] },
      { name: 'NRST', pins: [{ ref: 'U', pin: 'NRST' }, { ref: 'R', pin: 2 }, { ref: 'Cr', pin: 1 }] },
      { name: 'BOOT0', pins: [{ ref: 'U', pin: 'BOOT0' }, { ref: 'Rb', pin: 1 }] },
    ],
    pcbHints: { U: { center: true }, C1: { near: 'U', pin: 'VDD' }, C2: { near: 'U', pin: 'VDD' }, C3: { near: 'U', pin: 'VDD' }, C4: { near: 'U', pin: 'VDD' } },
    notes: ['同名引脚（VDD/VSS 多个）在解析时会全部命中并分别接电源标识', 'SWD 排针（SWDIO=PA13, SWCLK=PA14）可按需追加 i2c_bus 风格的排针'],
  },
];

export const BLOCK_INDEX = BLOCKS.map((b) => ({ id: b.id, name: b.name, emoji: b.emoji, category: b.category, confidence: b.confidence, description: b.description, params: Object.fromEntries(Object.entries(b.params || {}).map(([k, v]) => [k, v.default])), partCount: (b.parts || []).length }));

export function getBlock(id) { return BLOCKS.find((b) => b.id === id) || null; }
export function searchBlocks(q) {
  const s = String(q || '').toLowerCase().trim();
  if (!s) return BLOCK_INDEX;
  return BLOCK_INDEX.filter((b) => [b.id, b.name, b.description, b.category].join(' ').toLowerCase().includes(s) || [...s].every((ch) => (b.name + b.description).includes(ch)));
}

/** 展开积木：应用参数默认值，处理 expand() 与 'C*' 通配引用，返回 {parts, nets, layout} */
export function expandBlock(block, params = {}) {
  const p = {}; for (const [k, v] of Object.entries(block.params || {})) p[k] = params[k] ?? v.default;
  const sub = (s) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p[k] !== undefined ? p[k] : `{${k}}`));
  let parts = block.expand ? block.expand(p) : (block.parts || []).map((x, i) => ({ ...x, dx: block.layout?.[i]?.dx ?? i * 250, dy: block.layout?.[i]?.dy ?? 0, rotation: block.layout?.[i]?.rotation ?? 0 }));
  if (!block.expand && block.layout) parts = parts.map((x) => { const l = block.layout.find((y) => y.ref === x.ref); return l ? { ...x, dx: l.dx ?? 0, dy: l.dy ?? 0, rotation: l.rotation ?? 0 } : x; });
  parts = parts.map((x) => ({ ...x, value: sub(x.value) }));
  const nets = (block.nets || []).map((n) => ({ name: sub(n.name), wire: !!n.wire, pins: n.pins.flatMap((pin) => (String(pin.ref).endsWith('*') ? parts.filter((x) => x.ref.startsWith(String(pin.ref).slice(0, -1))).map((x) => ({ ref: x.ref, pin: pin.pin })) : [pin])) }));
  return { params: p, parts, nets, pcbHints: block.pcbHints || {}, notes: block.notes || [], block };
}
