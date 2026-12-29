// ⚡ 电小樱 · 测试工程清理工具（MCP）
//
// 一次性的 auto_design / 真机验收会在 EDA 工程目录留下大量测试工程。
// 本组工具提供：扫描 → 备份 → 删除 → 清理 EDA 最近记录 → 恢复。
import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs';
import { tool } from './registry.js';
import { hub } from '../core/events.js';
import {
  scanTestProjects, backupToTrash, removeProjects, restoreFromTrash,
  cleanEdaRecentRecords, guessEdaDbPath, DEFAULT_TEST_PATTERNS, isEdaRunning,
} from '../core/project-cleanup.js';

const trashRoot = (ctx) => path.join(ctx.cfg.dataDir || '.', 'trash-projects');

tool('project_cleanup_scan', {
  title: '扫描测试工程', group: 'project', readOnly: true,
  description: '🧹 扫描工程目录里由自动化验收产生的测试工程（sakura-auto-* / 最小验证-* / 电小樱实测板-* / T-A..C / sk-real-test），列出体积/文件数，不删除任何东西。',
  schema: {
    dir: z.string().optional().describe('工程根目录（默认 cfg.projectsDir）'),
    patterns: z.array(z.string()).optional().describe('自定义匹配正则（默认用内置的测试命名规则）'),
    protect: z.array(z.string()).optional().describe('保护关键词，命中则不清理（默认保护常见真实项目名）'),
  },
  async run(ctx, a) {
    const dir = (a.dir || ctx.cfg.projectsDir || '').replace(/\\/g, '/');
    const r = scanTestProjects(dir, { patterns: a.patterns, protect: a.protect });
    if (!r.ok) return r;
    hub.log('project', `🧹 扫描测试工程：${r.candidates.length} 个（${r.totalMB} MB）`, { dir });
    return { ...r, trashRoot: trashRoot(ctx).replace(/\\/g, '/'), tip: '用 project_cleanup_execute 执行清理（会自动备份到回收站）' };
  },
});

tool('project_cleanup_execute', {
  title: '🧹 清理测试工程', group: 'project',
  description: '🧹 真正执行清理：先把匹配的测试工程备份到回收站（dataDir/trash-projects/<时间戳>/），再删除，并清理 EDA「最近打开」里的失效条目。默认 dry_run=true 只演练，必须传 dry_run=false 才动手。',
  schema: {
    dir: z.string().optional().describe('工程根目录（默认 cfg.projectsDir）'),
    dry_run: z.boolean().optional().describe('默认 true（只演练）；传 false 才真正删除'),
    patterns: z.array(z.string()).optional().describe('自定义匹配正则'),
    protect: z.array(z.string()).optional().describe('保护关键词'),
    keep_trash: z.boolean().optional().describe('保留回收站备份（默认 true；false 则删完不留备份）'),
    clean_eda_records: z.boolean().optional().describe('同时清理 EDA 最近打开记录（默认 true；EDA 正在运行时跳过并提示）'),
  },
  async run(ctx, a) {
    const dir = (a.dir || ctx.cfg.projectsDir || '').replace(/\\/g, '/');
    const dry = a.dry_run !== false;
    const scan = scanTestProjects(dir, { patterns: a.patterns, protect: a.protect });
    if (!scan.ok) return scan;
    if (!scan.candidates.length) return { ok: true, dryRun: dry, count: 0, message: '没有发现需要清理的测试工程 🌸', scan };

    if (dry) {
      return {
        ok: true, dryRun: true, count: scan.candidates.length, totalMB: scan.totalMB,
        candidates: scan.candidates, skipped: scan.skipped,
        tip: '这是演练结果，未删除任何文件。确认无误后传 dry_run=false 执行。',
      };
    }

    // 1) 备份
    let backup = null;
    if (a.keep_trash !== false) {
      backup = backupToTrash(scan.candidates, trashRoot(ctx));
      if (backup.failed.length) {
        return { ok: false, error: '部分工程备份失败，已中止（未删除任何文件）', backup };
      }
    }

    // 2) 删除
    const { deleted, failed } = removeProjects(scan.candidates);

    // 3) 清理 EDA 最近记录
    let records = null;
    if (a.clean_eda_records !== false) {
      const dbPath = guessEdaDbPath(dir);
      if (!dbPath) records = { ok: false, error: '没找到 EDA 数据库（database/web.db），跳过' };
      else if (await isEdaRunning()) records = { ok: false, error: '立创EDA 正在运行，请先关闭再清理最近记录（文件已删除，记录可在 EDA 关闭后重跑本工具补清）' };
      else records = await cleanEdaRecentRecords(dbPath, { removePaths: scan.candidates.map((c) => c.path) });
    }

    hub.log('project', `🧹 清理测试工程：删除 ${deleted.length} 个（${scan.totalMB} MB）`, { dir, backup: backup?.dest });
    return {
      ok: failed.length === 0,
      dryRun: false,
      deletedCount: deleted.length,
      deleted,
      failed,
      freedMB: scan.totalMB,
      backup: backup ? { dir: backup.dest, count: backup.done.length } : null,
      edaRecords: records,
      tip: backup ? `如需恢复：project_cleanup_restore(name="工程名")` : '未保留备份',
    };
  },
});

