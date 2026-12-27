import { makePair, call } from './smoke.mjs';
import { startHub } from '../src/web/http.js';
const { client, ctx } = await makePair({ dataDir: process.env.SK_DATA, hub: { enabled: true, port: 7390 } });
ctx.version = 'dev';
const server = await startHub(ctx); const base = `http://127.0.0.1:${server.address().port}`;
const spec = JSON.parse((await import('node:fs')).readFileSync('examples/esp32c3-mini.json', 'utf8')); spec.approval = true; spec.approval_timeout_s = 2;
const r = await call(client, 'auto_design', { spec, approval: true, approval_timeout_s: 2, wait_ms: 50000 });
console.log('auto ok', r.json.ok, 'stoppedAt', r.json.stoppedAt); for (const st of r.json.steps || []) console.log('  ', st.skipped ? '⏭' : st.ok ? '✅' : '❌', st.step, st.summary || '');
for (const p of ['/', '/m/', '/api/state', '/api/health', '/qr', '/site/', '/shared/icon.svg', '/m/manifest.webmanifest', '/m/sw.js', '/bridge/status', '/files/' + encodeURIComponent('esp32c3-mini') + '/', '/nope']) { const res = await fetch(base + p); console.log(res.status, p, res.headers.get('content-type')?.split(';')[0], (await res.arrayBuffer()).byteLength); }
const st = await (await fetch(base + '/api/state')).json(); console.log('state files', JSON.stringify(st.files), 'health', st.current.health, 'approvals', st.approvals.map((a) => a.status + ':' + a.title));
const g = await (await fetch(base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'guidance', text: '测试指导' }) })).json(); console.log('guidance', g.ok);
const ch = await (await fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: '下一步做什么？' }) })).text(); console.log('chat', ch.slice(0, 200).replace(/\n/g, ' '));
// SSE
const ac = new AbortController(); const sse = await fetch(base + '/api/events', { signal: ac.signal }); const reader = sse.body.getReader(); const first = new TextDecoder().decode((await reader.read()).value); console.log('sse', first.slice(0, 60).replace(/\n/g, ' ')); ac.abort();
server.close(); process.exit(0);
