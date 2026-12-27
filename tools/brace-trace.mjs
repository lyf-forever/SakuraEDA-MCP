// 调试工具：逐行追踪花括号深度（跳过字符串/模板/正则/注释），定位不配对的位置
import fs from 'node:fs';
const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');
const lines = src.split('\n');
let depth = 0; let inTemplate = 0; const stack = [];
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  let j = 0; let inS = null;
  while (j < l.length) {
    const ch = l[j], nx = l[j + 1];
    if (inS === "'" || inS === '"') { if (ch === '\\') { j += 2; continue; } if (ch === inS) inS = null; j++; continue; }
    if (inS === '//') break;
    if (inS === '/*') { if (ch === '*' && nx === '/') { inS = null; j += 2; continue; } j++; continue; }
    if (ch === '/' && nx === '/') { inS = '//'; j += 2; continue; }
    if (ch === '/' && nx === '*') { inS = '/*'; j += 2; continue; }
    if (ch === "'") { inS = "'"; j++; continue; }
    if (ch === '"') { inS = '"'; j++; continue; }
    if (ch === '`') { inTemplate++; j++; continue; }
    if (inTemplate > 0 && ch === '\\') { j += 2; continue; }
    if (inTemplate > 0 && ch === '`') { inTemplate--; j++; continue; }
    if (inTemplate > 0 && ch === '$' && nx === '{') { stack.push('{'); depth++; j += 2; continue; }
    if (ch === '{') { depth++; stack.push(i + 1); }
    if (ch === '}') { depth--; const open = stack.pop(); if (depth < 0) { console.log(`line ${i + 1}: extra }`); depth = 0; } }
    j++;
  }
  if (process.env.SHOW_ALL || (/^\s{0,4}(#|\w+\(|\})/.test(l) && l.length < 400) || /#build|MockEda|^}/.test(l)) console.log(`line ${i + 1}: depth=${depth} ${l.trim().slice(0, 80)}`);
}
console.log('final depth', depth);
