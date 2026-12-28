import { makePair, call } from './smoke.mjs';
const { client } = await makePair({ dataDir: process.env.SK_DATA, hub: { enabled: false } });
const r = await call(client, 'vscode_open', { file: 'src/main.cpp' });
console.log('open:', JSON.stringify(r.json).slice(0, 400));
await new Promise((x) => setTimeout(x, 6000));
const st = await call(client, 'vscode_status', { check_extensions: false });
console.log('open window?', st.json.open);
