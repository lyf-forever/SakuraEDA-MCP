// ⚡ 电小樱 · 工程导入 AI 分析
//
// 把 .eprj 解析结果交给大模型，产出四类内容：
//   1) 项目识别    —— 这是什么板子、用途、主控/外设、供电架构
//   2) 项目方案    —— 改进方案（选型/拓扑/降本/可制造性）
//   3) 开发路线    —— 固件/工程软件端的开发路线（阶段、里程碑、时间估算）
//   4) 开发建议    —— 风险点、验证清单、调试建议、量产注意
import { PERSONA } from './advisor.js';
import { toAiDigest } from '../eprj.js';

const SYSTEM = `${PERSONA}

你现在的任务：分析用户导入的现成 PCB 工程（从立创EDA .eprj 文件中解析出的器件清单/网络/PCB 统计），
输出一份结构化的工程开发分析报告。

要求：
- 基于**实际数据**说话，不要编造工程里没有的器件。器件清单为空就说"未检测到器件"。
- 区分「观测到的事实」和「你的推断」。推断要标明（例如"推测为 51 单片机最小系统板"）。
- 输出必须是**严格 JSON**，结构如下：
{
  "identity": {
    "boardType": "板子类型（如：51单片机核心板 / DC-DC降压模块 / USB转串口）",
    "purpose": "这块板子用来做什么（1-2 句）",
    "mcu": "主控型号，没有就写 null",
    "keyChips": ["主要芯片型号"],
    "powerArchitecture": "供电架构描述（输入电压→转换→输出电压）",
    "interfaces": ["对外接口（USB/排针/网口/...）"],
    "confidence": "high|medium|low"
  },
  "assessment": {
    "maturity": "原型|可打样|可量产|未知",
    "strengths": ["设计上做得好的地方"],
    "risks": [{"level":"high|medium|low","item":"风险点","why":"为什么是风险","fix":"怎么改"}]
  },
  "plan": {
    "summary": "项目改进方案总述（2-3 句）",
    "optimizations": [{"area":"选型|拓扑|降本|可制造性|EMC|热设计","suggestion":"具体建议","benefit":"收益","effort":"低|中|高"}],
    "nextActions": ["接下来最该做的 3-5 件事"]
  },
  "devRoadmap": {
    "phases": [
      {"name":"阶段名","goal":"阶段目标","tasks":["具体任务"],"deliverable":"交付物","estimate":"预估工期"}
    ],
    "toolchain": ["建议的软件工具链（编译器/IDE/SDK/调试器）"],
    "testPlan": ["验证/测试项"]
  },
  "devAdvice": {
    "firmware": ["固件开发要点"],
    "debug": ["调试建议"],
    "manufacturing": ["打样/量产注意事项"],
    "learningPath": ["如果想学会这块板，按什么顺序学"]
  }
}`;

/** 调用 AI 分析一个已解析的工程 */
export async function analyzeProject(ai, parsed, opts = {}) {
  const digest = toAiDigest(parsed, { maxParts: opts.maxParts || 120, maxNets: opts.maxNets || 60 });
  const focus = opts.focus ? `\n\n【用户特别关注】${opts.focus}` : '';
  const extra = opts.extraContext ? `\n\n【补充背景】${typeof opts.extraContext === 'string' ? opts.extraContext : JSON.stringify(opts.extraContext)}` : '';
  const prompt = `请分析下面这个从立创EDA工程文件解析出来的数据，输出工程开发分析报告 JSON。\n\n${digest}${focus}${extra}`;

  let r;
  try {
    r = await ai.chat({ system: SYSTEM, messages: [prompt], json: true, maxTokens: Math.min(opts.maxTokens || 3000, 8000), temperature: 0.35 });
  } catch (e) {
    return { ok: false, error: e.message, code: e.code, digest };
  }
  const data = r.json || null;
  if (!data) {
    // 模型没按 JSON 输出：保留原文，避免丢结果
    return { ok: true, partial: true, rawText: r.text, digest, usage: r.usage, note: '模型未返回可解析 JSON，已保留原文' };
  }
  return { ok: true, analysis: data, digest, usage: r.usage, model: r.model };
}

