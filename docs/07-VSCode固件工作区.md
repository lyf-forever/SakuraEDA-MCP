# 07 · VSCode 固件工作区（lceda-pro_ai_boards）

> 给「写固件」这件事一个正式的 IDE 工作区：**PlatformIO + C/C++ + 串口监视器 + Cortex-Debug + Hex 编辑器** 全部配好，一键从 Web / MCP / 手机端打开。

---

## 1. 它是什么

仓库里带一个 **VSCode 固件工作区** `lceda-pro_ai_boards/`，不是普通文件夹，而是一个**开箱即用的嵌入式工程模板**：

| 文件 | 作用 |
|---|---|
| `.vscode/settings.json` | C17 / C++17、`gcc-arm` IntelliSense、PlatformIO 设置、串口默认 115200、`.hex/.bin/.elf/.ld` 文件关联、隐藏 `.pio/build` |
| `.vscode/tasks.json` | `PIO: Build`（`Ctrl+Shift+B` 默认构建）、`PIO: Upload`、`PIO: Monitor`、`PIO: Clean`、`PIO: Update`、新建 ESP32-C3 / STM32F103 工程 |
| `.vscode/launch.json` | Cortex-Debug 两套模板（J-Link / ST-Link），填环境名与芯片型号即可断点调试 |
| `.vscode/extensions.json` | 推荐插件清单（VSCode 打开会提示「安装全部」） |
| `platformio.ini` | ESP32-C3（Arduino）与 STM32F103（bluepill）两套环境示例 |
| `scripts/copy_firmware.py` | 编译完成后把 `firmware.elf/.bin/.hex/.uf2` 复制到 `firmware/<env>_firmware.*` |
| `src/main.cpp` | Arduino 示例：串口打印 + LED 闪烁（可直接编译烧录） |

---

## 2. 三种打开方式

### 2.1 Web 控制台 / 手机端（推荐）

- 控制台首页「快捷」卡片 → **🛠 打开 VSCode 写固件**
- 手机端「动画」页 → **🛠 在电脑上打开 VSCode**
- 完整指南页 `/guide` → 顶部按钮

点击后会请求本机 Hub 的 `POST /api/open-vscode`，服务端调用 `vscode_open` 工具，直接拉起 VSCode 并打开 `lceda-pro_ai_boards`。
> 手机端点击是让**电脑**打开 VSCode（不是手机），方便你躺床上让 AI 改完板子顺手看固件。

### 2.2 MCP 对话

```text
vscode_open()                        # 打开工作区
vscode_open(file="src/main.cpp")     # 打开并定位到文件
vscode_open(new_file="src/board.h")  # 新建文件（自动加头注释）
vscode_status()                      # 检查环境是否就绪
```

### 2.3 终端

```bash
# 直接用 VSCode 打开
code <项目路径>/lceda-pro_ai_boards

# 或重新生成工作区（覆盖 .vscode）
node tools/make-vscode-profile.mjs "D:/Embedded_learn/AI_auto/EDA-lceda/lceda-pro_ai_boards"
```

---

## 3. 新建 / 切换芯片

### 3.1 用 PlatformIO 新建

1. `Ctrl+Shift+P` → `PlatformIO: New Project`
2. 选 Board（如 `Espressif ESP32-C3-DevKitM-1`）、框架（Arduino / ESP-IDF）
3. 生成的工程直接放在本工作区即可

### 3.2 用任务模板新建

任务面板（`Ctrl+Shift+P` → `Tasks: Run Task`）：
- `PIO: New Project (ESP32-C3)` → `pio project init --board esp32-c3-devkitm-1`
- `PIO: New Project (STM32F103)` → `pio project init --board bluepill_f103c8`

### 3.3 手动改 `platformio.ini`

```ini
[env:my-board]
platform = espressif32
board = esp32-s3-devkitc-1
framework = arduino
monitor_speed = 115200
```

---

## 4. 编译 / 烧录 / 调试

