// 生成 VSCode「lceda-pro_ai_boards」专用固件工作区（可重复运行，覆盖 .vscode 配置）
// 用法: node tools/make-vscode-profile.mjs <workspace-root>
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) { console.error('usage: node make-vscode-profile.mjs <workspace-root>'); process.exit(1); }
fs.mkdirSync(root, { recursive: true });
const V = path.join(root, '.vscode'); fs.mkdirSync(V, { recursive: true });
const w = (rel, obj) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) + '\n'); };

// ── .vscode/settings.json
w('.vscode/settings.json', {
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
});

// ── .vscode/tasks.json
w('.vscode/tasks.json', {
  version: '2.0.0',
  tasks: [
    { label: 'PIO: Build', type: 'shell', command: 'pio run', options: { cwd: '${workspaceFolder}' }, group: { kind: 'build', isDefault: true }, problemMatcher: ['$gcc'], presentation: { reveal: 'always', panel: 'shared' } },
    { label: 'PIO: Upload', type: 'shell', command: 'pio run -t upload', dependsOn: ['PIO: Build'], options: { cwd: '${workspaceFolder}' }, problemMatcher: [], presentation: { reveal: 'always', panel: 'shared' } },
    { label: 'PIO: Monitor', type: 'shell', command: 'pio device monitor', options: { cwd: '${workspaceFolder}' }, problemMatcher: [], presentation: { reveal: 'always', panel: 'dedicated' } },
    { label: 'PIO: Clean', type: 'shell', command: 'pio run -t clean', options: { cwd: '${workspaceFolder}' }, problemMatcher: [] },
    { label: 'PIO: Update', type: 'shell', command: 'pio pkg update', options: { cwd: '${workspaceFolder}' }, problemMatcher: [] },
    { label: 'PIO: New Project (ESP32-C3)', type: 'shell', command: 'pio project init --board esp32-c3-devkitm-1', options: { cwd: '${workspaceFolder}' }, problemMatcher: [] },
    { label: 'PIO: New Project (STM32F103)', type: 'shell', command: 'pio project init --board bluepill_f103c8', options: { cwd: '${workspaceFolder}' }, problemMatcher: [] },
  ],
});

// ── .vscode/launch.json（Cortex-Debug 模板）
w('.vscode/launch.json', {
  version: '0.2.0',
  configurations: [
    { name: 'Cortex Debug (J-Link)', type: 'cortex-debug', request: 'launch', servertype: 'jlink', cwd: '${workspaceFolder}', executable: '${workspaceFolder}/.pio/build/${input:env}/firmware.elf', device: '${input:device}', runToEntryPoint: 'main' },
    { name: 'Cortex Debug (ST-Link)', type: 'cortex-debug', request: 'launch', servertype: 'stutil', cwd: '${workspaceFolder}', executable: '${workspaceFolder}/.pio/build/${input:env}/firmware.elf', device: '${input:device}', runToEntryPoint: 'main' },
  ],
  inputs: [
    { id: 'env', type: 'promptString', description: 'PlatformIO 环境名', default: 'esp32-c3-devkitm-1' },
    { id: 'device', type: 'promptString', description: '芯片型号', default: 'ESP32C3' },
  ],
});

// ── .vscode/extensions.json（推荐插件；均已在你机器上装好或 VSCode 会提示）
w('.vscode/extensions.json', {
  recommendations: [
    'platformio.platformio-ide', 'ms-vscode.cpptools', 'ms-vscode.cpptools-extension-pack',
    'ms-vscode.vscode-serial-monitor', 'ms-vscode.hexeditor', 'keroc.hex-fmt',
    'marus25.cortex-debug', 'dan-c-underwood.arm', 'zixuanwang.linkerscript',
    'llvm-vs-code-extensions.vscode-clangd', 'twxs.cmake', 'ms-vscode.cmake-tools',
    'spencerwmiles.vscode-task-buttons', 'ms-ceintl.vscode-language-pack-zh-hans',
  ],
  unwantedRecommendations: [],
});

// ── .vscode/c_cpp_properties.json（显式配置，避免 VSCode 探测到宿主机 gcc）
const WF = '${workspaceFolder}';
w('.vscode/c_cpp_properties.json', {
  configurations: [{
    name: 'PlatformIO',
    includePath: [WF + '/**', WF + '/.pio/libdeps/**', WF + '/.pio/build/**/include'],
    defines: [],
    compilerPath: '',
    cStandard: 'c17',
    cppStandard: 'c++17',
    intelliSenseMode: 'gcc-arm',
  }],
  version: 4,
});