/** 多工程对比分析 */
export async function compareProjects(ai, items, opts = {}) {
  const parts = items.map((it, i) => {
    const s = it.parsed.summary || {};
    return `【工程 ${i + 1}】${it.parsed.project?.name || it.parsed.name}
  器件 ${s.partCount || 0} 个 / 网络 ${s.netCount || 0} / 走线 ${s.trackCount || 0} / 过孔 ${s.viaCount || 0} / PCB 器件 ${s.pcbComponentCount || 0}
  器件分类：${Object.entries(s.partTypes || {}).map(([k, v]) => `${k}×${v}`).join(', ') || '无'}
  主要器件：${(it.parsed.schematics[0]?.parts || []).slice(0, 15).map((p) => p.designator + ':' + p.symbol).join(', ') || '无'}`;
  }).join('\n\n');

  const system = `${PERSONA}

你在做多工程对比分析。用户导入了 ${items.length} 个 PCB 工程，请对比它们的定位、复杂度、重合度与可复用部分，
并给出「哪些能合并/复用」「哪个更适合作为学习起点或产品基础」。

严格输出 JSON：
{
  "overview": "总体对比结论（3-4 句）",
  "projects": [{"name":"工程名","type":"类型","complexity":"简单|中等|复杂","boardType":"板子类型","purpose":"用途","highlights":"亮点"}],
  "comparison": {
    "similarities": ["共同点"],
    "differences": ["主要差异"],
    "reuseOpportunities": [{"from":"工程A","to":"工程B","what":"可复用的部分","how":"怎么复用"}]
  },
  "recommendation": {
    "bestForLearning": "最适合学习的工程及原因",
    "bestAsProduct": "最适合做产品的工程及原因",
    "suggestedCombination": "如果要把这些工程能力合并，建议怎么做"
  }
}`;

  let r;
  try {
    r = await ai.chat({ system, messages: [`以下是 ${items.length} 个工程的数据：\n\n${parts}`], json: true, maxTokens: 3000, temperature: 0.35 });
  } catch (e) {
    return { ok: false, error: e.message, code: e.code };
  }
  return { ok: true, comparison: r.json || null, rawText: r.json ? null : r.text, usage: r.usage };
}

