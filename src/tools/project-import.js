// ⚡ 电小樱 · PCB 工程导入与分析工具
//
// 解决什么问题：用户手里有一堆现成的立创EDA 工程（.eprj/.eprj2/.eprj3），
// 想快速搞清楚「这些板子是干什么的、值不值得改、接下来怎么开发」。
// 本组工具不依赖立创EDA 运行，直接解析工程文件的 SQLite 数据。
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { tool } from './registry.js';
import { parseEprjFile, scanEprjFiles, toAiDigest, isFolderProject } from '../core/eprj.js';
import { analyzeProject, compareProjects, fallbackAnalysis } from '../core/ai/project-analyzer.js';
import { hub } from '../core/events.js';
import { publish } from '../core/publish.js';

/** 统一读取一个工程（支持路径或目录） */
function loadOne(p) {
  let file = String(p).replace(/\\/g, '/');
  try {
    const st = fs.statSync(file);
    if (st.isDirectory()) {
      // 文件夹型 .eprj3 工程：目录本身就是工程
      if (isFolderProject(file)) return parseEprjFile(file);
      const hit = scanEprjFiles(file);
      if (!hit.length) return { ok: false, error: `目录里没有 .eprj 工程：${file}`, path: file };
      file = hit[0].path;
    }
  } catch (e) { return { ok: false, error: `路径不可访问：${e.message}`, path: file }; }
  return parseEprjFile(file);
}

tool('project_import_scan', {
  title: '扫描可导入工程', group: 'project', readOnly: true,
  description: '📂 扫描指定目录里的所有立创EDA工程（.eprj/.eprj2/.eprj3），列出名称/大小/修改时间/是否可解析。不传 dir 则扫描配置里的 projectsDir。',
  schema: {
    dir: z.string().optional().describe('要扫描的目录（默认 cfg.projectsDir，即 LCEDA-Pro 工程目录）'),
    recursive: z.boolean().optional().describe('是否递归子目录（默认 false）'),
  },
  async run(ctx, a) {
    const dir = (a.dir || ctx.cfg.projectsDir || '').replace(/\\/g, '/');
    if (!dir) return { ok: false, error: '没有配置 projectsDir，请传 dir' };
    if (!fs.existsSync(dir)) return { ok: false, error: `目录不存在：${dir}` };
    const files = scanEprjFiles(dir, { recursive: !!a.recursive });
    const out = [];
    for (const f of files.slice(0, 200)) {
      let probe = null;
      try { probe = parseEprjFile(f.path); } catch { /* ignore */ }
      const s = probe?.summary || {};
      out.push({
        name: f.name, path: f.path, sizeKB: Math.round(f.size / 1024), modified: f.modified,
        readable: !!probe?.ok,
        preview: probe?.ok ? { project: probe.project?.name || null, parts: s.partCount || 0, nets: s.netCount || 0, pcbDocs: s.pcbCount || 0, tracks: s.trackCount || 0 } : null,
        warning: probe?.warnings?.[0] || null,
      });
    }
    hub.log('project', `🔍 扫描工程目录：${out.length} 个文件`, { dir });
    return { ok: true, dir, count: out.length, files: out, tip: '用 project_import_analyze(files=[...]) 分析选中的工程' };
  },
});

tool('project_import_parse', {
  title: '解析工程文件（不调 AI）', group: 'project', readOnly: true,
  description: '🔬 直接解析 .eprj 文件，输出完整的器件清单/网络/PCB 统计（不调用 AI，零成本）。用于快速确认工程内容和解析是否正常。',
  schema: {
    file: z.string().describe('工程文件路径（.eprj/.eprj2/.eprj3，或包含工程的目录）'),
    detail: z.boolean().optional().describe('是否返回完整器件清单（默认 true）'),
  },
  async run(ctx, a) {
    const r = loadOne(a.file);
    if (!r.ok) return r;
    hub.log('project', `🔬 解析工程 ${r.project?.name || r.name}`, { parts: r.summary?.partCount });
    const base = { ok: true, project: r.project, summary: r.summary, warnings: r.warnings, digest: toAiDigest(r) };
    if (a.detail !== false) {
      base.schematics = r.schematics.map((s) => ({ title: s.title, parts: s.parts, wires: s.wires, wireSegments: s.wireSegments, elementCount: s.elementCount }));
      base.pcbs = r.pcbs.map((p) => ({ title: p.title, components: p.components.length, nets: p.nets, tracks: p.tracks, trackLength: p.trackLength, vias: p.vias, pads: p.pads, unit: p.unit, elementCount: p.elementCount }));
    }
    return base;
  },
});

