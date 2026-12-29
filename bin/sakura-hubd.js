#!/usr/bin/env node
// ⚡ 电小樱 · SakuraEDA MCP — Hub 守护进程（supervisor）
//
// 为什么需要它：
//   Hub 以前是「谁启动就挂在谁的进程树上」。终端一关 / ZCode 工具调用结束 / 父进程被杀，
//   Windows 会把整棵进程树一起回收，表现就是「Web 又挂了」。
//   本守护进程独立运行，只做三件事：
//     1) 单实例锁：全局只能有一个守护进程，重复启动直接退出（不会抢 7357 端口）
//     2) 崩溃自动重启：子进程退出后等 2s 重启；连续快速崩溃则指数退避，最多 1 分钟
//     3) 日志落盘：stdout/stderr 写到 <dataDir>/logs/hub.log，出问题有据可查
//
// 用法：
//   node bin/sakura-hubd.js               启动（前台，Ctrl+C 停止）
//   node bin/sakura-hubd.js --daemon      后台启动（脱离当前终端；Windows 下用 detached）
//   node bin/sakura-hubd.js --stop        停止正在运行的守护进程
//   node bin/sakura-hubd.js --status      查看状态（PID / 端口 / 健康）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const has = (k) => argv.includes('--' + k);
const val = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

// 数据目录（与 src/config.js 的 defaultDataDir 保持一致）
function dataDir() {
  if (process.env.LCEDA_MCP_DATA_DIR) return process.env.LCEDA_MCP_DATA_DIR;
  const cfgFile = path.join(os.homedir(), '.lceda-mcp', 'config.json');
  try {
    const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    if (c.dataDir) return c.dataDir;
  } catch { /* ignore */ }
  return path.join(os.homedir(), '.lceda-mcp');
}
const DD = dataDir();
const LOG_DIR = path.join(DD, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'hub.log');
const PID_FILE = path.join(DD, 'hub.pid');
const LOCK_FILE = path.join(DD, 'hub.lock');
const PORT = Number(val('port', process.env.LCEDA_MCP_HUB_PORT || 7357));
const HUB_URL = `http://127.0.0.1:${PORT}`;

function ensureDir(p) { try { fs.mkdirSync(p, { recursive: true }); } catch { /* ignore */ } }
function readPid(file) { try { return Number(fs.readFileSync(file, 'utf8').trim()) || null; } catch { return null; } }