| 操作 | 方式 |
|---|---|
| 编译 | `Ctrl+Shift+B` 或任务 `PIO: Build`（输出 `.pio/build/<env>/firmware.*`） |
| 烧录 | 任务 `PIO: Upload`（依赖 Build，自动先编译） |
| 串口 | 任务 `PIO: Monitor`（默认 115200，`Ctrl+]` 退出） |
| 调试 | F5 → 选 `Cortex Debug (J-Link/ST-Link)` → 填 env 与芯片型号 |
| 清理 | 任务 `PIO: Clean` |

> 首次编译会下载平台包（espressif32 / ststm32），需要几分钟，属正常。

---

## 5. 和电小樱联动：固件 → 板载效果动画

编译产物会自动复制到 `firmware/`，然后在 MCP 里：

```text
firmware_analyze(file="firmware/esp32-c3-devkitm-1_firmware.elf")
firmware_effects_infer(ai=true)
firmware_effects_render(publish=true)
```

产出：
- `firmware_fx_*.gif`（板载效果动图）
- `firmware_fx_*_storyboard.png`（12 格分镜）
- `firmware_fx_*.html`（自包含 canvas 版，手机可直接看）
- 自动发布到控制台「产物」、手机端「动画」页、个人网站

---

## 6. 常见问题

**Q: VSCode 打开后没提示装插件？**
命令面板 → `Extensions: Show Recommended Extensions`，或手动装：PlatformIO IDE、C/C++、Serial Monitor、Hex Editor、Cortex-Debug。

**Q: `pio` 命令找不到？**
PlatformIO 装好后在 `~/.platformio/penv/Scripts/pio.exe`。VSCode 的 PlatformIO 插件会自动用它；终端可直接调绝对路径。

**Q: 路径带空格（如 `D:/visual stdio code/...`）怎么办？**
`code.cmd` 内部用 `%~dp0` 拼路径，从 cmd 调用会被空格破坏。本项目的 `vscode_open` 工具**直接调 `Code.exe`**（内含 cli.js），不经过 shell，路径带空格也能用。

**Q: 想换工作区位置？**
配置 `~/.lceda-mcp/config.json`：
```json
{ "vscode": { "workspace": "D:/Embedded_learn/AI_auto/EDA-lceda/lceda-pro_ai_boards" } }
```
或环境变量 `LCEDA_MCP_VSCODE_WORKSPACE`。

**Q: 想换 VSCode 安装路径？**
配置 `vscode.command` 指向 `.../bin/code.cmd`，或环境变量 `LCEDA_MCP_VSCODE`。程序会从它反推 `Code.exe` 所在目录。

---

## 7. 实现说明（给维护者）

- 工具实现：`src/tools/vscode.js`
  - `findVscode(cfg)`：优先 `vscode.command` / 环境变量，其次常见安装路径，再 `where code` 兜底
  - `launchVscode()`：`spawn(Code.exe, ['--reuse-window', ...targets])`，**必须清除 `ELECTRON_RUN_AS_NODE`**（否则 Code.exe 会当 Node 运行、不弹窗口）
  - `runCodeCli()`：`Code.exe <cli.js> --list-extensions`，`ELECTRON_RUN_AS_NODE=1`
- Web 端点：`src/web/http.js`
  - `GET /api/vscode-status` → 调 `vscode_status` 工具
  - `POST /api/open-vscode` → 调 `vscode_open` 工具
  - `GET /guide` → 完整使用指南页
- 页面入口：`src/web/dashboard/index.html`「快捷」卡片、`src/web/mobile/index.html`「动画」页、`src/web/guide/index.html` 顶部按钮

---

## 8. 实测记录