tool('project_import_analyze', {
  title: '⚡ 工程导入 AI 分析', group: 'project', readOnly: true,
  description: '⚡⚡ 核心功能：导入一个或多个现成 PCB 工程（.eprj），解析器件/网络/PCB 数据后交给 AI 大模型，输出【项目识别 + 项目方案 + 工程软件端开发路线 + 开发建议】。支持多工程对比分析。未配置 AI 时降级为规则分析。',
  schema: {
    files: z.array(z.string()).describe('工程文件路径数组（支持 .eprj/.eprj2/.eprj3，或工程目录）'),
    focus: z.string().optional().describe('特别关注点，如 "能不能改成 ESP32 版本" / "评估量产风险"'),
    mode: z.enum(['auto', 'single', 'compare']).optional().describe('auto=按文件数自动选；single=逐个分析；compare=对比分析（默认 auto）'),
    publish: z.boolean().optional().describe('是否把分析报告发布到个人网站/手机端（默认 false）'),
    max_parts: z.number().optional().describe('喂给 AI 的器件清单上限（默认 120，越大越准但越贵）'),
  },
  async run(ctx, a) {
    const files = Array.isArray(a.files) ? a.files : [a.files].filter(Boolean);
    if (!files.length) return { ok: false, error: '至少传一个 files 路径' };

    // 1) 解析全部
    const parsed = [];
    const failures = [];
    for (const f of files) {
      const r = loadOne(f);
      if (r.ok) parsed.push({ input: f, parsed: r });
      else failures.push({ input: f, error: r.error, warnings: r.warnings });
    }
    if (!parsed.length) return { ok: false, error: '没有可解析的工程', failures };

    const mode = a.mode && a.mode !== 'auto' ? a.mode : (parsed.length > 1 ? 'compare' : 'single');
    const aiReady = !!ctx.ai?.configured;
    const results = [];

    // 2) 逐个分析（single 模式，或 compare 模式下也附带摘要）
    for (const item of parsed) {
      const p = item.parsed;
      let analysis = null;
      if (aiReady) {
        ctx.hub.track('aiCalls');
        const r = await analyzeProject(ctx.ai, p, { focus: a.focus, maxParts: a.max_parts });
        analysis = r.ok ? r : { ok: false, error: r.error, digest: r.digest };
      } else {
        analysis = fallbackAnalysis(p);
      }
      results.push({
        input: item.input,
        project: p.project,
        summary: p.summary,
        warnings: p.warnings,
        analysis: analysis.analysis || null,
        error: analysis.error || null,
        partial: analysis.partial || false,
        rawText: analysis.rawText || null,
        fallback: !!analysis.fallback,
        note: analysis.note || null,
      });
    }

    // 3) 多工程对比
    let comparison = null;
    if (mode === 'compare' && parsed.length > 1) {
      if (aiReady) {
        ctx.hub.track('aiCalls');
        const c = await compareProjects(ctx.ai, parsed);
        comparison = c.ok ? c.comparison : { ok: false, error: c.error, rawText: c.rawText };
      } else {
        comparison = {
          overview: '未配置 AI，无法生成对比分析。以下为基础统计对比。',
          projects: parsed.map(({ parsed: p }) => {
            const s = p.summary || {};
            const complexity = (s.partCount || 0) > 60 ? '复杂' : (s.partCount || 0) > 20 ? '中等' : '简单';
            return { name: p.project?.name || p.name, type: '未知（需 AI）', complexity, boardType: '-', purpose: '-', highlights: `${s.partCount || 0} 器件 / ${s.netCount || 0} 网络 / ${s.trackCount || 0} 走线` };
          }),
          recommendation: { bestForLearning: '需配置 AI 判断', bestAsProduct: '需配置 AI 判断', suggestedCombination: '需配置 AI 判断' },
        };
      }
    }

    hub.log('project', `⚡ 工程 AI 分析：${parsed.length} 个工程${aiReady ? '' : '（未配 AI，规则分析）'}`, { files: parsed.map((x) => x.parsed.name) });

    // 4) 可选：发布报告
    let published = null;
    if (a.publish) {
      try {
        const md = buildMarkdown(results, comparison);
        published = publish(ctx, {
          project: results[0]?.project?.name || 'imported',
          type: 'report',
          title: `工程分析报告 · ${results.map((r) => r.project?.name || '未命名').join(' / ')}`.slice(0, 80),
          summary: '工程导入 AI 分析',
          files: [
            { name: 'report.md', string: md, mime: 'text/markdown' },
            { name: 'analysis.json', string: JSON.stringify({ results, comparison }, null, 1), mime: 'application/json' },
          ],
        });
      } catch (e) { published = { error: e.message }; }
    }

    return {
      ok: true,
      mode,
      ai: aiReady ? { provider: ctx.aiStatus().providerName, model: ctx.aiStatus().model } : { configured: false, reason: ctx.aiStatus().reason },
      count: results.length,
      failures,
      results,
      comparison,
      published: published ? { site: published.urls, localPreview: published.localPreview } : null,
      tip: aiReady ? '想深入某个方向：ai_consult(question=..., context=分析结果) 继续追问' : '配置 AI 后可得完整方案：node bin/lceda-mcp.js setup --ai --provider zhipu --key <KEY>',
    };
  },
});

