#!/usr/bin/env node
// ⚡ 电小樱 · API 索引生成器
// 把官方类型定义包 @jlceda/pro-api-types 的 index.d.ts 解析成结构化 JSON，
// 供离线 `doc_api` 工具、AI 提示词和文档使用（没有 V4 客户端也能查 API）。
//
// 用法：
//   node tools/build-api-index.mjs [path/to/index.d.ts]
//   不传路径时自动 `npm pack` 官方包到临时目录再解析。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_JSON = path.join(ROOT, 'data', 'api-index.json');
const OUT_DTS = path.join(ROOT, 'data', 'pro-api-types.d.ts');

function obtainDts(explicit) {
  if (explicit) return explicit;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pro-api-types-'));
  const cache = process.env.npm_config_cache || path.join(tmp, 'npm-cache');
  const tgz = execFileSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['pack', '@jlceda/pro-api-types', '--pack-destination', tmp, '--cache', cache, '--silent'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
  execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', tmp]);
  return path.join(tmp, 'package', 'index.d.ts');
}

function parseJavadoc(lines) {
  // lines: 文本行数组，已去掉前导 "/**" 与结尾 "*/" 和每行前导 "* "
  const out = { summary: [], remarks: [], params: [], returns: '', example: [], since: '', tags: [], recommendedFor: '' };
  let mode = 'summary';
  for (const raw of lines) {
    const line = raw.replace(/^\s*\*\s?/, '');
    const t = line.trim();
    if (/^@example\b/.test(t)) { mode = 'example'; continue; }
    if (/^@remarks\b/.test(t)) { mode = 'remarks'; continue; }
    if (/^@param\b/.test(t)) { mode = 'param'; const m = t.match(/^@param\s+(\S+)\s*-?\s*(.*)$/); out.params.push({ name: m ? m[1] : '', desc: m ? m[2] : '' }); continue; }
    if (/^@returns\b/.test(t)) { mode = 'returns'; out.returns += (out.returns ? ' ' : '') + t.replace(/^@returns\s+-?\s*/, ''); continue; }
    if (/^@since\b/.test(t)) { out.since += (out.since ? ' ' : '') + t.replace(/^@since\s+/, ''); continue; }
    if (/^@recommendedFor\b/.test(t)) { out.recommendedFor += t.replace(/^@recommendedFor\s+/, ''); continue; }
    if (/^@[a-zA-Z]+\b/.test(t)) { out.tags.push(t.split(/\s+/)[0].slice(1)); if (mode === 'summary') mode = 'remarks'; continue; }
    if (/^\s*ADD since EDA/.test(line)) { out.since = line.trim().replace(/^ADD\s+/, ''); continue; }
    if (mode === 'summary') out.summary.push(line);
    else if (mode === 'remarks') out.remarks.push(line);
    else if (mode === 'returns') out.returns += (out.returns ? ' ' : '') + line;
    else if (mode === 'param') { const p = out.params[out.params.length - 1]; if (p) p.desc += ' ' + line; }
    else if (mode === 'example') out.example.push(line);
  }
  return {
    summary: out.summary.join('\n').trim(),
    remarks: out.remarks.join('\n').trim(),
    params: out.params,
    returns: out.returns.trim(),
    since: out.since.trim(),
    example: out.example.join('\n').trim(),
    tags: [...new Set(out.tags)],
    recommendedFor: out.recommendedFor.trim(),
  };
}

function parse(src) {
  const lines = src.split(/\r?\n/);
  const classes = {};
  const interfaces = {};
  const enums = {};
  const typeAliases = {};
  let pendingDoc = null; // string[] of comment body lines
  let i = 0;
  const n = lines.length;
  function flushDoc() { const d = pendingDoc; pendingDoc = null; return d ? parseJavadoc(d) : null; }

  while (i < n) {
    const line = lines[i];
    // JSDoc 开始
    if (/^\t\/\*\*/.test(line)) {
      const body = [];
      let l = line.replace(/^\t\/\*\*/, '');
      if (!/\*\//.test(l)) { body.push(l); i++; while (i < n && !/\*\//.test(lines[i])) { body.push(lines[i]); i++; } l = i < n ? lines[i].replace(/\*\/\s*$/, '') : ''; }
      else l = l.replace(/\*\/\s*$/, '');
      body.push(l);
      pendingDoc = body;
      i++;
      continue;
    }
    let m;
    if ((m = line.match(/^\tclass ([A-Za-z0-9_]+)(?: implements ([A-Za-z0-9_, ]+))? \{\s*$/))) {
      const name = m[1];
      const doc = flushDoc() || {};
      const cls = { kind: 'class', implements: (m[2] || '').split(',').map((s) => s.trim()).filter(Boolean), summary: doc.summary || '', remarks: doc.remarks || '', since: doc.since || '', methods: {}, properties: {} };
      i++;
      // 类体
      let depth = 1;
      let mdoc = null;
      while (i < n && depth > 0) {
        const l = lines[i];
        if (/^\t\t\/\*\*/.test(l)) {
          const body = [];
          let x = l.replace(/^\t\t\/\*\*/, '');
          if (!/\*\//.test(x)) { body.push(x); i++; while (i < n && !/\*\//.test(lines[i])) { body.push(lines[i]); i++; } x = i < n ? lines[i].replace(/\*\/\s*$/, '') : ''; }
          else x = x.replace(/\*\/\s*$/, '');
          body.push(x);
          mdoc = body;
          i++;
          continue;
        }
        if (m && /^\t\t\}/.test(l)) { depth = 0; i++; continue; }
        if (depth === 1 && /^\t\}/.test(l)) { depth = 0; i++; continue; }
        // 方法声明（可能跨行，直到 ";"）
        if (/^\t\t(public |private |protected )?[A-Za-z0-9_]+\s*(<[^>]*>)?\(/.test(l) || /^\t\tpublic [A-Za-z0-9_]+\(/.test(l)) {
          let sig = l.trim();
          while (!/;\s*$/.test(sig) && i + 1 < n) { i++; sig += ' ' + lines[i].trim(); }
          const doc2 = mdoc ? parseJavadoc(mdoc) : {};
          mdoc = null;
          const mm = sig.match(/^(?:public |private |protected )?([A-Za-z0-9_]+)\s*(?:<[^>]*>)?\(/);
          const mName = mm ? mm[1] : sig;
          cls.methods[mName] = { signature: sig.replace(/;$/, ''), ...doc2 };
          i++;
          continue;
        }
        // 属性声明
        const pm = l.match(/^\t\t(public |private |protected |readonly )+([A-Za-z0-9_]+)\??:\s*(.+);\s*$/);
        if (pm) {
          const doc2 = mdoc ? parseJavadoc(mdoc) : {};
          mdoc = null;
          cls.properties[pm[2]] = { signature: pm[0].trim(), summary: doc2.summary || '', type: pm[3].replace(/;$/, '') };
          i++;
          continue;
        }
        if (l.trim().startsWith('//')) { i++; continue; }
        if (l.trim() === '') { i++; continue; }
        // 其他行（例如重载注释）
        i++;
      }
      classes[name] = cls;
      continue;
    }
    if ((m = line.match(/^\tinterface ([A-Za-z0-9_]+)(?: extends ([^{]+))? \{\s*$/))) {
      const name = m[1];
      const doc = flushDoc() || {};
      const body = [];
      i++;
      while (i < n && !/^\t\}/.test(lines[i])) { body.push(lines[i]); i++; }
      i++;
      interfaces[name] = { kind: 'interface', extends: (m[2] || '').split(',').map((s) => s.trim()).filter(Boolean), summary: doc.summary || '', remarks: doc.remarks || '', body: body.join('\n').replace(/\t\t/g, '').trim() };
      continue;
    }
    if ((m = line.match(/^\t(const )?enum ([A-Za-z0-9_]+) \{\s*$/))) {
      const name = m[2];
      const doc = flushDoc() || {};
      const values = {};
      i++;
      while (i < n && !/^\t\}/.test(lines[i])) {
        const l = lines[i];
        let vd = null;
        if (/^\t\t\/\*\*/.test(l)) {
          const body = [];
          let x = l.replace(/^\t\t\/\*\*/, '').replace(/\*\/\s*$/, '');
          body.push(x);
          if (!/\*\//.test(lines[i])) { i++; while (i < n && !/\*\//.test(lines[i])) { body.push(lines[i]); i++; } body.push(lines[i].replace(/\*\/\s*$/, '')); }
          vd = parseJavadoc(body);
        }
        const vm = lines[i].match(/^\t\t([A-Za-z0-9_]+)\s*=\s*(.+?),?\s*$/);
        if (vm) values[vm[1]] = { value: vm[2], summary: vd ? vd.summary : '' };
        i++;
      }
      i++;
      enums[name] = { kind: 'enum', summary: doc.summary || '', values };
      continue;
    }
    if ((m = line.match(/^\ttype ([A-Za-z0-9_]+)\s*=\s*(.+);\s*$/))) {
      const doc = flushDoc() || {};
      typeAliases[m[1]] = { definition: m[2], summary: doc.summary || '' };
      i++;
      continue;
    }
    i++;
  }
  return { classes, interfaces, enums, typeAliases };
}

const dtsPath = obtainDts(process.argv[2]);
const src = fs.readFileSync(dtsPath, 'utf8');
const parsed = parse(src);
const pkgJsonPath = path.join(path.dirname(dtsPath), 'package.json');
let version = 'unknown';
try { version = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')).version; } catch { /* ignore */ }
const result = {
  generatedAt: new Date().toISOString(),
  package: '@jlceda/pro-api-types',
  version,
  counts: { classes: Object.keys(parsed.classes).length, interfaces: Object.keys(parsed.interfaces).length, enums: Object.keys(parsed.enums).length, typeAliases: Object.keys(parsed.typeAliases).length, methods: Object.values(parsed.classes).reduce((a, c) => a + Object.keys(c.methods).length, 0) },
  ...parsed,
};
fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(result));
fs.copyFileSync(dtsPath, OUT_DTS);
console.log(`✨ API 索引已生成: ${OUT_JSON}`);
console.log(`   classes=${result.counts.classes} methods=${result.counts.methods} interfaces=${result.counts.interfaces} enums=${result.counts.enums} (v${version})`);
