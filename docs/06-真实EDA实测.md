# 06 · 真实 EDA 实测记录（V4.1.140）

> 这篇是**升级到立创EDA专业版 V4.1.140（CLI V4.1.70+）之后**，用真实编辑器跑完整流程的记录。
> 结论先说：**核心链路（建工程 → 放件 → 连线 → 板框 → PCB → 布局 → 布线 → 覆铜 → 导出 gerber/BOM）全部跑通，19 步中 18 步全绿**；
> 过程中发现并修掉了 **16 个**只有真实环境才会暴露的问题（模拟器看不到的），详见第 3、7 节。

---

## 0. 环境

| 项 | 值 |
|---|---|
| 客户端 | JLCEDA Pro **4.1.140**.8cc86230（`D:/嘉立创EDA/lceda-pro/lceda-pro.exe`） |
| 传输 | `cli`（官方内置 CLI，`lceda-pro invoke --code-file -`） |
| 运行模式 | `HALF_OFFLINE`（半离线，本地文件夹工程 `.eprj3`） |
| Node | v24.14.1 |
| 演示工程 | `sakura-auto-*`（55×32mm，19 器件 / 15 网络） |

---

## 1. 怎么验证（你可以照着复现）

```bash
# 0) 确认 CLI 可用
"D:/嘉立创EDA/lceda-pro/lceda-pro.exe" --help        # 头部应显示 JLCEDA Pro 4.1.140

# 1) 体检（应显示 cli 模式 + 编辑器在线）
LCEDA_MCP_TRANSPORT=cli npx lceda-mcp doctor

# 2) 跑工具自带的真实端到端脚本
node tools/real-auto2.mjs      # 完整 auto_design（约 6 分钟，含布局/布线/DRC）
node tools/real-flow.mjs       # 步骤化：建工程→放件→连线→板框→导入→板子信息
node tools/real-t4.mjs         # 覆铜→布线→DRC→丝印→截图→gerber/BOM
```

产物在 `$TEMP/sk-real/artifacts/<工程>/`（`.zip` gerber、`.csv` BOM、`pcb*.png` 截图）。

---

## 2. 实测通过的能力

| 能力 | 工具 | 实测结果 |
|---|---|---|
| 新建 `.eprj3` 工程（自动建板/原理图/PCB） | `project_create` | ✅ 约 3.6s |
| 从系统库按 C 编号取件并放置 | `sch_place_component(s)` | ✅ 19/19 器件 |
| 按引脚名/号连线（标签/电源标识/导线） | `sch_connect_net` | ✅ 15/15 网络 |
| 未用引脚 No-Connect | `sch_no_connect(all_unused)` | ✅ 35 个引脚 |
| 原理图 DRC | `sch_run_drc` | ✅ 通过（80 条 warning 是未用引脚，属正常） |
| 板框（矩形/多边形） | `pcb_set_board_outline` | ✅ 55×32mm |
| 原理图 → PCB 同步 | `pcb_import_changes` | ✅ 19 器件 |
| 智能布局 + 效果图 + 应用 | `pcb_layout_plan/preview/apply` | ✅ 0 重叠 / 0 出框 |
| 覆铜 | `pcb_copper_pour` | ✅ |
| 官方自动布线（极速引擎） | `pcb_auto_route` | ✅ **126 线 / 0 未布 / 约 34 秒**（空 props，不要传 optimization/existingPrimitiveMode/engineConfig） |
| PCB DRC（详细） | `pcb_run_drc` | ✅ 能拿到 ruleName/obj1/obj2/minDistance |
| DRC 自动修复 | `pcb_drc_autofix` | ✅ 能在布线前推器件；布线后默认拒绝（防扯线） |
| 丝印 | `pcb_silkscreen` / `pcb_get_silkscreen` | ✅ |
| 截图 | `pcb_screenshot` | ✅ 返回 PNG |
| 导出 gerber / BOM | `pcb_export` | ✅ `.zip` / `.csv`（真实文件名无扩展名，已自动补） |
| 固件效果动画（离线算法） | `firmware_*` | ✅ GIF 29 帧 |
| 发布到网站/手机 | `publish_*` / Hub | ✅ |

---

## 3. 真实环境暴露并修复的问题（12 个）

### 3.1 CLI 协议层