/** 把分析结果渲染成 Markdown（用于发布到网站） */
function buildMarkdown(results, comparison) {
  const L = [];
  L.push(`# 工程导入分析报告`);
  L.push('');
  L.push(`> 生成时间：${new Date().toLocaleString('zh-CN')} · 电小樱 SakuraEDA MCP`);
  L.push('');
  for (const r of results) {
    const a = r.analysis || {};
    const s = r.summary || {};
    L.push(`## ${r.project?.name || '未命名工程'}`);
    L.push('');
    L.push(`**规模**：器件 ${s.partCount || 0} 个 · 网络 ${s.netCount || 0} 个 · 走线 ${s.trackCount || 0} 条 · 过孔 ${s.viaCount || 0} 个 · PCB ${s.pcbCount || 0} 块`);
    L.push('');
    if (r.fallback) L.push(`> ⚠️ ${r.note}`);
    if (a.identity) {
      L.push(`### 项目识别`);
      L.push(`- **类型**：${a.identity.boardType || '-'}`);
      L.push(`- **用途**：${a.identity.purpose || '-'}`);
      L.push(`- **主控**：${a.identity.mcu || '未识别'}`);
      if (a.identity.keyChips?.length) L.push(`- **主要芯片**：${a.identity.keyChips.join(', ')}`);
      if (a.identity.powerArchitecture) L.push(`- **供电**：${a.identity.powerArchitecture}`);
      if (a.identity.interfaces?.length) L.push(`- **接口**：${a.identity.interfaces.join(', ')}`);
    }
    if (a.assessment) {
      L.push('');
      L.push(`### 设计评估`);
      L.push(`- **成熟度**：${a.assessment.maturity || '-'}`);
      if (a.assessment.strengths?.length) { L.push(`- **优点**：`); for (const x of a.assessment.strengths) L.push(`  - ${x}`); }
      if (a.assessment.risks?.length) {
        L.push(`- **风险**：`);
        for (const x of a.assessment.risks) L.push(`  - [${x.level}] **${x.item}** — ${x.why}${x.fix ? ` → ${x.fix}` : ''}`);
      }
    }
    if (a.plan) {
      L.push('');
      L.push(`### 项目方案`);
      L.push(a.plan.summary || '');
      if (a.plan.optimizations?.length) {
        L.push('');
        L.push(`| 方向 | 建议 | 收益 | 工作量 |`);
        L.push(`|---|---|---|---|`);
        for (const o of a.plan.optimizations) L.push(`| ${o.area} | ${o.suggestion} | ${o.benefit || '-'} | ${o.effort || '-'} |`);
      }
      if (a.plan.nextActions?.length) { L.push(''); L.push(`**下一步**：`); for (const x of a.plan.nextActions) L.push(`- ${x}`); }
    }
    if (a.devRoadmap?.phases?.length) {
      L.push('');
      L.push(`### 工程软件端开发路线`);
      for (const p of a.devRoadmap.phases) {
        L.push(`#### ${p.name}`);
        if (p.goal) L.push(`**目标**：${p.goal}`);
        if (p.tasks?.length) for (const t of p.tasks) L.push(`- ${t}`);
        if (p.deliverable) L.push(`**交付物**：${p.deliverable}`);
        if (p.estimate) L.push(`**工期**：${p.estimate}`);
        L.push('');
      }
      if (a.devRoadmap.toolchain?.length) L.push(`**工具链**：${a.devRoadmap.toolchain.join(', ')}`);
      if (a.devRoadmap.testPlan?.length) { L.push(''); L.push(`**测试计划**：`); for (const x of a.devRoadmap.testPlan) L.push(`- ${x}`); }
    }
    if (a.devAdvice) {
      L.push('');
      L.push(`### 开发建议`);
      const sections = [['firmware', '固件开发'], ['debug', '调试'], ['manufacturing', '打样/量产'], ['learningPath', '学习路径']];
      for (const [k, label] of sections) {
        if (a.devAdvice[k]?.length) { L.push(`**${label}**：`); for (const x of a.devAdvice[k]) L.push(`- ${x}`); L.push(''); }
      }
    }
    L.push('---');
    L.push('');
  }
  if (comparison) {
    L.push(`## 多工程对比`);
    L.push('');
    L.push(comparison.overview || '');
    L.push('');
    if (comparison.projects?.length) {
      L.push(`| 工程 | 类型 | 复杂度 | 用途 |`);
      L.push(`|---|---|---|---|`);
      for (const p of comparison.projects) L.push(`| ${p.name} | ${p.type} | ${p.complexity} | ${p.purpose} |`);
    }
    if (comparison.comparison?.reuseOpportunities?.length) {
      L.push('');
      L.push(`**复用机会**：`);
      for (const r of comparison.comparison.reuseOpportunities) L.push(`- ${r.from} → ${r.to}：${r.what}（${r.how}）`);
    }
    if (comparison.recommendation) {
      L.push('');
      L.push(`**建议**：`);
      if (comparison.recommendation.bestForLearning) L.push(`- 学习首选：${comparison.recommendation.bestForLearning}`);
      if (comparison.recommendation.bestAsProduct) L.push(`- 产品首选：${comparison.recommendation.bestAsProduct}`);
      if (comparison.recommendation.suggestedCombination) L.push(`- 合并方案：${comparison.recommendation.suggestedCombination}`);
    }
  }
  return L.join('\n');
}
