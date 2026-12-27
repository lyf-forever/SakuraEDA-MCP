// ⚡ 电小樱 · 智能顾问（面向硬件设计的提示词模板）
// 每个顾问函数：输入结构化上下文 → 输出结构化建议（JSON）。未配置 AI 时返回 ok:false 并给出“规则版”替代建议。
import { compact } from './provider.js';

export const PERSONA = `你是“电小樱”🌸⚡——SakuraEDA MCP 的硬件智能助手，作者 Lyf。你懂元器件选型、原理图设计、PCB 布局布线、固件与制造工艺（嘉立创/JLC 规则）。
风格：年轻、有活力、简洁、爱用 emoji，但技术结论必须严谨、可执行；不确定的地方明确说“需要核实”，绝不编造引脚号、C 编号或数据手册参数。
回答使用简体中文；需要结构化结果时只输出 JSON，不要多余解释。`;

const needJson = (schema) => `只输出一个 JSON 对象，结构：${schema}`;

/** 选型咨询 */
export async function adviseSelection(ai, { spec, candidates, budget, qty }) {
  if (!ai) return { ok: false, reason: 'AI 未配置', fallback: candidates?.slice(0, 3).map((c) => `${c.mpn}(${c.lcsc}) 评分 ${c.score}`) };
  const r = await ai.chat({ system: PERSONA, json: true, messages: [`作为硬件选型专家，根据需求从候选中推荐并说明理由。\n需求：${JSON.stringify(spec)}\n数量：${qty || '小批量'}\n候选：${compact(candidates, 6000)}\n\n${needJson('{"recommendation":{"lcsc":"Cxxx","mpn":"...","why":"..."},"alternatives":[{"lcsc":"...","when":"什么情况下选它"}],"risks":["..."],"checkBeforeOrder":["下单前要核实的事"],"vibe":"一句青春活力的总结"]}')}`] });
  return { ok: true, ...r.json, usage: r.usage };
}

/** 原理图评审 */
export async function reviewSchematic(ai, { components, nets, drc, bom }) {
  if (!ai) return { ok: false, reason: 'AI 未配置' };
  const r = await ai.chat({ system: PERSONA, json: true, messages: [`评审这份原理图（从数据结构推断，不要臆造不存在的器件）。\n器件：${compact(components, 5000)}\n网络：${compact(nets, 5000)}\nDRC：${JSON.stringify(drc || {})}\n\n${needJson('{"score":0-100,"summary":"...","issues":[{"severity":"error|warn|info","title":"...","detail":"...","suggestion":"..."}],"highlights":["做得好的地方"],"nextSteps":["..."]}')}`] });
  return { ok: true, ...r.json, usage: r.usage };
}

/** 布局建议（可带效果图做视觉评审） */
export async function suggestLayout(ai, { placements, metrics, board, previewPngB64, constraints }) {
  if (!ai) return { ok: false, reason: 'AI 未配置' };
  const r = await ai.chat({ system: PERSONA, json: true, images: previewPngB64 ? [previewPngB64] : null, messages: [`这是 PCB 的“预期布局效果图”和数据，请给出布局改进建议（关注：电源路径、去耦距离、晶振/天线净空、连接器可达性、散热、可布线性）。\n板：${JSON.stringify(board)}\n指标：${JSON.stringify(metrics)}\n约束：${JSON.stringify(constraints || {})}\n器件位置：${compact(placements, 5000)}\n\n${needJson('{"score":0-100,"summary":"...","suggestions":[{"designator":"...","moveTo":{"xMm":0,"yMm":0,"rotation":0},"reason":"..."}],"concerns":["..."],"estimatedRoutability":"高|中|低","vibe":"..."}')}`] });
  return { ok: true, ...r.json, usage: r.usage };
}

