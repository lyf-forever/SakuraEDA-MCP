# ⚡ lceda-pro_ai_boards

电小樱 · SakuraEDA MCP 的**固件编写工作区**（VSCode 专用配置）。

## 快速开始

1. 用 VSCode 打开本文件夹（或在 ⚡电小樱 控制台/手机端点「🛠 打开 VSCode 写固件」）。
2. 首次会提示安装推荐插件（PlatformIO / C++ / 串口监视器 / Hex 编辑器…）→ 点「安装」。
3. 改 `platformio.ini` 里的 board，或跑任务 `PIO: New Project (ESP32-C3)`。
4. 写代码 → `Ctrl+Shift+B` 编译 → 任务 `PIO: Upload` 烧录 → `PIO: Monitor` 看串口。
5. 编译产物自动复制到 `firmware/`；回 MCP 让电小樱做「固件效果预估」。

## 已配好的东西

| 文件 | 作用 |
|---|---|
| `.vscode/settings.json` | C/C++ 标准、PlatformIO、串口默认 115200、文件关联（.hex/.bin/.ld） |
| `.vscode/tasks.json` | Build / Upload / Monitor / Clean / 新建工程 |
| `.vscode/launch.json` | Cortex-Debug（J-Link / ST-Link 模板） |
| `.vscode/extensions.json` | 推荐插件清单（一键安装） |
| `platformio.ini` | ESP32-C3 / STM32F103 两套示例环境 |
| `scripts/copy_firmware.py` | 编译后把固件复制到 `firmware/` |
| `src/main.cpp` | Arduino 示例（串口 + LED） |

## 和电小樱联动

- MCP 工具 `vscode_open` → 直接拉起这个 VSCode 窗口
- Web 控制台 / 手机端点「🛠 打开 VSCode 写固件」→ 同样效果
- 编译完：`firmware_analyze(file="firmware/<env>_firmware.elf")` → `firmware_effects_render`
