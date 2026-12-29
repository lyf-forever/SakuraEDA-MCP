// ⚡ 电小樱 · 测试工程自动清理
//
// 解决什么问题：auto_design / real-auto 每次验收都会在 EDA 工程目录新建一个
// `sakura-auto-xxxx` 之类的一次性工程，跑多了会堆满 EDA 的工程列表。
// 本模块负责：识别「测试工程」→ 安全备份到回收站 → 删除 → 同步清理 EDA 最近打开记录。
//
// 安全原则（很重要）：
//   1. 默认 dry-run：只报告不删除，必须显式 execute:true
//   2. 只删「匹配测试命名规则」的工程，绝不碰用户自己的工程
//   3. 删除前必须备份到回收站目录（可 restore）
//   4. 保护名单内的工程永不删除（哪怕名字匹配）
import fs from 'node:fs';
import path from 'node:path';

/** 默认的测试工程命名规则（正则数组，匹配 name） */
export const DEFAULT_TEST_PATTERNS = [
  '^sakura-auto-[a-z0-9]{4}$',   // tools/real-auto.mjs 自动生成
  '^最小验证-[a-z0-9]{4}$',       // 真机最小验证
  '^电小樱实测板(-[a-z0-9]{1,4})?$', // 逐项功能验证（-2..-5 / -okxh）
  '^电小樱探测2?$',               // 探测板
  '^T-[ABC]$',                    // 测工程创建 API 的空板
  '^sk-real-test$',               // 桥接/CLI 冒烟
];

/** 永远不删的工程名（用户真实项目里的关键词保护） */
export const DEFAULT_PROTECT = ['51核心板', 'GD32H757', 'Sakura', 'SAKURA', 'MT3608', 'K230', '庐山派', '蓝桥杯', '立创逻辑派'];

/** 一个工程「算测试工程」但不是空壳时，也要有更严格的器件数阈值 */
export const DEFAULT_MAX_PARTS = 80;

/** 是否为文件夹型工程（.eprj3） */
function isFolderProjectDir(p) {
  try {
    if (!fs.statSync(p).isDirectory()) return false;
    const base = path.basename(p);
    return fs.existsSync(path.join(p, base + '.eprj3')) || (fs.existsSync(path.join(p, 'sch')) && fs.existsSync(path.join(p, 'pcb')));
  } catch { return false; }
}

/** 递归求目录大小（字节）与文件数 */
export function dirSize(dir) {
  let bytes = 0; let files = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const q = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(q);
        else if (e.isFile()) { bytes += fs.statSync(q).size; files++; }
      } catch { /* 跳过读不到的文件 */ }
    }
  };
  walk(dir);
  return { bytes, files };
}

/**
 * 扫描目录，返回候选测试工程（不删除任何东西）
 * @param {string} root 工程根目录（如 cfg.projectsDir）
 * @param {object} opts { patterns, protect, maxParts, scope }
 * @returns {{ ok:boolean, root:string, candidates:Array, skipped:Array, totalBytes:number, error?:string }}
 */
export function scanTestProjects(root, opts = {}) {
  const patterns = (opts.patterns?.length ? opts.patterns : DEFAULT_TEST_PATTERNS).map((p) => new RegExp(p));
  const protect = opts.protect?.length ? opts.protect : DEFAULT_PROTECT;
  if (!root) return { ok: false, error: '缺少工程根目录', candidates: [], skipped: [], totalBytes: 0 };
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return { ok: false, error: `目录不可访问：${e.message}`, candidates: [], skipped: [], totalBytes: 0 }; }

  const candidates = [];
  const skipped = [];
  for (const e of entries) {
    const name = e.name.replace(/\.(eprj\d?|epro)$/i, '');
    const full = path.join(root, e.name);
    const hit = patterns.some((re) => re.test(name));
    if (!hit) continue;

    // 保护名单优先
    if (protect.some((p) => name.includes(p))) { skipped.push({ name, path: full, reason: '保护名单' }); continue; }

    // 只处理「看起来像工程」的：文件型 .eprj/.eprj2/.epro，或文件夹型工程
    let kind = 'file';
    let size = 0; let files = 1;
    try {
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        if (!isFolderProjectDir(full)) { skipped.push({ name, path: full, reason: '不是工程文件夹' }); continue; }
        kind = 'folder';
        const d = dirSize(full); size = d.bytes; files = d.files;
      } else {
        if (!/\.(eprj\d?|epro)$/i.test(e.name)) { skipped.push({ name, path: full, reason: '不是工程文件' }); continue; }
        size = st.size;
      }
    } catch (err) { skipped.push({ name, path: full, reason: '读取失败：' + err.message }); continue; }

    candidates.push({ name, path: full.replace(/\\/g, '/'), kind, sizeBytes: size, sizeKB: Math.round(size / 1024), files, reason: '匹配测试命名规则' });
  }
  candidates.sort((a, b) => a.name.localeCompare(b.name));
  const totalBytes = candidates.reduce((s, c) => s + c.sizeBytes, 0);
  return { ok: true, root: String(root).replace(/\\/g, '/'), candidates, skipped, totalBytes, totalKB: Math.round(totalBytes / 1024), totalMB: +(totalBytes / 1024 / 1024).toFixed(2) };
}

