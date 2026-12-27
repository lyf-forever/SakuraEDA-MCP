// ⚡ 打包桥接扩展 → dist/lceda-sakura-bridge.eext（.eext 本质是 zip）
// 零依赖：自己写 ZIP（store 方式，不压缩），保证跨平台不依赖 zip 命令
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'bridge-extension');
const OUT_DIR = path.join(ROOT, 'dist'); const OUT = path.join(OUT_DIR, 'lceda-sakura-bridge.eext');

const files = [];
(function walk(d, rel = '') { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + f.name : f.name; if (f.isDirectory()) walk(path.join(d, f.name), r); else files.push(r); } })(SRC);
// extension.json 必须在第一个
files.sort((a, b) => (a === 'extension.json' ? -1 : b === 'extension.json' ? 1 : a.localeCompare(b)));

const enc = new TextEncoder();
const chunks = []; const central = []; let offset = 0;
for (const name of files) {
  const data = fs.readFileSync(path.join(SRC, name)); const crc = zlib.crc32(data); const nm = enc.encode(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nm.length, 26); local.writeUInt16LE(0, 28);
  chunks.push(local, Buffer.from(nm), data);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(0, 10); cd.writeUInt16LE(0, 12); cd.writeUInt16LE(0, 14); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nm.length, 28); cd.writeUInt16LE(0, 30); cd.writeUInt16LE(0, 32); cd.writeUInt16LE(0, 34); cd.writeUInt16LE(0, 36); cd.writeUInt32LE(0, 38); cd.writeUInt32LE(offset, 42);
  central.push(Buffer.concat([cd, Buffer.from(nm)])); offset += local.length + nm.length + data.length;
}
const cdBuf = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(OUT, Buffer.concat([...chunks, cdBuf, end]));
const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'extension.json'), 'utf8'));
console.log(`✓ 已打包 ${files.length} 个文件 → ${OUT.replace(/\\/g, '/')}（${fs.statSync(OUT).size} 字节）`);
console.log(`  ${pkg.displayName} v${pkg.version} · 安装：立创EDA专业版 → 设置 → 扩展 → 扩展管理器 → 导入扩展（选择 .eext）`);
