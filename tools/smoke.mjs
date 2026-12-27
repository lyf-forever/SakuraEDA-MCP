// 开发用冒烟：进程内 Client ⇄ Server（内存传输），列出工具并调用几个
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createCtx, createServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';

export async function makePair(overrides = {}) {
  const cfg = loadConfig({ transport: 'sim', hub: { enabled: false }, ...overrides });
  const ctx = createCtx(cfg);
  const server = createServer(ctx);
  const client = new Client({ name: 'smoke', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); await client.connect(b);
  return { ctx, server, client };
}

export async function call(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.find((c) => c.type === 'text')?.text; let j = null; try { j = JSON.parse(text); } catch { /* ignore */ }
  return { json: j, text, images: r.content.filter((c) => c.type === 'image').length, isError: r.isError };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const { client } = await makePair();
  const tools = await client.listTools();
  const groups = {}; for (const t of tools.tools) groups[t.annotations?.readOnlyHint ? 'ro' : 'rw'] = (groups[t.annotations?.readOnlyHint ? 'ro' : 'rw'] || 0) + 1;
  console.log(`tools: ${tools.tools.length}`, groups);
  for (const [name, args] of [['env_doctor', {}], ['tool_catalog', { group: 'workflow' }], ['next_step', {}]]) {
    const t0 = Date.now(); const r = await call(client, name, args);
    console.log(`\n== ${name} (${Date.now() - t0}ms) isError=${r.isError}`, r.json ? JSON.stringify(r.json, null, 1).slice(0, 900) : r.text?.slice(0, 600));
  }
  const res = await client.listResources(); console.log('\nresources:', res.resources.map((r) => r.uri).join(' '));
  const pr = await client.listPrompts(); console.log('prompts:', pr.prompts.map((p) => p.name).join(' '));
}
