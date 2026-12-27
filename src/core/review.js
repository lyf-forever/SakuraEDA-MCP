// ⚡ 电小樱 · 设计评审（规则清单）+ 投产前检查（Fab-Ready）
import { REVIEW_CHECKLIST, FAB_CHECKS, JLC_CAPABILITY } from './knowledge/rules.js';

/** 规则评审：根据设计数据自动判断清单每项（适用/通过/未通过/需人工） */
export function ruleReview(design = {}) {
  const comps = (design.components || []).filter((c) => c.type !== 'netflag' && c.type !== 'netport');
  const nets = design.nets || []; const pcb = design.pcb || null; const results = [];
  const netNames = new Set(nets.map((n) => n.name));
  const has = (re) => comps.some((c) => re.test(c.designator));
  const icN = comps.filter((c) => /^U|^IC/.test(c.designator)).length; const capN = comps.filter((c) => /^C/.test(c.designator)).length;
  const check = (id, status, note) => { const item = REVIEW_CHECKLIST.find((c) => c.id === id); if (item) results.push({ ...item, status, note }); };
  check('power_decoupling', !icN ? 'na' : capN >= icN ? 'pass' : 'fail', `IC ${icN} 个 / 电容 ${capN} 个`);
  const i2c = [...netNames].filter((n) => /^(SDA|SCL)/i.test(n)); const rOnI2c = nets.filter((n) => /^(SDA|SCL)/i.test(n.name) && n.pins.some((p) => /^R/.test(p.designator))).length;
  check('pullup_i2c', i2c.length ? (rOnI2c >= i2c.length ? 'pass' : 'fail') : 'na', i2c.length ? `I2C 网络 ${i2c.length} 个，含电阻的 ${rOnI2c} 个` : '无 I2C 网络');
  const hasRst = nets.some((n) => /^(NRST|RST|RESET|EN)/i.test(n.name)); const rstWithR = nets.some((n) => /^(NRST|RST|RESET|EN)/i.test(n.name) && n.pins.some((p) => /^R/.test(p.designator)));
  check('pullup_reset', hasRst ? (rstWithR ? 'pass' : 'manual') : 'na', hasRst ? (rstWithR ? '复位网络有电阻' : '复位网络未见电阻，若用内部上拉请确认') : '无复位网络');
  check('boot_config', netNames.has('BOOT0') ? (nets.find((n) => n.name === 'BOOT0')?.pins.some((p) => /^R/.test(p.designator)) ? 'pass' : 'fail') : 'na', netNames.has('BOOT0') ? 'BOOT0 网络存在' : '未见 BOOT0');
  const usb = has(/^J/) && comps.some((c) => /USB|TYPE-C/i.test(c.footprint || '')); const cc = nets.filter((n) => /^CC[12]/i.test(n.name) && n.pins.some((p) => /^R/.test(p.designator))).length;
  check('usb_cc', usb ? (cc >= 2 ? 'pass' : 'fail') : 'na', usb ? `CC1/CC2 下拉电阻 ${cc}/2` : '无 USB-C');
  check('esd', usb ? (has(/^(D|TVS|U)/) && comps.some((c) => /ESD|TVS|USBLC/i.test(c.mpn || c.name || '')) ? 'pass' : 'manual') : 'na', usb ? '请确认 USB/UART 对外接口有 ESD' : '无对外接口');
  const xtal = has(/^Y|^X/); check('xtal_keepout', xtal ? (pcb?.keepouts ? 'pass' : 'manual') : 'na', xtal ? '晶振下方需禁布区/包地' : '无晶振');
  check('test_points', has(/^TP/) ? 'pass' : 'manual', has(/^TP/) ? '有测试点' : '建议给电源/关键信号加测试点');
  const power = comps.some((c) => /LDO|AMS|DC-DC|MP15|TPS5|LM259/i.test(c.mpn || c.name || c.value || '')); check('power_budget', power ? 'manual' : 'na', power ? '用 calc_ldo_thermal / calc_power_budget 核算' : '未见电源芯片');
  check('silkscreen', pcb?.silkText > 0 ? 'pass' : 'manual', pcb?.silkText ? `丝印文本 ${pcb.silkText} 条` : '建议加版本号/接口标注');
  check('mounting', has(/^H|^MH|^MP/) ? 'pass' : 'manual', has(/^H|^MH|^MP/) ? '有安装孔' : '建议加安装孔');
  const fails = results.filter((r) => r.status === 'fail'); const manual = results.filter((r) => r.status === 'manual');
  return { ok: true, results, summary: `${fails.length ? `❌ ${fails.length} 项未通过` : '✅ 规则项全部通过'}${manual.length ? `，${manual.length} 项需人工确认` : ''}`, fails, manual };
}