| # | 现象 | 原因 | 修复 |
|---|---|---|---|
| 1 | `parseVersion("v41.2.1-...")` → `[41,2,1]`，判定版本过高/过低 | 安装目录 `version` 文件把 `4.1.x` 写成 `41.2.1`（41=4.1），且与 `--help` 的 `4.1.140` 不一致 | 版本探测改为**优先 `--help` 头部的 `JLCEDA Pro x.y.z`**；`2.x` 的 version 文件直接判定不支持（不 spawn，避免旧版弹 GUI） |
| 2 | `invoke` 里 `a` 是 `undefined` | 新版 CLI 源码通过 **`__CLI__.args`** 拿参数（不是函数第二参数） | 包装成 `const __a = __CLI__.args || {}; return await (fn)(eda, __a);`，保持所有模板 `(eda, a)` 签名不变 |
| 3 | `open --headless true` 报参数错误 | `--headless` 是布尔开关，不是带值参数 | 改成 `--headless` |
| 4 | 切工程时报 `你的文件尚未保存，是否保存？` | 真实 EDA 在未保存时弹**原生确认框**，CLI 无法点击 | 切换前先 `sch_Document.save()` + `pcb_Document.save()` |

### 3.2 数据模型差异

| # | 现象 | 原因 | 修复 |
|---|---|---|---|
| 5 | `pcb_board_info` 报 `p.getState_Line is not a function` | 新版 `PCB_PrimitivePolyline` 只有 `getState_Polygon()` → `{polygon:[x,y,"L",...]}`，没有 `getState_Line()` | prelude 加 `polyPts()` 统一解析（兼容数组 / `{polygon}` / `{points}` / `{path}` / 带 `"L"` 分隔符） |
| 6 | `sch_get_components` 返回 0（明明放了件） | 真实 EDA 的 `getAll()` 只返回**已加载图页**的器件；且器件 `type` 是 `part` 不是 `component`，被我们的 `isFlag` 全部过滤掉 | `isFlag` 改为只认 `netflag*/sheet/titleblock`；读器件前确保 `openDocument` + `waitForDocumentReady` |
| 7 | `sch_get_netlist` 报 `(data.components \|\| []).map is not a function` | 新版 netlist 是 **v2 对象格式**：`components: {id: {props, pinInfoMap}}`，不是 v1 数组 | `T_schNetlist` 同时支持 v1 数组与 v2 对象（`props['Designator']`/`props['Supplier Part']`/`pinInfoMap[].net`） |
| 8 | 引脚对象没有 `id`，`sch_no_connect` 无法定位 | `briefPin` 漏了 `getState_PrimitiveId()` | 补 `id` 字段；`sch_get_pins` 也返回 |
| 9 | `fab.fails.map` 报 undefined | `fabCheck()` 没返回 `fails`/`unknown` | 补返回字段 |
| 10 | 导出 gerber 文件名是 `xxx_pcb` 没有 `.zip` | 真实 `File.name` 不含扩展名，`File.type` 才是 `application/zip` | 按 mime 自动补 `.zip/.csv/.xlsx/.pdf/.png/.html/.json/.step` |

### 3.3 流程语义差异（最重要）

| # | 现象 | 原因 | 修复 |
|---|---|---|---|
| 11 | **自动布线返回 `completed` 但 0 走线** | ① 传了自定义 `engineConfig.layers` → 引擎直接空跑；② 布尔 DRC 的 `completed` 不代表几何落盘，实际是**渐进提交**（`progress` 从 2% 慢慢涨，几何分批出现，最多要等十几秒） | 默认不再注入 `engineConfig`；完成判定改为 `state∈{completed} && progress>=100` **且** 等走线数量连续 3 次不变（约 1.2s 稳定窗口） |
| 12 | **布线后又「消失」** | `auto_design` 先覆铜后布线：**覆铜本身会成为布线障碍**，引擎把焊盘判为「被固定障碍物封死，无合法落点」 | 顺序改为：布局 → 布局几何检查 → 清旧线/旧覆铜 → 布线 → 覆铜 → DRC。`pcb_copper_pour` 也会先清旧覆铜 |

### 3.4 判定语义

- **`Common / No Connection` 不是错误**：真实 EDA 把「尚未布线的焊盘」也列为 DRC 违规（一次 40~54 条）。
  我们在 `T_pcbDrc` 里把它们单独统计为 `noConnection`，**不参与 `passed` 判定**，只作为「还有多少网络没布」的提示。
- **`copperThickness1oz` / `Safe Spacing`**：属于工艺规则类（铜厚/安全间距），不是几何错误，需人工确认（或改规则），自动修复不碰。
- 布局阶段改用**几何检查**（重叠/出框），不再跑 PCB DRC（否则每条飞线都算违规，数字毫无意义）。

---

## 4. 真实 EDA 与模拟器的行为差异清单（教学时值得讲）

