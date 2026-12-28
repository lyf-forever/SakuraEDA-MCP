import { makePair, call } from './smoke.mjs';
const { client } = await makePair({ dataDir: process.env.SK_DATA, hub: { enabled: false } });
const st = await call(client, 'vscode_status', {});
console.log('STATUS ok=', st.json.ok);
for (const c of st.json.checks || []) console.log(' ', c.ok ? '✓' : '✗', c.name, '—', String(c.detail).slice(0, 100));
console.log('extensions:', JSON.stringify(st.json.extensions));
