// ⚡ 电小樱 · MCP 工具注册框架
// 每个工具：{ name, title, description, schema(zod raw shape), run(ctx, args), readOnly?, icons? }
// server.js 会把它们注册到 McpServer，并统一处理：统计/成就/事件、错误包装、图片输出。
import { z } from 'zod';

export const TOOLS = [];
const byName = new Set();

export function tool(name, { title, description, schema = {}, run, readOnly = false, group = 'general', annotations }) {
  if (byName.has(name)) throw new Error(`工具重名：${name}`);
  byName.add(name);
  const t = { name, title: title || name, description, schema, run, readOnly, group, annotations: annotations || { readOnlyHint: !!readOnly } };
  TOOLS.push(t);
  return t;
}

export const toolsByGroup = () => { const g = {}; for (const t of TOOLS) (g[t.group] ||= []).push(t); return g; };

/** 工具内调用另一个工具（编排用：auto_design / design_review 等） */
export async function callTool(ctx, name, args = {}) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return { ok: false, error: `未知工具 ${name}` };
  try { return await t.run(ctx, args); } catch (e) { return { ok: false, error: e.message, tool: name }; }
}

/** 跨工具模块共享的会话状态（最近布局方案 / 最近固件报告与效果清单） */
export const sharedState = { lastPlan: null, firmware: null, manifest: null, lastDesign: null };

// 常用 zod 片段
export const zz = {
  mm: z.number().describe('毫米'), opt: (s) => s.optional(), bool: z.boolean().optional(),
  des: z.string().describe('位号，如 R1 / U2'), lcsc: z.string().describe('立创商城 C 编号，如 C25804'),
};

/** 统一结果包装：文本 JSON（可带图片） */
export function jsonResult(value, { image, imageMime } = {}) {
  const text = JSON.stringify(value, null, 1);
  const content = image ? [{ type: 'text', text }, { type: 'image', data: image, mimeType: imageMime || 'image/png' }] : [{ type: 'text', text }];
  return { content, structuredContent: value };
}