/**
 * 把候选工程复制到回收站（staging），返回备份清单。
 * 回收站目录结构：<trashRoot>/<timestamp>/<工程名>
 */
export function backupToTrash(candidates, trashRoot) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const dest = path.join(trashRoot, stamp);
  fs.mkdirSync(dest, { recursive: true });
  const done = [];
  const failed = [];
  for (const c of candidates) {
    try {
      fs.cpSync(c.path, path.join(dest, c.name), { recursive: true, force: true });
      done.push({ name: c.name, backup: path.join(dest, c.name).replace(/\\/g, '/') });
    } catch (e) { failed.push({ name: c.name, error: e.message }); }
  }
  return { dest: dest.replace(/\\/g, '/'), done, failed };
}

/** 删除候选工程（调用前必须已备份成功） */
export function removeProjects(candidates) {
  const deleted = [];
  const failed = [];
  for (const c of candidates) {
    try {
      fs.rmSync(c.path, { recursive: true, force: true });
      if (fs.existsSync(c.path)) failed.push({ name: c.name, error: '删除后仍存在' });
      else deleted.push({ name: c.name, sizeKB: c.sizeKB });
    } catch (e) { failed.push({ name: c.name, error: e.message }); }
  }
  return { deleted, failed };
}

/** 从回收站恢复某个工程 */
export function restoreFromTrash(name, trashRoot, targetRoot) {
  const dirs = fs.existsSync(trashRoot)
    ? fs.readdirSync(trashRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse()
    : [];
  for (const stamp of dirs) {
    const from = path.join(trashRoot, stamp, name);
    if (!fs.existsSync(from)) continue;
    const to = path.join(targetRoot, name);
    if (fs.existsSync(to)) return { ok: false, error: `目标已存在：${to}` };
    fs.cpSync(from, to, { recursive: true, force: true });
    return { ok: true, name, from: from.replace(/\\/g, '/'), to: to.replace(/\\/g, '/'), snapshot: stamp };
  }
  return { ok: false, error: `回收站里找不到 ${name}` };
}

/**
 * 清理 EDA 最近打开记录中「文件已不存在」的条目。
 * @param {string} dbPath  EDA 的 database/web.db
 * @param {object} opts { dryRun, removePaths }
 */
export async function cleanEdaRecentRecords(dbPath, opts = {}) {
  if (!fs.existsSync(dbPath)) return { ok: false, error: `EDA 数据库不存在：${dbPath}` };
  let DatabaseSync = null;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { return { ok: false, error: '当前 Node 不支持 node:sqlite（需要 ≥ 22.5）' }; }

  // 备份数据库（一次足够；同名已存在则跳过）
  const backup = dbPath + '.bak-cleanup';
  if (!fs.existsSync(backup)) {
    try { fs.copyFileSync(dbPath, backup); } catch (e) { return { ok: false, error: '数据库备份失败：' + e.message }; }
  }

  let db;
  try { db = new DatabaseSync(dbPath); } catch (e) { return { ok: false, error: '打开数据库失败：' + e.message }; }
  try {
    const rows = db.prepare('SELECT rowid, path, name FROM db_paths').all();
    const removeSet = new Set((opts.removePaths || []).map((p) => String(p).replace(/\\/g, '/').toLowerCase()));
    const dead = rows.filter((r) => {
      const norm = String(r.path).replace(/\\/g, '/');
      const byPath = removeSet.has(norm.toLowerCase());
      const byMissing = opts.onlyMissing !== false && !fs.existsSync(r.path);
      return byPath || byMissing;
    });
    if (!opts.dryRun) {
      for (const r of dead) db.prepare('DELETE FROM db_paths WHERE rowid = ?').run(r.rowid);
    }
    const left = db.prepare('SELECT path, name FROM db_paths').all();
    return {
      ok: true, total: rows.length, matched: dead.length, removed: opts.dryRun ? 0 : dead.length,
      dryRun: !!opts.dryRun, remaining: left.length,
      removedNames: dead.map((r) => r.name),
      backup,
    };
  } catch (e) {
    return { ok: false, error: '清理数据库失败：' + e.message };
  } finally { try { db.close(); } catch { /* ignore */ } }
}

/** 从工程根目录推断 EDA 数据库路径（projects 的上一级/database/web.db） */
export function guessEdaDbPath(projectsDir) {
  const candidates = [
    path.join(path.dirname(projectsDir), 'database', 'web.db'),
    path.join(projectsDir, '..', 'database', 'web.db'),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c.replace(/\\/g, '/');
  return null;
}

/** EDA 进程是否在运行（Windows） */
export async function isEdaRunning() {
  try {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('powershell', ['-NoProfile', '-Command', "(Get-Process lceda-pro -ErrorAction SilentlyContinue).Count"], { encoding: 'utf8', timeout: 8000 }).trim();
    return Number(out) > 0;
  } catch { return false; }
}
