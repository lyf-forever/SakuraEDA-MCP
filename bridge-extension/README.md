# ⚡ 电小樱桥接 · SakuraEDA Bridge（立创EDA专业版扩展）

> 让 SakuraEDA MCP（电小樱）操控**没有内置 CLI 的旧版**立创EDA专业版（V2.2 / V3.x）。V4.1.70+ 可直接用官方 CLI，不必装本扩展。

## 原理

EDA 扩展运行在沙箱里，**不能开监听端口**，所以反过来：扩展主动长轮询本机 Hub（默认 `http://127.0.0.1:7357`），取回 MCP 侧下发的 API 代码片段，在扩展上下文里用 `eda.*` 执行，再把结果回传。

```
ZCode/AI ──MCP──▶ lceda-mcp 进程 ──▶ Hub(HTTP :7357) ◀──长轮询── 本扩展 ◀──▶ eda.* API ──▶ 立创EDA
```

## 安装

1. 打包：`node bin/lceda-mcp.js build-ext` → `dist/lceda-sakura-bridge.eext`（也可以直接用仓库里现成的）。
2. 打开立创EDA专业版 → 顶部菜单 **设置 → 扩展 → 扩展管理器**（或「扩展」→「扩展设置」）→ **导入扩展** → 选择 `.eext` 文件 → 启用。
3. 顶部出现 **⚡电小樱** 菜单：
   - **🔌 连接 / 重连 Hub**：开始长轮询（扩展加载 1.5s 后会自动连一次）
   - **⚙ 设置 Hub 地址…**：Hub 不在 `127.0.0.1:7357` 时改（保存到 localStorage）
   - **🩺 查看连接状态** / **🖥 打开控制台** / **⏸ 暂停·继续** / **ℹ 关于**
4. MCP 侧：`~/.lceda-mcp/config.json` 里 `"transport": "bridge"`（或环境变量 `LCEDA_MCP_TRANSPORT=bridge`），运行 `lceda-mcp doctor` 看到「桥接扩展 已连接 EDA x.x.x」即成功。

## 安全

- 只连接本机 Hub；代码来自本机 MCP 进程（也就是你自己的 AI 对话）。
- 想停就 **⏸ 暂停**，或在 EDA 扩展管理器里禁用本扩展。

## 已知限制

- 本扩展按官方扩展文档与 `@jlceda/pro-api-types` 编写，**尚未在真实 EDA 内做过端到端测试**（作者机器上的 EDA 为 2.2.x）。若 `fetch` 在扩展沙箱里被限制，请反馈报错信息。
- 每次 Hub 下发的代码都是 `async (eda, a) => {...}` 字符串，在扩展里用 `AsyncFunction` 执行；需要 `eda` 全局可用。
