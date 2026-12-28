// ⚡ 电小樱 · VSCode 固件工作区：在 MCP / 控制台 / 手机端一键拉起 VSCode 写固件
// 注意：Windows 的 code.cmd 内部用 %~dp0 拼路径，路径含空格时从 cmd 调用会失败，
// 所以我们直接定位 Code.exe + 内置 cli.js（与 code.cmd 做的事一致，但不依赖 shell 拼接）。
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { tool } from './registry.js';

const WIN_ROOTS = [
  // portable 版优先（用户实际在用，配置/Profile 都在 data/user-data 下）
  'D:/VSCode-win32-x64-1.102.3',
  'D:/VS Code',
  'D:/visual stdio code/Microsoft VS Code',
  'C:/Program Files/Microsoft VS Code',
  'C:/Program Files (x86)/Microsoft VS Code',
  'C:/Users/' + (process.env.USERNAME || '') + '/AppData/Local/Programs/Microsoft VS Code',
];
const UNIX_ROOTS = ['/Applications/Visual Studio Code.app/Contents/Resources/app', '/usr/share/code', '/usr/local/lib/code'];

/** 定位 VSCode：返回 { exe, cli, bin } */
export function findVscode(cfg = {}) {
  const custom = cfg.vscode?.command || process.env.LCEDA_MCP_VSCODE || null;
  const roots = [...(custom ? [path.dirname(String(custom).replace(/[\\/]bin[\\/]code(\.cmd)?$/i, ''))] : []), ...(process.platform === 'win32' ? WIN_ROOTS : UNIX_ROOTS)];
  for (const root of roots) {
    const exe = process.platform === 'win32' ? path.join(root, 'Code.exe') : path.join(root, 'Contents', 'MacOS', 'Electron');
    if (!fs.existsSync(exe)) continue;
    let cli = null;
    try {
      // ① portable 版：resources/app/out/cli.js 直接在根目录
      const c0 = path.join(root, 'resources', 'app', 'out', 'cli.js');
      if (fs.existsSync(c0)) cli = c0;
      // ② 安装版：resources/app/out/cli.js（同上）或按版本号子目录
      if (!cli) {
        const entries = fs.readdirSync(path.join(root, process.platform === 'win32' ? '' : 'Contents/Resources/app'), { withFileTypes: true });
        for (const e of entries) {
          if (!e.isDirectory()) continue;
          const c1 = path.join(root, e.name, 'resources', 'app', 'out', 'cli.js');
          const c2 = path.join(root, 'Contents', 'Resources', 'app', 'out', 'cli.js');
          if (fs.existsSync(c1)) { cli = c1; break; }
          if (fs.existsSync(c2)) { cli = c2; break; }
        }
      }
    } catch { /* ignore */ }
    return { exe, cli, bin: path.join(root, 'bin', process.platform === 'win32' ? 'code.cmd' : 'code'), root, portable: fs.existsSync(path.join(root, 'data', 'user-data')) };
  }
  // 兜底：which code（可能是包装脚本）
  try { const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['code'], { encoding: 'utf8', timeout: 4000 }); const first = String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0]; if (first) return { exe: first, cli: null, bin: first, root: path.dirname(first) }; } catch { /* ignore */ }
  return null;
}

export function vscodeWorkspace(ctx) { const w = ctx.cfg?.vscode?.workspace; return w && fs.existsSync(w) ? w : null; }