/** 投产检查（Fab Ready） */
export function fabCheck(design = {}) {
  const pcb = design.pcb || null; const checks = [];
  const push = (id, ok, detail, fix) => { const f = FAB_CHECKS.find((c) => c.id === id); checks.push({ id, label: f?.label || id, ok, detail, fix }); };
  const o = pcb?.outline;
  push('outline_closed', !!o, o ? `板框 ${ (o.widthMil / 39.37).toFixed(1)}×${(o.heightMil / 39.37).toFixed(1)}mm，${o.segments} 段` : '没有板框', 'pcb_set_board_outline');
  if (o) { const w = o.widthMil / 39.37, h = o.heightMil / 39.37; push('min_size', w >= JLC_CAPABILITY.minBoardMm && h >= JLC_CAPABILITY.minBoardMm && w <= JLC_CAPABILITY.maxBoardMm && h <= JLC_CAPABILITY.maxBoardMm, `${w.toFixed(1)}×${h.toFixed(1)}mm`, '调整板框尺寸'); }
  else checks.push({ id: 'min_size', label: '板尺寸', ok: false, detail: '无板框', fix: 'pcb_set_board_outline' });
  push('copper_to_edge', pcb?.edgeClearanceOk ?? null, pcb?.edgeClearanceMil !== undefined ? `${pcb.edgeClearanceMil}mil` : '需要 DRC 详细结果（含板边间距规则）', '铜到板边 ≥0.3mm');
  const minW = pcb?.minTraceMil; push('min_trace', minW === undefined ? null : minW >= JLC_CAPABILITY.minTraceWidthMil, minW === undefined ? '无走线或未统计' : `最小线宽 ${minW}mil（工艺下限 ${JLC_CAPABILITY.minTraceWidthMil}mil）`, '加宽细线到 ≥6mil');
  const minVia = pcb?.minViaMm; push('min_via', minVia === undefined ? null : minVia >= JLC_CAPABILITY.minViaDrillMm, minVia === undefined ? '无过孔' : `最小孔径 ${minVia}mm（下限 ${JLC_CAPABILITY.minViaDrillMm}mm）`, '过孔 ≥0.3/0.6mm');
  push('silk_text', pcb?.silkText ? true : null, pcb?.silkText ? `${pcb.silkText} 条丝印` : '无丝印文本', 'pcb_silkscreen');
  push('no_zero_drills', pcb?.zeroDrills ? false : true, pcb?.zeroDrills ? `发现 ${pcb.zeroDrills} 个 0 孔径孔` : '正常', '检查封装焊盘');
  push('unrouted', pcb?.unrouted === 0, pcb?.unrouted === undefined ? '未知' : pcb.unrouted ? `未布线 ${pcb.unrouted}` : '全部布通', 'pcb_auto_route');
  push('drc_clean', pcb?.drc ? pcb.drc.count === 0 : null, pcb?.drc ? `DRC ${pcb.drc.count} 项` : '未运行 DRC', 'pcb_run_drc → pcb_drc_autofix');
  push('layer_count', pcb?.layers ? [1, 2, 4, 6, 8].includes(pcb.layers) : null, pcb?.layers ? `${pcb.layers} 层` : '未知', '2 层最经济');
  const fails = checks.filter((c) => c.ok === false); const unknown = checks.filter((c) => c.ok === null);
  const score = Math.round((checks.filter((c) => c.ok === true).length / checks.length) * 100);
  return { ok: fails.length === 0, score, ready: fails.length === 0 && unknown.length === 0, checks, fails, unknown, summary: fails.length ? `⛔ ${fails.length} 项未通过，${unknown.length} 项待确认` : unknown.length ? `⚠️ 无失败项，但 ${unknown.length} 项待确认（建议跑 DRC/导出后复核）` : '✅ 可以投厂！', fixes: [...new Set(fails.map((c) => c.fix).filter(Boolean))] };
}