/** 进程是否还活着（Windows 用 tasklist，POSIX 用 kill -0） */
function isAlive(pid) {
  if (!pid) return false;
  if (process.platform === 'win32') {
    try {
      const out = execSync(`tasklist /FI "PID eq ${pid}" /NH`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return out.includes(String(pid));
    } catch { return false; }
  }
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** 单实例锁：基于 PID 文件。旧 PID 已死则视为陈旧锁，直接覆盖 */
function acquireLock() {
  ensureDir(DD);
  const oldPid = readPid(LOCK_FILE);
  if (oldPid && oldPid !== process.pid && isAlive(oldPid)) {
    return { ok: false, pid: oldPid };
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid));
  fs.writeFileSync(PID_FILE, String(process.pid));
  return { ok: true };
}
function releaseLock() {
  try { if (readPid(LOCK_FILE) === process.pid) fs.unlinkSync(LOCK_FILE); } catch { /* ignore */ }
  try { if (readPid(PID_FILE) === process.pid) fs.unlinkSync(PID_FILE); } catch { /* ignore */ }
}
/** 无条件清理锁文件（供 --stop / --status 这类外部命令使用） */
function cleanupFiles() {
  try { fs.unlinkSync(LOCK_FILE); } catch { /* ignore */ }
  try { fs.unlinkSync(PID_FILE); } catch { /* ignore */ }
}

function log(...a) {
  const line = `[${new Date().toISOString().replace('T', ' ').slice(0, 19)}] ${a.join(' ')}`;
  console.log(line);
  try { ensureDir(LOG_DIR); fs.appendFileSync(LOG_FILE, line + '\n'); } catch { /* ignore */ }
}

function rotateLog() {
  try {
    if (!fs.existsSync(LOG_FILE)) return;
    const st = fs.statSync(LOG_FILE);
    if (st.size > 5 * 1024 * 1024) { // 5MB 轮转，最多保留 1 份旧日志
      const old = LOG_FILE + '.1';
      if (fs.existsSync(old)) fs.unlinkSync(old);
      fs.renameSync(LOG_FILE, old);
    }
  } catch { /* ignore */ }
}

/** 通过 HTTP 查健康状态 */
async function health(timeoutMs = 1500) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const r = await fetch(`${HUB_URL}/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

// ---- 子命令：--status ----
if (has('status')) {
  const pid = readPid(PID_FILE);
  const alive = pid && isAlive(pid);
  const h = await health();
  console.log(`守护进程 PID : ${alive ? pid : '未运行'}`);
  console.log(`进程存活     : ${alive ? '是' : '否'}`);
  console.log(`端口 ${PORT}   : ${h ? '健康 ✓ ' + JSON.stringify(h) : '无响应 ✗'}`);
  console.log(`日志文件     : ${LOG_FILE}`);
  if (!alive) { try { cleanupFiles(); } catch { /* ignore */ } } // 顺手清理陈旧 PID 文件
  process.exit(h ? 0 : 1);
}

// ---- 子命令：--stop ----
if (has('stop')) {
  const pid = readPid(PID_FILE);
  if (!pid) { console.log('守护进程未运行（没有 PID 文件）'); process.exit(0); }
  if (!isAlive(pid)) { console.log(`PID ${pid} 已不存在，清理陈旧文件`); cleanupFiles(); process.exit(0); }
  console.log(`正在停止守护进程 PID=${pid}…`);
  try {
    if (process.platform === 'win32') {
      // 先杀子进程树，再杀守护进程
      const { execSync } = await import('node:child_process');
      try { execSync(`taskkill /F /T /PID ${pid}`, { stdio: 'ignore' }); } catch { /* ignore */ }
    } else {
      process.kill(pid, 'SIGTERM');
    }
    console.log('已停止 ✓');
  } catch (e) { console.log('停止失败：' + e.message); }
  cleanupFiles();
  process.exit(0);
}

// ---- 单实例检查 ----
const lock = acquireLock();
if (!lock.ok) {
  console.log(`⚠ 守护进程已在运行（PID=${lock.pid}）`);
  console.log(`  状态：node bin/sakura-hubd.js --status`);
  console.log(`  停止：node bin/sakura-hubd.js --stop`);
  process.exit(0);
}

// ---- 后台模式：重新以 detached 方式启动自己，然后父进程退出 ----
if (has('daemon') && !process.env.SAKURA_HUBD_CHILD) {
  releaseLock(); // 交给子进程重新抢锁
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv.filter((x) => x !== '--daemon')], {
    cwd: ROOT, detached: true, stdio: 'ignore',
    env: { ...process.env, SAKURA_HUBD_CHILD: '1' },
  });
  child.unref();
  console.log(`⚡ 守护进程已在后台启动（PID=${child.pid}）`);
  console.log(`  Hub: ${HUB_URL}/`);
  console.log(`  日志: ${LOG_FILE}`);
  process.exit(0);
}

// ---- 主循环：拉起 Hub 子进程并看护 ----
rotateLog();
log('════════════════════════════════════════');
log(`⚡ SakuraEDA Hub 守护进程启动 PID=${process.pid}`);
log(`   Node ${process.version} · ${process.platform}`);

let child = null;
let stopping = false;
let restarts = 0;
let lastStart = 0;

function startChild() {
  lastStart = Date.now();
  log(`▶ 启动 Hub（第 ${restarts + 1} 次）…`);
  const args = [path.join(ROOT, 'bin', 'lceda-mcp.js'), 'hub', '--port', String(PORT), '--lan'];
  if (has('open')) args.push('--open');

  child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
    windowsHide: true,
  });

  // 子进程输出 → 日志（同时转发到控制台）
  child.stdout.on('data', (d) => {
    const s = String(d).trimEnd();
    if (!s) return;
    process.stdout.write(s + '\n');
    try { fs.appendFileSync(LOG_FILE, s + '\n'); } catch { /* ignore */ }
  });
  child.stderr.on('data', (d) => {
    const s = String(d).trimEnd();
    if (!s) return;
    process.stderr.write(s + '\n');
    try { fs.appendFileSync(LOG_FILE, '[stderr] ' + s + '\n'); } catch { /* ignore */ }
  });

  child.on('exit', (code, signal) => {
    if (stopping) return;
    const lived = Date.now() - lastStart;
    log(`✗ Hub 退出（code=${code} signal=${signal}，存活 ${Math.round(lived / 1000)}s）`);
    // 存活 < 10s 视为快速崩溃 → 指数退避；否则重置计数
    restarts = lived < 10000 ? restarts + 1 : 0;
    const delay = Math.min(30000, 2000 * Math.pow(1.5, Math.min(restarts, 5)));
    log(`↻ ${Math.round(delay / 1000)}s 后重启…`);
    setTimeout(() => { if (!stopping) startChild(); }, delay);
  });

  child.on('error', (e) => log(`✗ 无法启动 Hub：${e.message}`));
}

function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log(`收到 ${sig}，正在停止…`);
  try { if (child && !child.killed) child.kill(process.platform === 'win32' ? undefined : 'SIGTERM'); } catch { /* ignore */ }
  // Windows 上 child.kill 不会杀进程树，用 taskkill
  if (process.platform === 'win32' && child?.pid) {
    try { execSync(`taskkill /F /T /PID ${child.pid}`, { stdio: 'ignore' }); } catch { /* ignore */ }
  }
  releaseLock();
  log('👋 守护进程已退出');
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGHUP', () => shutdown('SIGHUP'));

startChild();

// 每 30s 巡检一次：如果子进程意外没了（比如被任务管理器杀了但没触发 exit），补一次
setInterval(() => {
  if (stopping) return;
  if (!child || child.exitCode !== null) {
    if (!child) startChild();
  }
}, 30000).unref?.();