/** 用 Code.exe 直接跑 CLI 子命令（list-extensions 等） */
function runCodeCli(v, args, timeout = 20000) {
  if (!v) return { ok: false, out: '' };
  if (v.cli) {
    const r = spawnSync(v.exe, [v.cli, ...args], { encoding: 'utf8', timeout, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' } });
    return { ok: r.status === 0, out: String(r.stdout || ''), err: String(r.stderr || '') };
  }
  const r = spawnSync(v.bin, args, { encoding: 'utf8', timeout, windowsHide: true });
  return { ok: r.status === 0, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

/** 打开（文件夹或文件）——直接拉起 Code.exe，参数数组不经过 shell */
function launchVscode(v, targets, { newWindow = false, profile = null } = {}) {
  // 带 --profile 时 VSCode 会用该 Profile 的设置/扩展/主题启动
  // 带 --profile 时必须用 --new-window：否则会被已运行的默认 Profile 窗口接管（找不到目标 Profile）
  const args = [...(profile ? ['--profile', profile, '--new-window'] : [newWindow ? '--new-window' : '--reuse-window']), ...targets];
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.VSCODE_DEV; // 不能把 ELECTRON_RUN_AS_NODE 传给 GUI，否则 Code.exe 会当 Node 跑
  const child = spawn(v.exe, args, { detached: true, stdio: 'ignore', windowsHide: false, env });
  child.unref();
  return child.pid;
}

function windowOpen(dir) {
  try {
    if (process.platform !== 'win32') return null;
    const base = path.basename(dir);
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process Code -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -ExpandProperty MainWindowTitle) -join '||'`], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    return String(out || '').split('||').filter(Boolean).some((t) => t.includes(base));
  } catch { return null; }
}

tool('vscode_open', {
  title: '🛠 打开 VSCode 写固件', group: 'vscode',
  description: '🛠 打开电脑上的 VSCode 固件工作区 lceda-pro_ai_boards（已配好 PlatformIO / C++ / 串口监视器 / Hex 编辑器 / Cortex-Debug）。可打开工作区、打开指定文件、或新建文件。控制台和手机端也有一键入口。',
  schema: {
    file: z.string().optional().describe('要打开的文件（相对工作区路径，如 src/main.cpp）'),
    new_file: z.string().optional().describe('新建并打开一个文件（相对工作区路径，如 src/board.h）'),
    reuse: z.boolean().optional().describe('复用已有窗口（默认 true；false 则新窗口）'),
    line: z.number().optional().describe('跳转到行号（1 起）'),
    profile: z.union([z.string(), z.boolean()]).optional().describe('VSCode 配置文件(Profile)名，默认 lceda-pro_ai_boards；false 表示不指定 Profile'),
  },
  async run(ctx, a) {
    const v = findVscode(ctx.cfg);
    if (!v) return { ok: false, error: '找不到 VSCode。请安装 VSCode，或在配置 vscode.command 指向 bin/code.cmd', tip: 'Windows 常见路径：C:/Users/<你>/AppData/Local/Programs/Microsoft VS Code/bin/code.cmd' };
    const dir = vscodeWorkspace(ctx);
    if (!dir) return { ok: false, error: '固件工作区不存在：' + (ctx.cfg?.vscode?.workspace || '(未配置)'), tip: '运行 node tools/make-vscode-profile.mjs <路径> 生成' };
    let target = dir; let opened = dir;
    if (a.new_file) {
      const abs = path.resolve(dir, a.new_file);
      if (!abs.startsWith(path.resolve(dir))) return { ok: false, error: 'new_file 必须是工作区内的相对路径' };
      if (!fs.existsSync(abs)) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, headerFor(a.new_file)); }
      target = abs; opened = a.new_file;
    } else if (a.file) {
      const abs = path.resolve(dir, a.file);
      if (!abs.startsWith(path.resolve(dir))) return { ok: false, error: 'file 必须是工作区内的相对路径' };
      if (!fs.existsSync(abs)) return { ok: false, error: '文件不存在：' + a.file, hint: '用 new_file 创建' };
      target = abs; opened = a.file + (a.line ? ':' + a.line : '');
    }
    // 始终先打开工作区文件夹，再用 -g 跳到文件（否则标题只有文件名，找不到工作区）
    const targets = target === dir ? [dir] : [dir, '--goto', target];
    const pid = launchVscode(v, targets, { newWindow: a.reuse === false, profile: a.profile === false ? null : (a.profile || ctx.cfg?.vscode?.profile || 'lceda-pro_ai_boards') });
    ctx.hub.log('vscode', `🛠 打开 VSCode 固件工作区${a.file || a.new_file ? '：' + (a.file || a.new_file) : ''}`, { dir });
    return { ok: true, workspace: dir, opened, exe: v.exe, pid, profile: a.profile === false ? null : (a.profile || ctx.cfg?.vscode?.profile || 'lceda-pro_ai_boards'), message: `已启动 VSCode：${path.basename(dir)}${a.file || a.new_file ? ' → ' + (a.file || a.new_file) : ''}`, tip: '首次打开会提示安装推荐插件；改 platformio.ini 的 board 后 Ctrl+Shift+B 编译，任务 PIO: Upload 烧录' };
  },
});

tool('vscode_status', {
  title: 'VSCode 工作区状态', group: 'vscode', readOnly: true,
  description: '查看 VSCode 固件工作区是否就绪：Code.exe 路径、工作区目录、.vscode 配置、platformio.ini、PlatformIO Core 版本、关键插件安装情况、窗口是否已打开。',
  schema: { check_extensions: z.boolean().optional().describe('检查插件安装情况（默认 true，约 2 秒）') },
  async run(ctx, a) {
    const v = findVscode(ctx.cfg); const dir = vscodeWorkspace(ctx); const checks = [];
    checks.push({ name: 'VSCode', ok: !!v, detail: v ? v.exe : '未找到 Code.exe' });
    checks.push({ name: '固件工作区', ok: !!dir, detail: dir || '不存在（node tools/make-vscode-profile.mjs 生成）' });
    const files = ['.vscode/settings.json', '.vscode/tasks.json', '.vscode/launch.json', '.vscode/extensions.json', 'platformio.ini'];
    const present = dir ? files.filter((f) => fs.existsSync(path.join(dir, f))) : [];
    checks.push({ name: '配置文件', ok: dir ? present.length === files.length : false, detail: dir ? `${present.length}/${files.length}` : '-', files: present });
    // VSCode Profile 检查
    const profName = ctx.cfg?.vscode?.profile || 'lceda-pro_ai_boards';
    let profOk = false, profLoc = null;
    try {
      const ud = v?.portable ? path.join(v.root, 'data', 'user-data', 'User') : path.join(process.env.APPDATA || '', 'Code', 'User');
      const st = JSON.parse(fs.readFileSync(path.join(ud, 'globalStorage', 'storage.json'), 'utf8'));
      if (process.env.SK_DEBUG_VSCODE) console.error('[vscode] storage:', path.join(ud, 'globalStorage', 'storage.json'), 'profiles:', (st.userDataProfiles || []).map(p => p.name));
      const pr = (st.userDataProfiles || []).find((p) => p.name === profName);
      if (pr) { profOk = true; profLoc = pr.location; }
    } catch { /* ignore */ }
    checks.push({ name: 'VSCode Profile', ok: profOk, detail: profOk ? `${profName}（${profLoc}）` : `未找到「${profName}」——运行 code --profile ${profName} --new-window 创建` });
    let pio = null;
    try { pio = execFileSync(path.join(process.env.USERPROFILE || '', '.platformio', 'penv', 'Scripts', 'pio.exe'), ['--version'], { encoding: 'utf8', timeout: 8000 }).trim(); } catch { try { pio = execFileSync('pio', ['--version'], { encoding: 'utf8', timeout: 8000 }).trim(); } catch { pio = null; } }
    checks.push({ name: 'PlatformIO Core', ok: !!pio, detail: pio || '未安装（VSCode 装 platformio.platformio-ide 会自动装）' });
    let exts = null;
    if (a.check_extensions !== false && v) { const r = runCodeCli(v, ['--list-extensions'], 25000); exts = r.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean); if (!exts.length) exts = null; }
    const want = ['platformio.platformio-ide', 'ms-vscode.cpptools', 'ms-vscode.hexeditor', 'marus25.cortex-debug'];
    const missing = exts ? want.filter((w) => !exts.some((e) => e.toLowerCase() === w)) : null;
    if (exts) checks.push({ name: '关键插件', ok: missing.length === 0, detail: missing.length ? '缺 ' + missing.join(', ') : `齐全（共 ${exts.length} 个）` });
    const open = dir ? windowOpen(dir) : null;
    return { ok: !!(v && dir), checks, workspace: dir, exe: v?.exe || null, extensions: exts ? exts.filter((e) => /platformio|cpptools|serial|hex|cortex|clangd|cmake|task-buttons/i.test(e)) : null, open, tip: v && dir ? '点 vscode_open，或控制台/手机端「🛠 打开 VSCode 写固件」' : '先装 VSCode / 生成工作区' };
  },
});

function headerFor(f) {
  const ext = path.extname(f).toLowerCase();
  if (ext === '.c') return '// ⚡ 电小樱固件工作区\n#include <stdint.h>\n\n';
  if (ext === '.h') return '// ⚡ 电小樱固件工作区\n#pragma once\n\n';
  if (ext === '.cpp' || ext === '.hpp' || ext === '.cc') return '// ⚡ 电小樱固件工作区\n#include <Arduino.h>\n\n';
  if (ext === '.py') return '# ⚡ 电小樱固件工作区\n';
  if (ext === '.ini') return '; ⚡ 电小樱固件工作区\n';
  return '';
}
