// ⚡ 配置 VSCode Profile「lceda-pro_ai_boards」：settings + 扩展清单 + 工作区关联
// 用法: node tools/setup-vscode-profile.mjs [profileName]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const profileName = process.argv[2] || 'lceda-pro_ai_boards';
const appdata = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const storageFile = path.join(appdata, 'Code', 'User', 'globalStorage', 'storage.json');
const storage = JSON.parse(fs.readFileSync(storageFile, 'utf8'));

const prof = (storage.userDataProfiles || []).find((p) => p.name === profileName);
if (!prof) { console.error(`✗ 找不到 Profile「${profileName}」。请先运行:\n  code --profile "${profileName}" --new-window\n再重试。`); process.exit(1); }

const profDir = path.join(appdata, 'Code', 'User', 'profiles', prof.location);
fs.mkdirSync(profDir, { recursive: true });

// ── settings.json：Profile 级设置（VSCode 会用 profile settings 覆盖/补充用户设置）
const settings = {
  'workbench.colorTheme': 'Default Dark Modern',
  'files.encoding': 'utf8',
  'files.eol': '\n',
  'files.trimTrailingWhitespace': true,
  'files.insertFinalNewline': true,
  'editor.tabSize': 4,
  'editor.rulers': [100, 120],
  'editor.formatOnSave': false,
  'editor.bracketPairColorization.enabled': true,
  'C_Cpp.default.cStandard': 'c17',
  'C_Cpp.default.cppStandard': 'c++17',
  'C_Cpp.default.intelliSenseMode': 'gcc-arm',
  'C_Cpp.errorSquiggles': 'enabled',
  'C_Cpp.autocompleteAddParentheses': true,
  'platformio-ide.useBuiltinPIOCore': true,
  'platformio-ide.autoRebuild': true,
  'platformio-ide.autoOpenUartMonitor': true,
  'platformio-ide.activateProjectOnTextEditorChange': true,
  'platformio-ide.showPlatformIOIDEToolbar': true,
  'serialMonitor.defaultLineEnding': '\\n',
  'serialMonitor.defaultBaudRate': 115200,
  'serialMonitor.openMode': 'beside',
  'files.associations': {
    '*.hex': 'hex', '*.bin': 'hex', '*.uf2': 'hex', '*.elf': 'elf',
    '*.ld': 'linkerscript', '*.sct': 'linkerscript', '*.icf': 'linkerscript', '*.ioc': 'ini',
  },
  'files.exclude': { '**/.git': true, '**/.pio/build': true, '**/.pio/libdeps': true },
  'terminal.integrated.defaultProfile.windows': 'PowerShell',
  'task.allowAutomaticTasks': 'on',
  'VsCodeTaskButtons.showCounter': true,
  'VsCodeTaskButtons.tasks': [
    { label: '$(tools) Build', task: 'PIO: Build', description: '编译当前 PlatformIO 工程' },
    { label: '$(zap) Upload', task: 'PIO: Upload', description: '编译并烧录' },
    { label: '$(plug) Monitor', task: 'PIO: Monitor', description: '打开串口监视器' },
    { label: '$(beaker) Clean', task: 'PIO: Clean', description: '清理构建产物' },
  ],
};
fs.writeFileSync(path.join(profDir, 'settings.json'), JSON.stringify(settings, null, 4) + '\n');

// ── extensions.json：把当前已安装的关键扩展登记到这个 Profile
// VSCode 的 profile extensions.json 格式：{ identifier:{id}, version, location, relativeLocation, metadata }
const EXT_ROOT = path.join(os.homedir(), '.vscode', 'extensions');
const WANT = [
  'platformio.platformio-ide', 'ms-vscode.cpptools', 'ms-vscode.cpptools-extension-pack',
  'ms-vscode.vscode-serial-monitor', 'ms-vscode.hexeditor', 'keroc.hex-fmt',
  'marus25.cortex-debug', 'dan-c-underwood.arm', 'zixuanwang.linkerscript',
  'llvm-vs-code-extensions.vscode-clangd', 'twxs.cmake', 'ms-vscode.cmake-tools',
  'spencerwmiles.vscode-task-buttons', 'ms-ceintl.vscode-language-pack-zh-hans',
];
let dirs = [];
try { dirs = fs.readdirSync(EXT_ROOT); } catch { dirs = []; }
const entries = [];
for (const want of WANT) {
  const dir = dirs.find((d) => d.toLowerCase() === want.toLowerCase() || d.toLowerCase().startsWith(want.toLowerCase() + '-'));
  if (!dir) { console.log('  ⚠ 未安装：' + want); continue; }
  const pkgFile = path.join(EXT_ROOT, dir, 'package.json');
  let pkg = {}; try { pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')); } catch { /* ignore */ }
  entries.push({
    identifier: { id: (pkg.publisher || want.split('.')[0]) + '.' + (pkg.name || want.split('.')[1]) },
    version: pkg.version || '0.0.0',
    location: { $mid: 1, path: '/' + path.join(EXT_ROOT, dir).replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, d) => d.toLowerCase() + ':'), scheme: 'file' },
    relativeLocation: dir,
    metadata: { installedTimestamp: Date.now(), source: 'gallery', updated: false, private: false, isPreReleaseVersion: false, hasPreReleaseVersion: false },
  });
}
fs.writeFileSync(path.join(profDir, 'extensions.json'), JSON.stringify(entries, null, 0) + '\n');

// ── 关联工作区 → 该 Profile
const wsPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'lceda-pro_ai_boards');
const wsUri = 'file:///' + wsPath.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, d) => d.toLowerCase() + '%3A').replace(/ /g, '%20');
storage.profileAssociations = storage.profileAssociations || {};
storage.profileAssociations.workspaces = storage.profileAssociations.workspaces || {};
storage.profileAssociations.workspaces[wsUri] = prof.location;
fs.writeFileSync(storageFile, JSON.stringify(storage, null, 4));

console.log(`✓ Profile「${profileName}」已配置`);
console.log('  目录:', profDir);
console.log('  设置:', Object.keys(settings).length, '项');
console.log('  扩展:', entries.length, '个已登记');
console.log('  工作区关联:', wsUri, '→', prof.location);
