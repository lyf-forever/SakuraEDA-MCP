// 生成 docs/03-工具手册.md（与代码保持同步）
import fs from 'node:fs';
import { TOOLS, toolsByGroup } from '../src/tools/registry.js';
for (const m of ['env', 'calc', 'parts', 'project', 'project-import', 'project-cleanup', 'sch', 'pcb', 'workflow', 'ai', 'firmware', 'publish', 'mobile', 'vscode']) await import('../src/tools/' + m + '.js');

const groups = { env: ['环境与元信息', '先跑 `env_doctor`；不确定有什么工具就跑 `tool_catalog`。'], kb: ['知识库', '设计前先检索：`kb_search("复位")` / `kb_search("LDO")`。'], calc: ['工程计算器', '每个计算器都有独立工具（`calc_<id>`），也可以 `calc_run(id, input)` 统一调用。返回 `{summary, outputs[{label,value,unit,display}], warnings, suggestions}`。'], parts: ['器件选型（立创商城）', '`part_smart_select` 是核心：给 `role` + `params` + 封装/库存/价格约束，返回带评分和理由的候选。'], project: ['工程管理', '典型顺序：`project_create` → 设计 → `project_save`；大改动前 `project_snapshot`。', '📥 导入现成工程做 AI 分析：`project_import_scan(dir)` 看目录里有什么 → `project_import_parse(file)` 零成本解析 → `project_import_analyze(files=[...])` 出【项目方案 + 工程软件端开发路线 + 开发建议】。支持 `.eprj/.eprj2`（SQLite）与 `.eprj3`（文件夹工程）。', '🧹 清理自动化测试工程：`project_cleanup_scan` → `project_cleanup_execute(dry_run=false)`（自动备份到回收站）→ `project_cleanup_restore` 可恢复；`real-auto.mjs` 跑完默认自动调用。'], sch: ['原理图', '坐标单位 mm。`sch_place_components` 不填坐标会自动按网格排；`sch_connect_net` 用 `style=auto/label/wire` 控制连线方式。'], pcb: ['PCB', '核心流程：`pcb_set_board_outline` → `pcb_import_changes` → `pcb_layout_plan` → `pcb_layout_preview` → `pcb_apply_layout` → `pcb_copper_pour` → `pcb_auto_route` → `pcb_run_drc`/`pcb_drc_autofix` → `pcb_silkscreen` → `pcb_export`。'], workflow: ['工作流编排', '`auto_design` 是总入口；单步调试用 `next_step` 问下一步；长任务用 `job_status`。'], ai: ['AI 智能助手', '没配 AI 时这些工具会返回 `ok:false` + 配置提示，不会崩。配好后 `ai_agent(allow_write=true)` 可以让它自己动手。'], firmware: ['固件效果预估', '`firmware_analyze` → `firmware_effects_infer` → `firmware_effects_render`。清单格式 `lyf-fx/1`。'], publish: ['发布 / 个人网站', '一切产物都可以 `publish_artifact`；报告用 `publish_report`。'], mobile: ['移动端协作', '`mobile_status` 出二维码；`guidance_take(wait_ms)` 读手机指导；`approval_wait` 等审批。'], vscode: ['VSCode 固件工作区', '`vscode_open` 一键打开 lceda-pro_ai_boards 写固件；`vscode_status` 检查 VSCode / PlatformIO / 插件是否就绪。'] };

const g = toolsByGroup();
const L = [];
L.push('# 03 · 工具手册（' + TOOLS.length + ' 个）', '', '> 本文由 `node tools/gen-tool-doc.mjs` 生成，与代码同步。参数细节以 MCP `inputSchema` 为准；所有工具返回 JSON，`imageContent:true` 的会同时返回图片。', '', '## 快速索引', '');
for (const [k, [name, ,]] of Object.entries(groups)) if (g[k]) L.push(`- **${name}**（\`${k}\`，${g[k].length} 个）：` + g[k].map((t) => '`' + t.name + '`').join('、'));
L.push('', '---', '');
let i = 0;
for (const [k, [name, desc]] of Object.entries(groups)) {
  if (!g[k]) continue; i++;
  L.push(`## ${i}. ${name}（\`${k}\`）`, '', desc, '', '| 工具 | 说明 | 只读 |', '|---|---|---|');
  for (const t of g[k]) L.push(`| \`${t.name}\` | ${t.title}${t.description ? ' — ' + t.description.split('。')[0].replace(/\|/g, '\\|') : ''} | ${t.readOnly ? '✅' : ''} |`);
  L.push('');
}
L.push('---', '', '## 附：常用调用片段', '', '```text');
L.push('# 一键全自动（示例规格）\nauto_design(spec_file="examples/esp32c3-mini.json")\n\n# 只做评审\n design_review(ai=true, publish_report=true)\n\n# 布局 → 效果图 → 手机审批 → 应用\npcb_layout_plan()\npcb_layout_preview(request_approval=true)\napproval_wait(id="<审批id>", timeout_ms=60000)\npcb_apply_layout(approval_id="<审批id>")\n\n# 固件效果\nfirmware_analyze(file="C:/path/firmware.hex")\nfirmware_effects_infer(ai=true)\nfirmware_effects_render(publish=true)');
fs.writeFileSync('docs/03-工具手册.md', L.join('\n') + '\n');
console.log('wrote docs/03-工具手册.md', TOOLS.length, 'tools');