| 项 | 结果 |
|---|---|
| VSCode 版本 | 1.151.1（`D:/visual stdio code/Microsoft VS Code`） |
| 已装插件 | 83 个，关键 5 个（PlatformIO / C++ / Serial / Hex / Cortex-Debug）齐全 |
| PlatformIO Core | 6.1.18 |
| `vscode_status` | 5/5 检查通过 |
| `vscode_open` | 成功拉起窗口，标题 `main.cpp - lceda-pro_ai_boards - Visual Studio Code` |
| Web 入口 | 控制台 / 手机端 / 指南页三处按钮均可点，`POST /api/open-vscode` 返回 `ok:true` |

---

## 9. 补充：VSCode「配置文件（Profile）」版（2026-12-28 晚）

> 用户反馈「没看到配置文件」——原来指的是 VSCode 的 **Profile（配置文件）**，不是工作区文件夹。已补上。

### 9.1 你的 VSCode 是 portable 版

| 项 | 值 |
|---|---|
| 安装 | `D:\VSCode-win32-x64-1.102.3`（**portable**，配置在 `data\user-data`，不是 `%APPDATA%`） |
| 已有 Profile | `STM32` / `GD32` / `ESP32` |
| 新增 Profile | **`lceda-pro_ai_boards`**（`-30f15a2e`） |

### 9.2 这个 Profile 里配了什么

| 项 | 内容 |
|---|---|
| settings.json | 28 项：C17/C++17、gcc-arm、PlatformIO、串口 1200、`.hex/.bin/.elf/.ld` 关联、Task Buttons 4 个 |
| 扩展 | 11 个：**PlatformIO IDE 3.3.4**（新装）、C/C++、Cortex-Debug、Hex Editor、Serial Monitor（eclipse-cdt）、CMake、ESP-IDF、STM32Cube、EIDE 等 |
| 工作区关联 | `lceda-pro_ai_boards` 文件夹 → 该 Profile（打开即用这套配置） |

### 9.3 怎么确认你能看到它

1. 打开 VSCode（portable 版）
2. 左下角齿轮 → **配置文件** → 应看到 `STM32`、`GD32`、`ESP32`、**`lceda-pro_ai_boards`**
3. 或点左下角头像/齿轮 → 「配置文件」子菜单

> 注意：如果你打开的是 `D:\visual stdio code` 那个**安装版** VSCode，它的 Profile 列表里也有一个同名项（我之前误建的）。**以 portable 版（`D:\VSCode-win32-x64-1.102.3`）里的那个为准。**

### 9.4 工具侧如何带 Profile 启动

`vscode_open` 现在默认：
```
Code.exe --profile lceda-pro_ai_boards --new-window <工作区>
```
- 必须 `--new-window`：否则会被已运行的默认 Profile 窗口接管，目标 Profile 不生效
- 可用 `vscode_open(profile=false)` 关闭；或 `vscode_open(profile="ESP32")` 换别的 Profile
- 配置 `~/.lceda-mcp/config.json`：
```json
{ "vscode": { "command": "D:/VSCode-win32-x64-1.102.3/bin/code.cmd", "profile": "lceda-pro_ai_boards", "workspace": "D:/Embedded_learn/AI_auto/EDA-lceda/lceda-pro_ai_boards" } }
```

### 9.5 实测

| 检查 | 结果 |
|---|---|
| `vscode_status` | **6/6 通过**（VSCode / 工作区 / 配置文件 5/5 / Profile / PIO 6.1.18 / 关键插件 58 个） |
| 窗口标题 | `platformio.ini - lceda-pro_ai_boards - lceda-pro_ai_boards - Visual Studio Code`（第二段即 Profile） |
| `vscode_open` 返回 | `{ ok: true, profile: "lceda-pro_ai_boards" }` |

### 9.6 portable VSCode 踩的两个坑

1. **`--install-extension` 静默失败**（GUI 实例占用时）。解决：从 Marketplace 下 VSIX → 解压到 `data/extensions/` → 手动登记 `extensions.json`（`tools/install-vsix.mjs` + `tools/install-vsix-into-profile.mjs`）。
2. **PowerShell `Expand-Archive` 不认 `.vsix`**（只认 `.zip`）。解决：先复制成 `.zip` 再解压。
