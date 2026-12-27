// 检查 src 下所有相对导入是否能解析（开发辅助脚本）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|mjs)$/.test(f.name)) files.push(p); } })(path.join(root, process.argv[2] || 'src'));
let bad = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const re = /(?:from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g; let m;
  while ((m = re.exec(src))) { const target = path.resolve(path.dirname(f), m[1]); if (!fs.existsSync(target)) { bad++; console.log(path.relative(root, f) + '  ->  ' + m[1]); } }
  // named export check
  const re2 = /import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g; let m2;
  while ((m2 = re2.exec(src))) { const target = path.resolve(path.dirname(f), m2[1]); if (!fs.existsSync(target)) continue; const t = fs.readFileSync(target, 'utf8'); const names = m2[0].replace(/import\s*\{/, '').replace(/\}\s*from.*/, '').split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean); for (const n of names) { const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const has = new RegExp('export\\s+(?:async\\s+)?(?:function|class|const|let|var)\\s+' + esc + '\\b').test(t) || new RegExp('export\\s*\\{[^}]*\\b' + esc + '\\b').test(t) || /export\s*\*\s*from/.test(t); if (!has) console.log(path.relative(root, f) + '  missing export: ' + n + ' in ' + m2[1]); } }
}
console.log(bad ? `未解析导入 ${bad} 处` : '全部相对导入可解析');
