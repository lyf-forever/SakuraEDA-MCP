// ⚡ 电小樱 · 离线器件目录（网络不可用时的回退 + 智能选型先验）
// verified: C 编号来自官方文档/接口实测；library: 'basic' = 嘉立创 SMT 基础库（reference）
export const OFFLINE_CATALOG = [
  // 电阻 UNI-ROYAL 0603 1%
  { lcsc: 'C21190', mpn: '0603WAF1001T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '1kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '1kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 30000000, unitPrice: 0.0015, library: 'basic', verified: true },
  { lcsc: 'C25804', mpn: '0603WAF1002T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '10kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '10kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 20000000, unitPrice: 0.0015, library: 'basic', verified: true },
  { lcsc: 'C22976', mpn: '0603WAF1000T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '100Ω', category: '贴片电阻', package: '0603', params: { 电阻值: '100Ω', 精度: '±1%', 额定功率: '0.1W' }, stock: 20000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C22978', mpn: '0603WAF4700T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '470Ω', category: '贴片电阻', package: '0603', params: { 电阻值: '470Ω', 精度: '±1%', 额定功率: '0.1W' }, stock: 10000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C22975', mpn: '0603WAF2200T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '220Ω', category: '贴片电阻', package: '0603', params: { 电阻值: '220Ω', 精度: '±1%', 额定功率: '0.1W' }, stock: 10000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C25803', mpn: '0603WAF2002T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '20kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '20kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 5000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C23162', mpn: '0603WAF4701T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '4.7kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '4.7kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 8000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C25805', mpn: '0603WAF1502T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '15kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '15kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 5000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C25802', mpn: '0603WAF4702T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '47kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '47kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 5000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C22977', mpn: '0603WAF2001T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '2kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '2kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 8000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C25800', mpn: '0603WAF1003T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '100kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '100kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 8000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C25806', mpn: '0603WAF2003T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '200kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '200kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 3000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C27014', mpn: '0603WAF5101T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '5.1kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '5.1kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 5000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C25190', mpn: '0603WAF3301T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '3.3kΩ', category: '贴片电阻', package: '0603', params: { 电阻值: '3.3kΩ', 精度: '±1%', 额定功率: '0.1W' }, stock: 5000000, unitPrice: 0.0015, library: 'basic' },
  { lcsc: 'C22982', mpn: '0603WAF0700T5E', manufacturer: 'UNI-ROYAL(厚声)', value: '70Ω', category: '贴片电阻', package: '0603', params: { 电阻值: '70Ω', 精度: '±1%', 额定功率: '0.1W' }, stock: 1000000, unitPrice: 0.0015, library: 'basic' },
  // 电容 YAGEO 0603
  { lcsc: 'C14663', mpn: 'CC0603KRX7R9BB104', manufacturer: 'YAGEO(国巨)', value: '100nF', category: '贴片电容(MLCC)', package: '0603', params: { 容值: '100nF', 精度: '±10%', 额定电压: '50V', 介质: 'X7R' }, stock: 30000000, unitPrice: 0.006, library: 'basic', verified: true },
  { lcsc: 'C15849', mpn: 'CL10A105KB8NNNC', manufacturer: 'SAMSUNG(三星)', value: '1uF', category: '贴片电容(MLCC)', package: '0603', params: { 容值: '1uF', 精度: '±10%', 额定电压: '50V', 介质: 'X5R' }, stock: 20000000, unitPrice: 0.012, library: 'basic' },
  { lcsc: 'C15850', mpn: 'CL10A106KP8NNNC', manufacturer: 'SAMSUNG(三星)', value: '10uF', category: '贴片电容(MLCC)', package: '0603', params: { 容值: '10uF', 精度: '±10%', 额定电压: '10V', 介质: 'X5R' }, stock: 10000000, unitPrice: 0.03, library: 'basic' },
  { lcsc: 'C19702', mpn: 'CL10B104KB8NNNC', manufacturer: 'SAMSUNG(三星)', value: '100nF', category: '贴片电容(MLCC)', package: '0603', params: { 容值: '100nF', 精度: '±10%', 额定电压: '50V', 介质: 'X7R' }, stock: 10000000, unitPrice: 0.006, library: 'basic' },
  { lcsc: 'C1591', mpn: 'CC0603JRNPO9BN101', manufacturer: 'YAGEO(国巨)', value: '100pF', category: '贴片电容(MLCC)', package: '0603', params: { 容值: '100pF', 精度: '±5%', 额定电压: '50V', 介质: 'NP0' }, stock: 5000000, unitPrice: 0.006, library: 'basic' },
  { lcsc: 'C1653', mpn: 'CC0603JRNPO9BN180', manufacturer: 'YAGEO(国巨)', value: '18pF', category: '贴片电容(MLCC)', package: '0603', params: { 容值: '18pF', 精度: '±5%', 额定电压: '50V', 介质: 'NP0' }, stock: 5000000, unitPrice: 0.006, library: 'basic' },
  { lcsc: 'C45783', mpn: 'CL21A226KOANNNE', manufacturer: 'SAMSUNG(三星)', value: '22uF', category: '贴片电容(MLCC)', package: '0805', params: { 容值: '22uF', 精度: '±10%', 额定电压: '16V', 介质: 'X5R' }, stock: 5000000, unitPrice: 0.08, library: 'basic' },
  { lcsc: 'C45772', mpn: 'CL21A226KAQNNNE', manufacturer: 'SAMSUNG(三星)', value: '22uF', category: '贴片电容(MLCC)', package: '0805', params: { 容值: '22uF', 精度: '±10%', 额定电压: '25V', 介质: 'X5R' }, stock: 2000000, unitPrice: 0.1, library: 'basic' },
  // 电源
  { lcsc: 'C6186', mpn: 'AMS1117-3.3', manufacturer: 'AMS(Advanced Monolithic)', value: '3.3V 1A', category: '线性稳压器(LDO)', package: 'SOT-223', params: { 输出极性: '正极', 工作电压: '15V', 输出电压: '3.3V', 输出电流: '1A' }, stock: 337265, unitPrice: 1.2297, library: 'basic', verified: true, hot: true, sales: 32287 },
  { lcsc: 'C6187', mpn: 'AMS1117-5.0', manufacturer: 'AMS(Advanced Monolithic)', value: '5V 1A', category: '线性稳压器(LDO)', package: 'SOT-223', params: { 输出极性: '正极', 输出电压: '5V', 输出电流: '1A' }, stock: 200000, unitPrice: 1.0, library: 'basic' },
  { lcsc: 'C5146113', mpn: 'MP2359DJ-LF-Z', manufacturer: 'MPS(芯源)', value: '1.2A 降压', category: 'DC-DC降压', package: 'TSOT-23-6', params: { 输出电流: '1.2A', 输入电压: '24V', 输出电压: '可调' }, stock: 50000, unitPrice: 1.2, library: 'basic' },
  // MCU / 接口
  { lcsc: 'C8734', mpn: 'STM32F103C8T6', manufacturer: 'ST(意法半导体)', value: 'Cortex-M3 72MHz', category: '单片机(MCU/MPU/SOC)', package: 'LQFP48', params: { 核心: 'Cortex-M3', 主频: '72MHz', Flash: '64KB', RAM: '20KB', 供电电压: '2V~3.6V' }, stock: 300000, unitPrice: 8.0, library: 'basic', hot: true },
  { lcsc: 'C84681', mpn: 'CH340C', manufacturer: 'WCH(南京沁恒)', value: 'USB转串口', category: 'USB转串口芯片', package: 'SOP-16', params: { 供电电压: '5V', 接口: 'USB' }, stock: 500000, unitPrice: 1.3, library: 'basic' },
  { lcsc: 'C2934567', mpn: 'ESP32-C3-WROOM-02', manufacturer: 'Espressif(乐鑫)', value: 'RISC-V WiFi BLE', category: 'WiFi模块', package: 'SMD-18', params: { 核心: 'RISC-V', 主频: '160MHz', 无线标准: 'WiFi/BLE' }, stock: 100000, unitPrice: 7.5, library: 'basic' },
  // LED / 二极管 / 晶体管
  { lcsc: 'C2286', mpn: 'KT-0603R', manufacturer: 'ARTS_TECH(亚特尔)', value: 'Red', category: '发光二极管(LED)', package: '0603', params: { 颜色: 'Red', 正向电压: '2V', 正向电流: '20mA' }, stock: 5000000, unitPrice: 0.008, library: 'basic' },
  { lcsc: 'C72043', mpn: 'KT-0603G', manufacturer: 'ARTS_TECH(亚特尔)', value: 'Green', category: '发光二极管(LED)', package: '0603', params: { 颜色: 'Green', 正向电压: '2V' }, stock: 5000000, unitPrice: 0.008, library: 'basic' },
  { lcsc: 'C72041', mpn: 'KT-0603B', manufacturer: 'ARTS_TECH(亚特尔)', value: 'Blue', category: '发光二极管(LED)', package: '0603', params: { 颜色: 'Blue', 正向电压: '3V' }, stock: 3000000, unitPrice: 0.01, library: 'basic' },
  { lcsc: 'C84656', mpn: '1N4148W', manufacturer: 'MDD(微电)', value: '75V 300mA', category: '开关二极管', package: 'SOD-123', params: { 正向电流: '300mA', 反向电压: '75V' }, stock: 10000000, unitPrice: 0.01, library: 'basic' },
  { lcsc: 'C8678', mpn: 'SS34', manufacturer: 'MDD(微电)', value: '40V 3A', category: '肖特基二极管', package: 'SMA', params: { 正向电流: '3A', 反向电压: '40V' }, stock: 5000000, unitPrice: 0.05, library: 'basic' },
  { lcsc: 'C20917', mpn: 'AO3401A', manufacturer: 'AOS(万代)', value: 'P-MOS 30V 4A', category: '场效应管(MOSFET)', package: 'SOT-23', params: { 漏源电压: '30V', 漏极电流: '4A', 类型: 'P沟道' }, stock: 5000000, unitPrice: 0.03, library: 'basic' },
  { lcsc: 'C2146', mpn: 'S8050', manufacturer: 'MDD(微电)', value: 'NPN 25V 500mA', category: '三极管(BJT)', package: 'SOT-23', params: { 类型: 'NPN', 集电极电流: '500mA' }, stock: 5000000, unitPrice: 0.01, library: 'basic' },
  // 连接器 / 开关 / 晶振
  { lcsc: 'C165948', mpn: 'TYPE-C-31-M-12', manufacturer: 'TYPE-C(韩国)' , value: 'USB-C 16P', category: 'USB连接器', package: 'SMD', params: { 类型: 'Type-C', 引脚数: '16' }, stock: 500000, unitPrice: 0.25, library: 'basic', hot: true },
  { lcsc: 'C221909', mpn: 'TS-1187A-B-A-B', manufacturer: 'XKB(星坤)', value: 'Button', category: '轻触开关', package: '3x4x2mm', params: { 类型: '贴片', 动作力: '160gf' }, stock: 5000000, unitPrice: 0.03, library: 'basic' },
  { lcsc: 'C115962', mpn: 'X50328MSB2GI', manufacturer: 'Yangxing(扬兴)', value: '8MHz', category: '晶振', package: '5032', params: { 频率: '8MHz', 负载电容: '20pF' }, stock: 50000, unitPrice: 0.3, library: 'basic' },
  { lcsc: 'C27450', mpn: 'PZ254V-11-04P', manufacturer: 'XKB(星坤)', value: 'HDR-1x4', category: '排针', package: '2.54mm', params: { 引脚数: '4', 间距: '2.54mm' }, stock: 5000000, unitPrice: 0.05, library: 'basic' },
];

export const offlineById = (id) => OFFLINE_CATALOG.find((p) => p.lcsc === String(id).toUpperCase());