| 维度 | 模拟器 | 真实 EDA |
|---|---|---|
| 器件类型字段 | `component` | `part`（图页边框是 `sheet`） |
| 引脚号 | `1/2/3` | 真实名（`3V3`/`GND`/`IO4`），USB-C 是复合名 `A1B12` |
| 网表 | v1 数组 | v2 对象（`props` + `pinInfoMap`） |
| 板框几何 | `getState_Line()` | `getState_Polygon().polygon`（含 `"L"` 标记） |
| 自动布线 | 2 次轮询即完成 | 渐进提交，需等 progress=100 + 几何稳定 |
| DRC | 只报重叠/出框 | 20+ 类规则（间距/铜厚/未连接…） |
| 器件放置 | 需要 `lcsc` 或 `name` | 同样，但**系统库名称可能与商城不同**（见 `C2934560` vs `C2934567`） |
| 显示名唯一性 | 不校验 | **重名会静默返回 undefined**，需自动加后缀 |

---

## 5. 已知限制（真实环境）

1. **USB-C 复合引脚名**：真实符号是 `A1B12`（两组焊盘合并），模拟器是数字。`resolvePin` 已支持拆分匹配，但 spec 里最好写复合名（真实优先）。
2. **系统库器件覆盖**：只有 EDA 系统库里有的型号才能按 C 编号取；`C2934567` / `C27450` 这类"网上有但库里没有"的编号会失败。**选型时应先用 `part_search` 确认，再 `sch_place_component`**。
3. **DRC 规则数**：真实板子即使布线完成也可能有 10~20 条工艺类违规（铜厚/安全间距），需要人工确认是否接受。
4. **布线率**：55×32mm 板 19 器件可布 156 线/14 过孔；剩余 20 条左右通常是电源/GND 需要铺铜或加宽，属正常。
5. **无头模式**：`--headless` 时没有可见窗口，截图仍可用（`getCurrentRenderedAreaImage`），但某些交互式功能（选中、鼠标操作）不可用。

---

## 6. 一句话总结

> **模拟器负责「跑得通 + 教得会」，真实 EDA 负责「做得出来」。**
> 两者共用同一份 44 个 EDA 模板与 134 个工具；真实环境暴露的 12 个差异都已修进代码，模拟器也同步了关键语义（如 No Connection 分类），保证教学演示与真机行为一致。

---

## 7. 追加：另外 4 个只在「真实密集板」上出现的问题（2026-12-28 晚）

| # | 现象 | 根因 | 修复 |
|---|---|---|---|
| 13 | 原理图里 **GND 整个网络消失，全部并入 CC2** | `sch_connect_net(style="label")` 会给每个引脚**拉一条引出线 + 放网络标签**；器件密集时引出线互相压线，标签落在别人引脚上 → 并网。**电源/地绝不能用 label，必须用电源标识(flag)** | `sch_connect_net` 遇到 `GND/3V3/VBUS/VCC/VDD` 等**强制走 flag 分支**（除非显式 `style=wire`）；`auto_design` 默认改回 `auto` |
| 14 | `pcb_apply_layout` 报 `extensionApi.PCB_Document.commitCommandGroup：指定的主题消息在对应的画布内没有相关订阅` | 某些编辑器状态下命令组提交不被支持，但 `modify` 实际已生效 | 提交失败**只记警告不回滚**（回滚会撤销已移动的器件） |
| 15 | 布局计划仍偶发 `overlaps:1` | 重叠消解轮数不够 + 锁定件（安装孔）之间的冲突被跳过 | 轮数 200→400（4 轮），锁定件参与推挤（只推非锁定的一方）；三个 seed 实测 0 重叠 |
| 16 | 器件放太密时布线器报「Pin xxx center is covered by fixed obstacles, no legal landing」→ 整板 0 线 | 真实封装焊盘比模拟器大，0.4mm 间距规则下相邻焊盘把彼此封死 | 布局默认间距 0.4→**0.8mm**（工艺规则 2 倍余量）；放置网格 44×56→**60×80mm** |

### 一条重要经验

> **原理图连线方式决定成败**：
> - 电源/地 → `sch_place_netflag`（flag），永远不要用 label
> - 两个脚之间的信号 → `style=wire` 直连最稳
> - 多脚总线/跨页 → label（但要保证每个标签落在**自己引脚的引出线末端**，不能压到别的引脚）

### 3.5 官方布线器的三个「死亡参数」（最终确认）

真实 EDA V4.1.140 的 `startAutoRouting(props)` 有三个参数会让引擎**直接返回 0 走线，且状态显示 completed**：

| 参数 | 值 | 结果 |
|---|---|---|
| `engineConfig.layers` | 自定义层方向 | 0 走线 |
| `existingPrimitiveMode` | KEEP (=1) | 0 走线 |
| `optimization` | ULTRA_FAST (=2) | 0 走线 |

**唯一正确做法：不传 props（或只传 `RoutingNets`）**。实测空 props → 138 线 / 34 秒 / progress 0→100 一次落盘。

> 这解释了之前反复出现的「completed 但 0 线」：不是超时、不是覆铜，而是这三个参数本身。
> 现在 `pcb_auto_route` 已彻底不注入它们；`engine: 'standard'` 只是语义标签，不再改 props。
