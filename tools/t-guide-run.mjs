import { makePair } from './smoke.mjs';
import { startHub } from '../src/web/http.js';
const { ctx } = await makePair({ dataDir: process.env.SK_DATA, hub: { enabled: true, port: 0 } });
const server = await startHub(ctx); console.log('READY', server.address().port);
setTimeout(() => process.exit(0), 240000);
