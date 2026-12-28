// 从 VSCode Marketplace 查询扩展 VSIX 下载地址并安装到指定 Profile
// 用法: node tools/install-vsix.mjs <publisher.name> [profileDir]
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const target = process.argv[2];
if (!target) { console.error('usage: node install-vsix.mjs <publisher.name> [profileDir]'); process.exit(1); }

const body = JSON.stringify({
  filters: [{ criteria: [{ filterType: 7, value: target }], pageNumber: 1, pageSize: 1, sortBy: 0, sortOrder: 0 }],
  assetTypes: [], flags: 914,
});

function post(url, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json;api-version=3.0-preview.1', 'content-length': Buffer.byteLength(body) } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve(d));
    });
    req.on('error', reject); req.write(body); req.end();
  });
}
function download(url, file) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    https.get({ hostname: u.hostname, path: u.pathname + u.search, headers: { 'user-agent': 'Mozilla/5.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return download(res.headers.location, file).then(resolve, reject);
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      const out = fs.createWriteStream(file); res.pipe(out); out.on('finish', () => out.close(() => resolve(file)));
    }).on('error', reject);
  });
}

const raw = await post('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', body);
const j = JSON.parse(raw);
const ext = j.results?.[0]?.extensions?.[0];
if (!ext) { console.error('✗ 市场里找不到 ' + target); process.exit(1); }
const ver = ext.versions[0];
const asset = ver.files.find((f) => f.assetType === 'Microsoft.VisualStudio.Services.VSIXPackage');
if (!asset) { console.error('✗ 没有 VSIX 包'); process.exit(1); }
console.log(`✓ ${ext.publisher.publisherName}.${ext.extensionName} v${ver.version}`);
const vsix = path.join(process.env.TEMP || '.', `${target}-${ver.version}.vsix`);
console.log('  下载中…', asset.source.slice(0, 100) + '…');
await download(asset.source, vsix);
console.log('  已下载:', vsix, fs.statSync(vsix).size, 'bytes');
console.log('  安装命令: code --install-extension "' + vsix + '" --force');
fs.writeFileSync(path.join(process.env.TEMP || '.', 'last-vsix.txt'), vsix);
