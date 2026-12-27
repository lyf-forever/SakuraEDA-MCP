#!/usr/bin/env node
// ⚡ 电小樱 · SakuraEDA MCP — stdio 入口（由 ZCode / Claude / Cursor 等 MCP 客户端拉起）
// 注意：stdout 只能输出 MCP 协议数据；所有日志走 stderr。
import { startStdio } from './server.js';
import { loadConfig } from './config.js';
import { C, supportsColor } from './core/util.js';

process.on('uncaughtException', (e) => { process.stderr.write(`[sakura] 未捕获异常：${e.stack || e.message}\n`); });
process.on('unhandledRejection', (e) => { process.stderr.write(`[sakura] 未处理拒绝：${e?.stack || e}\n`); });

const cfg = loadConfig();
const { ctx } = await startStdio({ cfg });
const c = supportsColor();
process.stderr.write(`${c ? C.magenta : ''}🌸 ⚡ 电小樱 SakuraEDA MCP v${(await import('./server.js')).PKG.version} 已就绪${c ? C.reset : ''} · transport=${ctx.transport.chosen?.mode || ctx.transport.mode} · AI=${ctx.ai?.configured ? ctx.ai.model : '未配置'} · Hub=${ctx.hubInfo().url || '关闭'}\n`);
