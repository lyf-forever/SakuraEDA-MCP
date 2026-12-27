// ⚡ 电小樱 · 固件静态分析（不执行固件）：格式识别、ELF 解析、字符串/符号、外设特征、引脚线索、内嵌效果清单
// 这是“启发式推断”，所有结论带 confidence；绝不当成精确仿真。
import { createHash } from 'node:crypto';

const MACHINES = { 3: 'x86', 8: 'MIPS', 40: 'ARM', 62: 'x86_64', 83: 'AVR', 94: 'Xtensa', 164: 'LoongArch', 183: 'AArch64', 243: 'RISC-V', 247: 'BPF' };
export const FIRMWARE_MAGIC = 'LYF_FX1:';

/** 功能特征字典：patterns 命中 → 置信度加权；effectHint 给动画引擎的默认值 */
export const FEATURE_RULES = [
  { feature: 'led', label: 'LED 指示灯', category: 'output', patterns: [/\bled\b/i, /blink/i, /led_/i, /gpio.*led/i, /\bLED\d/], weight: 0.8, effectHint: { type: 'led', pattern: 'blink', periodMs: 500, color: '#ff3b3b' } },
  { feature: 'rgb', label: 'RGB 灯带 / NeoPixel', category: 'output', patterns: [/ws2812/i, /neopixel/i, /sk6812/i, /rgb/i, /apa102/i, /fastled/i], weight: 0.85, effectHint: { type: 'rgb', pattern: 'cycle', periodMs: 2000 } },
  { feature: 'pwm', label: 'PWM 输出', category: 'output', patterns: [/\bpwm\b/i, /ledc/i, /duty/i, /servo.*(write|attach)/i], weight: 0.5, effectHint: { type: 'pwm', pattern: 'sweep', periodMs: 2000 } },
  { feature: 'buzzer', label: '蜂鸣器', category: 'output', patterns: [/buzzer/i, /beep/i, /\bbuz/i, /tone\(/i], weight: 0.8, effectHint: { type: 'buzzer', pattern: 'beep', periodMs: 1000, freq: 2731 } },
  { feature: 'servo', label: '舵机', category: 'motion', patterns: [/servo/i], weight: 0.85, effectHint: { type: 'servo', pattern: 'sweep', periodMs: 2000 } },
  { feature: 'motor', label: '电机 / 步进 / 编码器', category: 'motion', patterns: [/stepper/i, /motor/i, /encoder/i, /accelstepper/i, /drv8833|tb6612|l298|a4988|drv8825/i], weight: 0.8, effectHint: { type: 'motor', pattern: 'spin', periodMs: 1500 } },
  { feature: 'display', label: '显示屏 (OLED/LCD)', category: 'display', patterns: [/ssd1306/i, /sh1106/i, /ili9341/i, /st7789/i, /st7735/i, /ili9488/i, /lcd/i, /oled/i, /lvgl/i, /u8g2/i, /tft/i, /display/i, /gfx/i], weight: 0.8, effectHint: { type: 'display', pattern: 'lines', periodMs: 1500, text: ['Hello!', 'SakuraEDA', ' Firmware OK'] } },
  { feature: 'uart', label: '串口日志', category: 'comms', patterns: [/uart/i, /printf/i, /serial\./i, /\blog\b/i, /console/i, /esp_log/i, /SEGGER_RTT/i, /puts/i], weight: 0.7, effectHint: { type: 'uart', pattern: 'lines', periodMs: 900, text: ['[BOOT] system init...', '[OK] peripherals ready', '[LOOP] running'] } },
  { feature: 'usb', label: 'USB / CDC', category: 'comms', patterns: [/usb/i, /cdc/i, /tinyusb/i, /descriptors/i], weight: 0.6 },
  { feature: 'i2c', label: 'I2C 总线', category: 'comms', patterns: [/\bi2c\b/i, /twi\b/i, /wire\./i, /i2c_/i], weight: 0.7 },
  { feature: 'spi', label: 'SPI 总线', category: 'comms', patterns: [/\bspi\b/i, /spi_/i, /miso|mosi/i], weight: 0.6 },
  { feature: 'can', label: 'CAN 总线', category: 'comms', patterns: [], weight: 0.8 },
  { feature: 'adc', label: 'ADC / 传感器', category: 'input', patterns: [/adc_/i, /\badc\b/i, /analogread/i, /sensor/i, /dht\d/i, /bmp280|bme280/i, /mpu6050|mpu9250|i(?:cm|mu)/i, /aht\d|sht\d|bh1750/i, /hall/i], weight: 0.7, effectHint: { type: 'sensor', pattern: 'wave', periodMs: 3000 } },
  { feature: 'ble', label: '蓝牙 BLE', category: 'comms', patterns: [/\bble\b/i, /bluetooth/i, /gatt/i, /nimble/i, /bluedroid/i], weight: 0.8 },
  { feature: 'wifi', label: 'WiFi / 网络协议栈', category: 'comms', patterns: [/wifi/i, /esp_connect/i, /lwip/i, /mqtt/i, /httpd|http_/i, /socket/i, /tcp|udp/i, /esp-idf|esp32/i], weight: 0.6 },
  { feature: 'rtos', label: 'RTOS 任务调度', category: 'system', patterns: [/freertos/i, /vtaskdelay|xTaskCreate/i, /rt-thread|rtthread/i, /zephyr/i, /chibisos|chibios/i], weight: 0.9 },
  { feature: 'bootloader', label: 'Bootloader', category: 'system', patterns: [/bootloader/i, /boot\.c/i, /dfu/i, /ota\b/i], weight: 0.7 },
  { feature: 'watchdog', label: '看门狗', category: 'system', patterns: [/watchdog|\bwdt\b/i, /iwdg|wwdg/i], weight: 0.7 },
  { feature: 'timer', label: '定时器', category: 'system', patterns: [/timer/i, /systick/i, /\btim\d/i], weight: 0.4 },
  { feature: 'button', label: '按键输入', category: 'input', patterns: [/button/i, /\bkey\b|keydown|keyup|keypress/i, /key_scan/i], weight: 0.6, effectHint: { type: 'button', pattern: 'press', periodMs: 3000 } },
  { feature: 'rtc', label: 'RTC 时钟', category: 'system', patterns: [], weight: 0.6 },
  { feature: 'dac', label: 'DAC 输出', category: 'output', patterns: [/\bdac\b/i, /dac_/i], weight: 0.7 },
  { feature: 'audio', label: '音频 / I2S', category: 'output', patterns: [], weight: 0.8 },
  { feature: 'sdcard', label: 'SD 卡 / 文件系统', category: 'storage', patterns: [/sdcard|sd_card/i, /fatfs|f_open|f_mount/i, /littlefs|spiffs/i, /sdspi|sdmmc/i], weight: 0.8 },
  { feature: 'crypto', label: '安全启动 / 加密', category: 'system', patterns: [/secure_boot/i, /flash_encrypt/i, /mbedtls|aes_|sha256/i], weight: 0.7 },
  { feature: 'usb_serial_bridge', label: 'USB 转串口芯片', category: 'comms', patterns: [/ch340/i, /cp210/i, /ft232/i, /pl2303/i], weight: 0.6 },
];
// 补两处占位（保持书写简洁）
FEATURE_RULES.find((r) => r.feature === 'can').patterns = [/\bcan\b/i, /can_/i, /twai/i, /mcp2515/i];
FEATURE_RULES.find((r) => r.feature === 'rtc').patterns = [/\brtc\b/i, /rtc_/i, /ds3231|ds1307|pcf8563/i];
FEATURE_RULES.find((r) => r.feature === 'audio').patterns = [/i2s/i, /\baudio\b/i, /wm8960|pcm5102|max98357/i, /codec/i];

export const PIN_PATTERNS = [
  { re: /\bGPIO\s?(\d{1,2})\b/gi, fmt: (m) => `GPIO${m[1]}`, family: 'ESP/RP2040/其它' },
  { re: /\bIO(\d{1,2})\b/gi, fmt: (m) => `IO${m[1]}`, family: 'ESP8266/其它' },
  { re: /\bP([A-H])(\d{1,2})\b/g, fmt: (m) => `P${m[1]}${m[2]}`, family: 'STM32/GD32' },
  { re: /\bPA([0-9]|1[0-5])\b/g, fmt: (m) => `PA${m[1]}`, family: 'STM32' },
  { re: /\bP(\d)_\d{1,2}\b/g, fmt: (m) => m[0], family: 'LPC/NXP' },
  { re: /\bPIO\d_\d{1,2}\b/g, fmt: (m) => m[0], family: 'LPC' },
  { re: /\b([D])(\d{1,2})\b/g, fmt: (m) => `D${m[2]}`, family: 'Arduino' },
  { re: /\bA(\d{1})\b/g, fmt: (m) => `A${m[1]}`, family: 'Arduino(模拟)' },
  { re: /\bGP(IO)?(\d{1,2})\b/gi, fmt: (m) => `GP${m[2]}`, family: 'RP2040' },
];

export function detectFormat(buf) {
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return 'elf';
  if (buf.length >= 4 && buf.slice(0, 4).toString('latin1') === 'UF2\n') return 'uf2';
  const head = buf.subarray(0, 200).toString('latin1');
  if (/^:[0-9A-Fa-f]{2}[0-9A-Fa-f]{4}00[0-9A-Fa-f]{2}/.test(head) && /\r?\n:/.test(head)) return 'hex';
  if (/^:[0-9A-Fa-f]{10,}/.test(head)) return 'hex';
  return 'bin';
}

/** 解析 ELF（32/64 位，大小端） */
export function parseElf(buf) {
  try {
    const cls = buf[4], endian = buf[5] === 1 ? 'LE' : 'BE'; const u16 = (o) => (endian === 'LE' ? buf.readUInt16LE(o) : buf.readUInt16BE(o)); const u32 = (o) => (endian === 'LE' ? buf.readUInt32LE(o) : buf.readUInt32BE(o)); const u64 = (o) => (endian === 'LE' ? buf.readBigUInt64LE(o) : buf.readBigUInt64BE(o));
    const machine = u16(18); const type = u16(16); const entry = cls === 1 ? BigInt(u32(24)) : u64(24);
    const shoff = cls === 1 ? BigInt(u32(32)) : u64(40); const shentsize = u16(cls === 1 ? 46 : 58); const shnum = u16(cls === 1 ? 48 : 60); const shstrndx = u16(cls === 1 ? 50 : 62);
    const sections = []; const sh = Number(shoff);
    for (let i = 0; i < shnum && sh + (i + 1) * shentsize <= buf.length; i++) {
      const o = sh + i * shentsize; const nameOff = u32(o); const addr = cls === 1 ? BigInt(u32(o + 12)) : u64(o + 16); const offset = cls === 1 ? BigInt(u32(o + 16)) : u64(o + 24); const size = cls === 1 ? BigInt(u32(o + 20)) : u64(o + 32);
      sections.push({ nameOff, addr: '0x' + addr.toString(16), offset: Number(offset), size: Number(size) });
    }
    const shstr = sections[shstrndx]; const nameAt = (off) => { const base = shstr.offset + off; let e = base; while (e < buf.length && buf[e]) e++; return buf.subarray(base, e).toString('latin1'); };
    for (const s of sections) s.name = nameAt(s.nameOff);
    // 符号表
    let symbols = []; const symtab = sections.find((s) => s.name === '.symtab') || sections.find((s) => s.name === '.dynsym'); const strtab = symtab ? sections.find((s) => s.name === (symtab.name === '.dynsym' ? '.dynstr' : '.strtab')) : null;
    if (symtab && strtab) { const ent = cls === 1 ? 16 : 24; const n = Math.min(20000, Math.floor(symtab.size / ent)); const strBase = strtab.offset; const strEnd = strBase + strtab.size;
      for (let i = 0; i < n; i++) { const o = symtab.offset + i * ent; const nameOff = u32(o); let e = strBase + nameOff; if (e >= strEnd) continue; while (e < strEnd && buf[e]) e++; const nm = buf.subarray(strBase + nameOff, e).toString('latin1'); if (nm) symbols.push(nm); } }
    return { ok: true, bits: cls === 1 ? 32 : 64, endianness: endian === 'LE' ? 'little' : 'big', machine, arch: MACHINES[machine] || `unknown(${machine})`, type: ['ET_NONE', 'ET_REL', 'ET_EXEC', 'ET_DYN', 'ET_CORE'][type] || String(type), entry: '0x' + entry.toString(16), sections: sections.map(({ nameOff, ...s }) => s), symbols };
  } catch (e) { return { ok: false, error: e.message }; }
}

/** Intel HEX 解码 */
export function parseIntelHex(text) {
  const bytes = new Map(); let hi = 0, start = null, end = null, records = 0; const warnings = [];
  for (const line of text.split(/\r?\n/)) { const l = line.trim(); if (!l.startsWith(':')) continue; try { const len = parseInt(l.slice(1, 3), 16); const addr = (hi << 16) | parseInt(l.slice(3, 7), 16); const type = parseInt(l.slice(7, 9), 16); const data = l.slice(9, 9 + len * 2); const sum = l.slice(9 + len * 2, 11 + len * 2); let cs = len + (parseInt(l.slice(3, 5), 16) & 0xff) + (parseInt(l.slice(5, 7), 16) & 0xff) + type; for (let i = 0; i < len; i++) cs += parseInt(data.slice(i * 2, i * 2 + 2), 16); if (((~cs + 1) & 0xff) !== parseInt(sum, 16)) { warnings.push(`校验错误 @${line.slice(0, 12)}`); continue; }
      records++; if (type === 0) { for (let i = 0; i < len; i++) { bytes.set(addr + i, parseInt(data.slice(i * 2, i * 2 + 2), 16)); } if (start === null || addr < start) start = addr; end = Math.max(end ?? 0, addr + len - 1); } else if (type === 4) hi = parseInt(data, 16); else if (type === 2) hi = parseInt(data, 16) << 4; else if (type === 1) break; } catch (e) { warnings.push(`解析失败: ${l.slice(0, 20)}`); } }
  if (!bytes.size) return { ok: false, error: '没有有效数据记录', warnings };
  const arr = new Uint8Array(bytes.size); let i = 0; for (let a = start; a <= end; a++) arr[i++] = bytes.get(a) ?? 0xff;
  return { ok: true, bytes: arr, startAddress: start, endAddress: end, records, warnings };
}

export function extractStrings(buf, { minLen = 5, max = 20000 } = {}) {
  const ascii = []; let cur = [];
  for (let i = 0; i < buf.length; i++) { const b = buf[i]; if (b >= 0x20 && b < 0x7f) cur.push(b); else { if (cur.length >= minLen) ascii.push(Buffer.from(cur).toString('latin1')); cur = []; if (ascii.length >= max) break; } }
  if (cur.length >= minLen && ascii.length < max) ascii.push(Buffer.from(cur).toString('latin1'));
  // UTF-8 中文日志
  const cjk = []; const txt = buf.toString('utf8'); const re = /[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9 _\-:：，。！、\/]{2,60}/g; let m; while ((m = re.exec(txt)) && cjk.length < 2000) cjk.push(m[0]);
  return [...ascii, ...cjk];
}

export function extractFeatures(strings, symbols = []) {
  const hay = strings.concat(symbols); const feats = new Map();
  for (const rule of FEATURE_RULES) { const ev = []; for (const s of hay) { for (const re of rule.patterns) { re.lastIndex = 0; if (re.test(s)) { ev.push(s.slice(0, 80)); break; } } if (ev.length >= 5) break; } if (!ev.length) continue; const conf = Math.min(0.98, 1 - Math.pow(1 - rule.weight, Math.min(ev.length, 5))); feats.set(rule.feature, { feature: rule.feature, label: rule.label, category: rule.category, confidence: Number(conf.toFixed(2)), evidence: ev, effectHint: rule.effectHint }); }
  return [...feats.values()].sort((a, b) => b.confidence - a.confidence);
}

export function extractPins(strings) {
  const pins = new Map();
  for (const { re, fmt, family } of PIN_PATTERNS) { re.lastIndex = 0; for (const s of strings) { re.lastIndex = 0; let m; while ((m = re.exec(s))) { const p = fmt(m); if (!pins.has(p)) pins.set(p, { pin: p, families: new Set(), hits: 0 }); const x = pins.get(p); x.families.add(family); x.hits++; } } }
  return [...pins.values()].filter((p) => p.hits >= 1).sort((a, b) => b.hits - a.hits).slice(0, 60).map((p) => ({ pin: p.pin, families: [...p.families], hits: p.hits, confidence: Math.min(0.95, 0.3 + p.hits * 0.1) }));
}

/** 提取内嵌效果清单（固件里嵌入 "LYF_FX1:" + JSON） */
export function extractManifest(buf) {
  const idx = buf.indexOf(FIRMWARE_MAGIC); if (idx < 0) return null;
  const start = idx + FIRMWARE_MAGIC.length; let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < Math.min(buf.length, start + 200000); i++) { const ch = buf[i]; if (inStr) { if (esc) esc = false; else if (ch === 0x5c) esc = true; else if (ch === 0x22) inStr = false; continue; } if (ch === 0x22) inStr = true; else if (ch === 0x7b) depth++; else if (ch === 0x7d) { depth--; if (depth === 0) { end = i; break; } } else if (ch === 0 && depth === 0) break; }
  if (end < 0) return null;
  try { return JSON.parse(buf.subarray(start, end + 1).toString('utf8')); } catch { return null; }
}