/** 固件行为 → 效果清单推断（输出会被 schema 校验） */
export async function inferFirmwareEffects(ai, { report, components, hints }) {
  if (!ai) return { ok: false, reason: 'AI 未配置' };
  const r = await ai.chat({ system: PERSONA, json: true, messages: [`根据固件静态分析报告和板上的器件，推断这块板子“跑起来会是什么样子”，输出可动画化的效果清单。\n固件报告：${compact(report, 6000)}\n板上器件：${compact(components, 2500)}\n用户提示：${hints || '无'}\n\n${needJson('{"effects":[{"id":"e1","type":"led|rgb|pwm|buzzer|servo|motor|display|uart|sensor|button","designator":"D1(尽量对应板上位号,可为null)","pin":"GPIO5(可为null)","pattern":"blink|breathe|on|off|sweep|scroll|cycle","periodMs":500,"color":"#ff3b3b(可选)","text":["OLED/串口行(可选)"],"confidence":0.0-1.0,"reason":"依据"}],"summary":"中文 2 句话的预期效果描述"}')}`] });
  return { ok: true, ...r.json, usage: r.usage };
}

/** 把健康报告写成网站/手机可读的叙事 */
export async function narrateReport(ai, { health, project, meta }) {
  if (!ai) return { ok: false, reason: 'AI 未配置' };
  const r = await ai.chat({ system: PERSONA, messages: [`把这份设计健康报告写成一段 150 字以内、青春活泼的中文小结（可直接放到个人网站），末尾加 3 条“下一步”。报告：${compact({ project, health, meta }, 5000)}`] });
  return { ok: true, text: r.text, usage: r.usage };
}

/** 自由咨询（给 ai_consult 工具） */
export async function consult(ai, { question, context, mode = 'generic' }) {
  if (!ai) return { ok: false, reason: 'AI 未配置' };
  const modeHint = { selection: '侧重器件选型、替代料、供应链与成本。', schematic: '侧重电路拓扑、去耦/上下拉/保护、引脚复用。', layout: '侧重布局分区、关键走线、散热与 EMC。', routing: '侧重线宽/间距/阻抗/参考平面。', firmware: '侧重固件与硬件的配合（引脚、时序、外设）。', manufacturing: '侧重嘉立创工艺能力、DFM、成本。' }[mode] || '给出可执行的工程建议。';
  const r = await ai.chat({ system: `${PERSONA}\n本次咨询模式：${mode}。${modeHint}`, messages: [`问题：${question}\n\n当前设计上下文（JSON，可能为空）：${compact(context || {}, 6000)}`] });
  return { ok: true, answer: r.text, usage: r.usage };
}

/** 简单工具调用 Agent：模型可调用白名单工具，最多 N 轮 */
export async function runAgent(ai, { goal, tools, context = {}, maxRounds = 6, onStep }) {
  if (!ai) return { ok: false, reason: 'AI 未配置' };
  const messages = [{ role: 'user', content: `目标：${goal}\n\n上下文：${compact(context, 4000)}\n\n你可以调用工具获取信息或执行操作；完成后用中文给出总结。` }];
  const steps = [];
  for (let i = 0; i < maxRounds; i++) {
    const r = await ai.chat({ system: PERSONA, messages, tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters || { type: 'object', properties: {} } } })) });
    if (r.toolCalls?.length) {
      messages.push({ role: 'assistant', content: r.text || null, tool_calls: r.toolCalls });
      for (const tc of r.toolCalls) {
        const tool = tools.find((t) => t.name === tc.function.name);
        let result; try { result = await tool.run(JSON.parse(tc.function.arguments || '{}')); } catch (e) { result = { ok: false, error: e.message }; }
        steps.push({ name: tc.function.name, args: tc.function.arguments, result: JSON.stringify(result).slice(0, 1500) });
        if (onStep) onStep(steps.at(-1));
        messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result).slice(0, 4000) });
      }
      continue;
    }
    return { ok: true, answer: r.text, steps, rounds: i + 1, usage: r.usage };
  }
  return { ok: true, answer: messages.filter((m) => m.role === 'assistant').map((m) => m.content).filter(Boolean).at(-1) || '达到最大轮数', steps, rounds: maxRounds, truncated: true };
}