/** 没配 AI 时，用规则生成基础分析（保证功能可用） */
export function fallbackAnalysis(parsed) {
  const s = parsed.summary || {};
  const parts = [];
  for (const sch of parsed.schematics || []) for (const p of sch.parts || []) parts.push(p);
  const findChip = (re) => parts.find((p) => re.test(String(p.symbol || p.name || '')) || re.test(String(p.device || '')));
  const mcu = findChip(/STC|STM32|STM8|GD32|CH32|ESP32|ESP8266|ATmega|AT89|NXP|LPC|RP2040|nRF|K230/i);
  const hasUsb = parts.some((p) => /USB|TYPE-C/i.test(p.symbol || p.name || p.device || '') || /^USB/i.test(p.designator));
  const hasLdo = parts.some((p) => /AMS1117|LDO|LM1117|MP1584|MT3608|TPS|TLV|XC6206|ME6211/i.test(p.symbol || p.name || p.device || ''));
  const hasWireless = parts.find((p) => /ESP32|ESP8266|nRF|BLUETOOTH|BT|WIFI/i.test(p.symbol || p.name || p.device || ''));
  const hasEthernet = parts.some((p) => /LAN8720|W5500|KSZ|RJ45|ETHERNET/i.test(p.symbol || p.name || p.device || ''));
  const hasScreen = parts.some((p) => /LCD|OLED|TFT|FPC/i.test(p.symbol || p.name || p.device || ''));

  const typeBits = [];
  if (mcu) typeBits.push(`${String(mcu.symbol || mcu.name || mcu.device).replace(/[._]\d+$/, '')} 主控板`);
  if (hasLdo) typeBits.push('电源类板卡');
  if (hasWireless) typeBits.push('无线通信');
  if (hasEthernet) typeBits.push('以太网');
  if (hasScreen) typeBits.push('带显示');
  const type = typeBits.length ? [...new Set(typeBits)].join(' / ') : '电子模块';
  const motor = parts.filter((p) => /^U\d/i.test(p.designator)).map((p) => String(p.symbol || p.name || p.device).replace(/[._]\d+$/, ''));

  const risks = [];
  if ((s.pcbCount || 0) === 0) risks.push({ level: 'high', item: 'PCB 尚未布板', why: '工程里没有 PCB 数据（只有原理图）', fix: '先在 EDA 里完成布局布线，再导入分析' });
  if ((s.trackCount || 0) === 0 && (s.pcbCount || 0) > 0) risks.push({ level: 'medium', item: 'PCB 没有走线', why: '只有器件摆放，没有实际布线', fix: '完成布线后再评估信号完整性' });
  if ((s.viaCount || 0) > 300) risks.push({ level: 'low', item: `过孔数量较多（${s.viaCount}）`, why: '可能增加制造成本，也可能意味着层数使用偏多', fix: '检查是否可以优化布线路径' });
  if ((s.partCount || 0) > 150) risks.push({ level: 'medium', item: '器件数量较多', why: 'BOM 管理和贴片成本上升，调试复杂度高', fix: '评估器件整合与模块化方案' });
  if (!mcu && (s.partCount || 0) > 0) risks.push({ level: 'low', item: '未识别到主控芯片', why: '可能为纯模拟/电源板，或主控型号不在规则库中', fix: '配置 AI 后由大模型识别' });

  return {
    ok: true,
    fallback: true,
    note: '未配置 AI 大模型，以下为基于规则的基础分析。配置 AI 后可得完整的项目方案与开发路线。',
    analysis: {
      identity: {
        boardType: type,
        purpose: `包含 ${s.schematicCount || 0} 页原理图、${s.pcbCount || 0} 块 PCB、${s.partCount || 0} 个器件、${s.netCount || 0} 个网络${hasUsb ? '，带 USB 接口' : ''}${hasLdo ? '，含稳压电路' : ''}${hasWireless ? '，带无线模块' : ''}${hasEthernet ? '，带以太网' : ''}。`,
        mcu: mcu ? String(mcu.symbol || mcu.name || mcu.device).replace(/[._]\d+$/, '') : null,
        keyChips: [...new Set(motor)].slice(0, 8),
        powerArchitecture: hasLdo ? '含线性/开关稳压器件（需人工确认输入输出规格）' : '未识别到稳压器件（可能为外部供电）',
        interfaces: [...(hasUsb ? ['USB'] : []), ...(hasEthernet ? ['以太网'] : []), ...(hasScreen ? ['显示接口'] : [])],
        confidence: 'low',
      },
      assessment: {
        maturity: (s.pcbCount || 0) > 0 && (s.trackCount || 0) > 10 ? '可打样' : '原型',
        strengths: [`已完成 ${s.schematicCount || 0} 页原理图与 ${s.pcbCount || 0} 块 PCB`, `放置 ${s.partCount || 0} 个器件、布了 ${s.trackCount || 0} 条走线、${s.viaCount || 0} 个过孔`],
        risks,
      },
      plan: { summary: '需要 AI 大模型才能给出针对性的改进方案。', optimizations: [], nextActions: ['配置 AI：node bin/lceda-mcp.js setup --ai --provider zhipu --key <KEY>', '重新运行 project_import_analyze'] },
      devRoadmap: { phases: [], toolchain: [], testPlan: [] },
      devAdvice: { firmware: [], debug: [], manufacturing: [], learningPath: [] },
    },
  };
}
