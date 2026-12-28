import { makePair } from './smoke.mjs';
import { startHub } from '../src/web/http.js';
const { ctx } = await makePair({ dataDir: process.env.SK_DATA, hub: { enabled: true, port: 0 } });
ctx.version = 'dev';
const server = await startHub(ctx); const base = `http://127.0.0.1:${server.address().port}`;
for (const p of ['/', '/guide', '/m/', '/api/vscode-status?ext=0']) {
  const r = await fetch(base + p); const t = await r.text();
  console.log(r.status, p, r.headers.get('content-type')?.split(';')[0], t.length, p === '/guide' ? (t.includes('完整使用指南') && t.includes('打开 VSCode') ? 'OK-content' : 'MISSING') : '');
}
const vs = await (await fetch(base + '/api/vscode-status?ext=0')).json();
console.log('vscode-status ok=', vs.ok, 'checks=', vs.checks?.map((c) => (c.ok ? '✓' : '✗') + c.name).join(' '));
const open = await (await fetch(base + '/api/open-vscode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file: 'src/main.cpp' }) })).json();
console.log('open-vscode ok=', open.ok, open.opened || open.error);
server.close(); process.exit(0);