const FRAMEWORKS = [['arduino', /\barduino\b|\.ino\b|WProgram|arduino/i], ['esp-idf', /esp-idf|esp_rom|ESP_IDF|components\/esp/i], ['stm32-hal', /HAL_Init|stm32|STM32|HAL_GPIO|HAL_UART/i], ['rt-thread', /rt-thread|rtthread/i], ['zephyr', /zephyr|ZEPHYR/i], ['pico-sdk', /pico_sdk|pico-standard|RP2040/i], ['lvgl', /lvgl|littlevgl/i], ['platformio', /platformio|\.pio\//i]];

/** 主入口 */
export function analyzeFirmware(buf, opts = {}) {
  if (!buf || buf.length === 0) return { ok: false, error: '固件为空' };
  const format = detectFormat(buf); const warnings = []; let bytes = buf; let elf = null; let hexInfo = null;
  if (format === 'hex') { hexInfo = parseIntelHex(buf.toString('latin1')); if (hexInfo.ok) { bytes = hexInfo.bytes; } else { warnings.push(hexInfo.error); } }
  if (format === 'elf') elf = parseElf(buf);
  const dataBytes = elf && elf.ok ? buf : bytes;
  const strings = extractStrings(dataBytes); const symbols = elf?.symbols || [];
  const interesting = /led|uart|i2c|spi|pwm|gpio|hal|board|buzzer|oled|display|sensor|motor|servo|ble|wifi|task|timer|button|key|can|adc|rtc|usb|boot|main|init|loop/i;
  const interestingSymbols = symbols.filter((s) => interesting.test(s)).slice(0, 500);
  const features = extractFeatures(strings, interestingSymbols); const pins = extractPins(strings);
  const manifest = extractManifest(buf);
  const frameworkGuess = FRAMEWORKS.map(([name, re]) => { const hit = strings.some((s) => re.test(s)) || symbols.some((s) => re.test(s)); return { name, confidence: hit ? 0.7 : 0 }; }).sort((a, b) => b.confidence - a.confidence)[0];
  const arch = elf?.ok ? elf.arch : null;
  const mcuFamily = arch ? { family: arch, confidence: 0.85 } : features.find((f) => f.feature === 'wifi' && /esp/i.test(f.evidence.join(' '))) ? { family: 'ESP32', confidence: 0.6 } : pins[0] ? { family: pins[0].families[0], confidence: 0.4 } : { family: null, confidence: 0 };
  if (format === 'bin') warnings.push('原始 BIN 没有符号表：推断仅依赖字符串与常量特征，可信度有限');
  if (!strings.length) warnings.push('几乎没提取到字符串：固件可能被压缩/加密或为裸机小程序');
  const top = features.slice(0, 4).map((f) => f.label).join('、') || '未识别出明显外设特征';
  const summary = `${format.toUpperCase()} 固件 ${Math.round(buf.length / 1024)}KB${arch ? `，架构 ${arch}` : ''}${frameworkGuess.confidence ? `，疑似 ${frameworkGuess.name}` : ''}。识别到：${top}${pins.length ? `；提到 ${pins.length} 个引脚` : ''}。这是静态推断，需结合源码确认。`;
  return { ok: true, fileName: opts.fileName || null, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex').slice(0, 16), format, arch, bits: elf?.bits || null, endianness: elf?.endianness || null, entry: elf?.entry || null, sections: elf?.sections?.filter((s) => s.size > 0).slice(0, 40) || [], symbols: { total: symbols.length, interesting: interestingSymbols.slice(0, 200) }, strings: { total: strings.length, samples: strings.filter((s) => interesting.test(s) || /[\u4e00-\u9fa5]/.test(s)).slice(0, 40) }, features, pins, rtos: features.filter((f) => f.feature === 'rtos').map((f) => f.evidence[0]), frameworkGuess, effectsManifest: manifest, guess: mcuFamily, hexInfo: hexInfo ? { startAddress: hexInfo.startAddress, endAddress: hexInfo.endAddress, records: hexInfo.records } : null, warnings, summary };
}