tool('project_cleanup_restore', {
  title: '从回收站恢复工程', group: 'project',
  description: '♻️ 从回收站恢复某个被清理的测试工程（默认恢复到 cfg.projectsDir）。不传 name 则列出回收站内容。',
  schema: {
    name: z.string().optional().describe('要恢复的工程名（不传则列出回收站）'),
    dir: z.string().optional().describe('恢复到哪个目录（默认 cfg.projectsDir）'),
  },
  async run(ctx, a) {
    const root = trashRoot(ctx);
    if (!a.name) {
      const items = [];
      if (fs.existsSync(root)) {
        for (const d of fs.readdirSync(root, { withFileTypes: true })) {
          if (!d.isDirectory()) continue;
          const names = fs.readdirSync(path.join(root, d.name), { withFileTypes: true }).map((x) => x.name);
          items.push({ snapshot: d.name, count: names.length, names });
        }
      }
      return { ok: true, trashRoot: root.replace(/\\/g, '/'), snapshots: items };
    }
    const to = (a.dir || ctx.cfg.projectsDir || '').replace(/\\/g, '/');
    const r = restoreFromTrash(a.name, root, to);
    if (r.ok) hub.log('project', `♻️ 恢复工程 ${a.name}`, { to: r.to });
    return { ...r, tip: r.ok ? '恢复后可在 EDA 里重新打开该工程' : undefined };
  },
});

tool('project_cleanup_status', {
  title: '清理状态', group: 'project', readOnly: true,
  description: '查看回收站占用、EDA 数据库位置与最近记录里的失效条目数。',
  schema: {},
  async run(ctx) {
    const root = trashRoot(ctx);
    const snaps = [];
    if (fs.existsSync(root)) {
      for (const d of fs.readdirSync(root, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        let size = 0;
        const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); if (e.isDirectory()) walk(q); else try { size += fs.statSync(q).size; } catch { /* ignore */ } } };
        try { walk(path.join(root, d.name)); } catch { /* ignore */ }
        snaps.push({ snapshot: d.name, MB: +(size / 1024 / 1024).toFixed(2) });
      }
    }
    const dir = (ctx.cfg.projectsDir || '').replace(/\\/g, '/');
    const dbPath = dir ? guessEdaDbPath(dir) : null;
    let eda = null;
    if (dbPath) {
      try {
        const pending = await cleanEdaRecentRecords(dbPath, { dryRun: true });
        eda = { dbPath, total: pending.total, missing: pending.matched, running: await isEdaRunning() };
      } catch (e) { eda = { dbPath, error: e.message }; }
    }
    return { ok: true, trashRoot: root.replace(/\\/g, '/'), snapshots: snaps, eda, patterns: DEFAULT_TEST_PATTERNS };
  },
});
