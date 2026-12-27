// 开发辅助：对源码做精确字符串替换（避免 shell 转义问题）。用法：node tools/patch.mjs <patch-file.cjs>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const file = process.argv[2];
const mod = require(require('node:path').resolve(file));
const ops = Array.isArray(mod) ? mod : [mod];
let applied = 0;
for (const op of ops) {
  let s = fs.readFileSync(op.file, 'utf8');
  if (op.append) { fs.writeFileSync(op.file, s + (s.endsWith('\n') ? '' : '\n') + op.append + '\n'); applied++; console.log('appended →', op.file); continue; }
  if (!s.includes(op.from)) { console.log('MISSING in', op.file, ':', String(op.from).slice(0, 100)); continue; }
  s = op.all ? s.split(op.from).join(op.to) : s.replace(op.from, () => op.to);
  fs.writeFileSync(op.file, s); applied++; console.log('ok →', op.file, op.note || '');
}
console.log(applied, 'applied');