// ── platformio.ini
w('platformio.ini', `; ⚡ 电小樱 · lceda-pro_ai_boards —— PlatformIO 工程模板
; 用法：改 board / framework / lib_deps 即可；或 pio project init --board <id> 重新生成
; 编译 pio run  ·  烧录 pio run -t upload  ·  串口 pio device monitor

[env:esp32-c3-devkitm-1]
platform = espressif32
board = esp32-c3-devkitm-1
framework = arduino
monitor_speed = 115200
upload_speed = 921600
build_flags =
    -DCORE_DEBUG_LEVEL=0
    -DARDUINO_USB_MODE=1
    -DARDUINO_USB_CDC_ON_BOOT=1
; lib_deps =
;     adafruit/Adafruit NeoPixel@^1.12.0

[env:stm32f103c8t6]
platform = ststm32
board = bluepill_f103c8
framework = arduino
monitor_speed = 115200
upload_protocol = stlink

[env]
extra_scripts = post:scripts/copy_firmware.py
`);

// ── scripts/copy_firmware.py：编译后复制固件到 firmware/
w('scripts/copy_firmware.py', `# ⚡ 编译完成后把固件复制到 firmware/<env>_firmware.<ext>，方便电小樱 firmware_analyze 读取
Import("env")
import shutil
import pathlib


def after_build(source, target, env):
    proj = pathlib.Path(env.subst("$PROJECT_DIR"))
    build = pathlib.Path(env.subst("$BUILD_DIR"))
    out = proj / "firmware"
    out.mkdir(exist_ok=True)
    for name in ("firmware.elf", "firmware.bin", "firmware.hex", "firmware.uf2"):
        src = build / name
        if src.exists():
            dst = out / (env.subst("$PIOENV") + "_" + name)
            shutil.copy2(src, dst)
            print("[sakura] copied", dst)


env.AddPostAction("$BUILD_DIR/firmware.elf", after_build)
`);

// ── src/main.cpp 示例（Arduino blink + 串口）
w('src/main.cpp', `// ⚡ 电小樱 · 固件示例：串口打印 + LED 闪烁
// 改完 Ctrl+Shift+B 编译；任务 PIO: Upload 烧录；PIO: Monitor 看串口
#include <Arduino.h>

#ifndef LED_BUILTIN
#define LED_BUILTIN 8
#endif

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("[BOOT] sakura board ready");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  Serial.println("[LED] on");
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.println("[LED] off");
  delay(500);
}
`);

// ── .gitignore
w('.gitignore', `.pio/
firmware/*.elf
firmware/*.bin
firmware/*.hex
firmware/*.uf2
*.log
`);

// ── README.md
w('README.md', `# ⚡ lceda-pro_ai_boards

电小樱 · SakuraEDA MCP 的**固件编写工作区**（VSCode 专用配置）。

## 快速开始

1. 用 VSCode 打开本文件夹（或在 ⚡电小樱 控制台/手机端点「🛠 打开 VSCode 写固件」）。
2. 首次会提示安装推荐插件（PlatformIO / C++ / 串口监视器 / Hex 编辑器…）→ 点「安装」。
3. 改 \`platformio.ini\` 里的 board，或跑任务 \`PIO: New Project (ESP32-C3)\`。
4. 写代码 → \`Ctrl+Shift+B\` 编译 → 任务 \`PIO: Upload\` 烧录 → \`PIO: Monitor\` 看串口。
5. 编译产物自动复制到 \`firmware/\`；回 MCP 让电小樱做「固件效果预估」。

## 已配好的东西

| 文件 | 作用 |
|---|---|
| \`.vscode/settings.json\` | C/C++ 标准、PlatformIO、串口默认 115200、文件关联（.hex/.bin/.ld） |
| \`.vscode/tasks.json\` | Build / Upload / Monitor / Clean / 新建工程 |
| \`.vscode/launch.json\` | Cortex-Debug（J-Link / ST-Link 模板） |
| \`.vscode/extensions.json\` | 推荐插件清单（一键安装） |
| \`platformio.ini\` | ESP32-C3 / STM32F103 两套示例环境 |
| \`scripts/copy_firmware.py\` | 编译后把固件复制到 \`firmware/\` |
| \`src/main.cpp\` | Arduino 示例（串口 + LED） |

## 和电小樱联动

- MCP 工具 \`vscode_open\` → 直接拉起这个 VSCode 窗口
- Web 控制台 / 手机端点「🛠 打开 VSCode 写固件」→ 同样效果
- 编译完：\`firmware_analyze(file="firmware/<env>_firmware.elf")\` → \`firmware_effects_render\`
`);

console.log('✓ VSCode 固件工作区已生成：' + root);
