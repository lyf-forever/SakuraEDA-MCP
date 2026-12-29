# ⚡ 电小樱 · SakuraEDA MCP

> 🌸 **立创EDA 的 AI 全自动化环境** — 选型 · 原理图 · Layout · 评审 · 固件效果预估 · 手机远程指导 · 个人网站
> 作者：**Lyf** · 主题：樱花 × 霓虹 × 青春

<p align="center">
  <img src="src/web/shared/icon.svg" width="96" alt="电小樱">
</p>

一套把「立创EDA专业版」变成 **AI 可编程硬件工厂** 的 MCP 环境：134 个工具、13 个分组，从一句需求到 gerber 全自动，中间每一步都能出图、评审、审批、发布。

---

## ✨ 它能做什么

| 能力 | 说明 |
|---|---|
| 🛒 **智能选型** | 立创商城实时搜索 + 7 维评分（参数/封装/库存/价格/SMT库/热度/生命周期）+ 替代料 + BOM 成本优化 |
| 🧩 **电路积木** | 15 个常用电路（LED/分压/LDO/复位/晶振/按键/I2C/USB-C/CH340 自动下载/MOS 开关/RGB/ESD/STM32 最小系统…）一键落图 |
| ⚡ **原理图** | 放置/连线/网络标签/位号重排/DRC/截图/导出（png/svg/pdf/netlist/bom） |
| 🧠 **智能布局** | 网络亲和度聚类 → 模块货架排布 → 模块内摆放（IC 居中、去耦贴电源脚、连接器靠边、安装孔四角）→ 零重叠 + 可解释理由 |
| 🖼️ **预期效果图** | 布局前先生成「预期布局效果图」PNG/SVG，**自动发布到手机端 + 个人网站**，可发起手机审批 |
| 🛤️ **布线** | 官方极速自动布线 / 电小樱简化布线器（避障+换层+过孔）/ 覆铜 / DRC 自动修复 / 载流校核 |
| 🩺 **设计评审** | 规则清单 + 健康评分（0~100，S/A/B/C/D）+ 投产检查（Fab Ready）+ AI 评审，报告一键发布 |
| 🧹 **测试工程自动清理** | 自动化验收产生的 `sakura-auto-*` 等一次性工程：扫描 → 备份到回收站 → 删除 → 清理 EDA「最近打开」；`real-auto.mjs` 跑完默认自动清理，也可 `project_cleanup_restore` 恢复 |
| 📥 **工程导入 AI 分析** | 导入 `.eprj/.eprj2`（SQLite）或 `.eprj3`（文件夹工程）→ 解析器件/网络/PCB → AI 输出**项目方案 + 工程软件端开发路线 + 开发建议**；支持多工程对比，Web `/import` 一键上传 |
| 🎬 **固件效果预估** | 导入 ELF/HEX/BIN/UF2 → 静态分析 → 推断板载效果 → **GIF 动画 + 12 格分镜 + 自包含 HTML** |
| 🤖 **AI 助手** | 智谱/DeepSeek/Moonshot/通义/OpenAI/Ollama/LMStudio 任意 OpenAI 兼容接口；咨询/评审/布局建议/**Agent 自主调工具** |
| 📱 **手机远程** | Lyf 樱花主题 PWA：看进度/健康分/效果图/动画、发指导、审批布局、和电小樱聊天；扫码即连 |
| 🌸 **个人网站** | 静态站自动生成（樱花主题），布局图/动画/报告自动归档 |
| 🏆 **成长系统** | XP/等级/成就（25 个），控制台实时显示 |
| 🧮 **26 个工程计算器** | 分压/LED/RC/晶振负载/I2C 上拉/运放/ADC/波特率/线宽/过孔载流/阻抗/铜厚/热过孔/LDO 散热/Buck/电池寿命/电源预算… |

---

## 👋 第一次接触？先读这页

**不知道这套系统怎么用、文档该按什么顺序看？** → [docs/00-开始在这里.md](docs/00-开始在这里.md)

一页讲清：
- 系统由哪 5 个部分组成（MCP / 三种传输 / EDA / Web 五页面 / VSCode 工作区）
- 10 份文档各讲什么、给谁看、什么时候看
- **按角色的学习顺序**（想用它做板 / 要教别人 / 要改代码）
- 按「我想干什么」查表

---

## 🖱 日常启动：双击就行

Hub（Web 控制台）现在由**守护进程**托管：**崩溃自动重启、状态持久化、单实例锁**。项目根目录的脚本：

| 双击这个 | 作用 |
|---|---|
| **`后台启动控制台.vbs`** | ⭐ **推荐**：后台静默启动守护进程 + 自动打开浏览器（关窗口也不影响） |
| `启动控制台.bat` | 前台启动守护进程，能看到实时日志（关窗口服务仍在跑） |
| `停止控制台.bat` | 停止守护进程 + Hub + 清理锁文件 |
| `install-autostart.bat` | 安装开机自启（登录后自动拉起） |
| `uninstall-autostart.bat` | 卸载开机自启 |

**守护进程命令**（排障用）：

```bash
node bin\sakura-hubd.js --status    # PID / 端口 / 健康
node bin\sakura-hubd.js --stop      # 停止
node bin\sakura-hubd.js --daemon    # 后台启动
```

日志：`%USERPROFILE%\.lceda-mcp\logs\hub.log`（5MB 自动轮转）
状态：`%USERPROFILE%\.lceda-mcp\hub-state.json`（重启后统计数据接着用）

---

## 🚀 60 秒上手

```bash
# 1) 安装依赖（Node ≥ 20.17）
npm install

# 2) 体检：会告诉你 EDA 版本 / 传输方式 / AI / Hub 状态
npx lceda-mcp doctor

# 3) 模拟器里跑一遍「一键全自动」，并打开控制台（不碰真实工程）
npx lceda-mcp demo --keep --open

# 4) 注册到 ZCode（工作区级；想全局用加 --scope user）
npx lceda-mcp register
```

然后**新开一个 ZCode 会话**，对 AI 说：

> 「用 auto_design 跑一遍 examples/esp32c3-mini.json」

或直接：

> 「一键全自动设计一块 ESP32-C3 迷你开发板，55×32mm，带 USB-C、CH340、LDO、LED 和按键」

---

## 🧭 三种传输方式（重要）

| 模式 | 适用 | 说明 |
|---|---|---|
| `cli` | 立创EDA专业版 **V4.1.70+** | 官方内置 CLI（`lceda-pro open/invoke`），最稳，推荐升级 |
| `bridge` | **V2.2 / V3.x / V4 任意版本** | 装本仓库的桥接扩展 `.eext`（`dist/lceda-sakura-bridge.eext`），扩展长轮询本机 Hub |
| `sim` | 所有人 | 内置模拟器，教学/演示/测试用，**不会改动真实工程** |

`auto`（默认）按 `cli → bridge → sim` 顺序自动选择。**你机器上的专业版是 V2.2.32.3 / V2.2.37.7，没有内置 CLI**，所以：
- 想立即上手体验 → 用 `sim`（一键全自动可跑通全部 17 步）
- 想控制真实 EDA → 装桥接扩展，或升级到 [V4.1.128](https://lceda.cn/page/download)（免费）

> ✅ **2026-12-28 更新**：已升级到 **V4.1.140**，官方 CLI 模式**已在真实 EDA 上端到端验证通过**（建工程/放件/连线/板框/PCB/布局/覆铜/布线/DRC/导出 gerber+BOM）。详见 [06-真实EDA实测.md](docs/06-真实EDA实测.md)。桥接扩展（旧版 2.2/3.x 用）仍未经真机验证。

---

## 📚 文档

| 文档 | 内容 |
|---|---|
| **[docs/00-开始在这里.md](docs/00-开始在这里.md)** | **👋 先读这页**：系统地图（5 个部分）、10 份文档全景、按角色的学习顺序、按需求查表 |
| [docs/01-架构设计.md](docs/01-架构设计.md) | 分层架构、三种传输、工具清单、数据流 |
| [docs/02-搭建教程.md](docs/02-搭建教程.md) | **从零搭建（逐步）**：环境、配置、注册、验证、桥接扩展、AI、手机、网站 |
| [docs/03-工具手册.md](docs/03-工具手册.md) | 134 个工具速查（参数/示例/返回） |
| [docs/04-教学指南.md](docs/04-教学指南.md) | **给别人上课怎么讲**：4 节课的教案、演示脚本、练习 |
| [docs/05-踩坑日志.md](docs/05-踩坑日志.md) | 构建过程踩的 78 个坑与修法（最真实的部分） |
| [docs/06-真实EDA实测.md](docs/06-真实EDA实测.md) | **V4.1.140 真机实测报告**：通过项、16 个真实环境问题与修复、限制 |
| [docs/07-VSCode固件工作区.md](docs/07-VSCode固件工作区.md) | **VSCode 固件工作区**：PlatformIO/C++/串口/调试配置、三种打开方式、编译烧录、联动固件动画 |
| [docs/08-保姆级操作手册.md](docs/08-保姆级操作手册.md) | 👶 **保姆级**：从开终端开始，每个窗口/每条命令/每个报错都讲；12 步做第一块板；VSCode 全流程；名词表 |
| [docs/09-常见问题排查.md](docs/09-常见问题排查.md) | 🔧 30 个真实报错逐条给原因+命令（装不上/连不上/跑不通/编译失败） |
| [bridge-extension/README.md](bridge-extension/README.md) | 桥接扩展安装与原理 |

---

## 🗂️ 目录结构

```
lceda-mcp/
├── src/
│   ├── index.js              # stdio MCP 入口
│   ├── server.js             # 工具/资源/提示词装配
│   ├── config.js             # 配置（~/.lceda-mcp/config.json + 环境变量）
│   ├── transport/            # cli / bridge / sim 三种传输
│   ├── eda/                  # 发到 EDA 里执行的 API 代码模板（project/sch/pcb）
│   ├── core/
│   │   ├── parts/            # 立创商城搜索、选型评分、替代料、BOM 优化
│   │   ├── layout/           # 布局规划引擎 + 效果图渲染
│   │   ├── knowledge/        # 电路积木、引脚库、嘉立创工艺规则
│   │   ├── calculators/      # 26 个工程计算器
│   │   ├── firmware/         # 固件分析、效果清单、GIF/PNG/HTML 动画
│   │   ├── ai/              # OpenAI 兼容 provider + 顾问 + Agent
│   │   ├── health.js review.js publish.js events.js jobs.js
│   │   └── sim/mock-eda.js   # 内置 Mock EDA 模拟器
│   ├── tools/                # 134 个 MCP 工具（env/calc/parts/project/project-import/project-cleanup/sch/pcb/workflow/ai/firmware/publish/mobile/vscode）
│   └── web/                  # Hub HTTP + ⚡控制台 + 📱手机端 + 个人网站生成
├── bin/lceda-mcp.js          # CLI：doctor/hub/demo/setup/register/tools
├── bridge-extension/         # 立创EDA 扩展源码（旧版 EDA 用）
├── site-template/            # 个人网站樱花主题
├── examples/                 # 示例工程 + 演示固件
├── tests/                    # 51 个测试
└── docs/                     # 文档体系
```

---

## 🔒 安全边界

- 全部操作在**你自己的电脑**上执行；不上传工程文件。
- AI 调用只发送你让它评审/咨询的内容（器件列表、网表摘要、布局图等）。
- 手机端/控制台服务默认只监听 `127.0.0.1`；开 `--lan` 才局域网可见，建议同时设 `hub.token`。
- 桥接扩展只连本机 Hub；随时可在菜单里「⏸ 暂停」。
- 模拟器模式完全隔离，适合教学演示。

---

## 🙏 致谢与来源

- 立创EDA专业版 API 类型：[`@jlceda/pro-api-types`](https://www.npmjs.com/package/@jlceda/pro-api-types)
- 立创商城搜索数据：`so.szlcsc.com`；SMT 库分类：JLCPCB 接口
- MCP 协议：`@modelcontextprotocol/sdk`

MIT License · Made with 🌸 by Lyf
