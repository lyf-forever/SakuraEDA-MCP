// 把 VSIX 直接解压安装到 portable VSCode 的扩展目录 + 登记到 Profile
// 用法: node tools/install-vsix-into-profile.mjs <vsix> <vscodeRoot> <profileLocation>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [vsix, vscodeRoot, profileLoc] = process.argv.slice(2);
if (!vsix || !vscodeRoot) { console.error('usage: install-vsix-into-profile.mjs <vsix> <vscodeRoot> [profileLocation]'); process.exit(1); }
const extRoot = path.join(vscodeRoot, 'data', 'extensions');
const work = path.join(process.env.TEMP || '.', 'vsix-unpack-' + Date.now());
fs.mkdirSync(work, { recursive: true });
// VSIX 是 zip：用 PowerShell 解压（避免依赖 unzip）
const zipCopy = path.join(process.env.TEMP || '.', 'vsix-' + Date.now() + '.zip'); fs.copyFileSync(vsix, zipCopy);
  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Path '${zipCopy.replace(/'/g, "''")}' -DestinationPath '${work.replace(/'/g, "''")}' -Force`], { stdio: 'ignore' });
const pkgFile = path.join(work, 'extension', 'package.json');
if (!fs.existsSync(pkgFile)) { console.error('✗ VSIX 结构异常：没有 extension/package.json'); process.exit(1); }
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const fullId = `${pkg.publisher}.${pkg.name}`;
const dirName = `${fullId}-${pkg.version}`;
const dest = path.join(extRoot, dirName);
if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(path.join(work, 'extension'), dest, { recursive: true });
console.log('✓ 已解压到', dest);
// 登记到 data/extensions/extensions.json
const regFile = path.join(extRoot, 'extensions.json');
let reg = []; try { reg = JSON.parse(fs.readFileSync(regFile, 'utf8')); } catch { reg = []; }
reg = reg.filter((x) => !(x.identifier?.id || '').toLowerCase().startsWith(fullId.toLowerCase()));
const destUri = '/' + dest.split(String.fromCharCode(92)).join('/').replace(/^([A-Za-z]):/, (m, d) => d.toLowerCase() + '%3A');
reg.push({
  identifier: { id: fullId }, version: pkg.version,
  location: { $mid: 1, path: destUri, scheme: 'file' },
  relativeLocation: dirName,
  metadata: { installedTimestamp: Date.now(), source: 'gallery', id: pkg.uuid ? undefined : undefined, publisherDisplayName: pkg.publisher, targetPlatform: pkg.targetPlatform || 'undefined', updated: false, private: false, isPreReleaseVersion: false, hasPreReleaseVersion: false },
});
fs.writeFileSync(regFile, JSON.stringify(reg, null, 0));
// 登记到 Profile（若给了 profileLoc）
if (profileLoc) {
  const pd = path.join(vscodeRoot, 'data', 'user-data', 'User', 'profiles', profileLoc);
  fs.mkdirSync(pd, { recursive: true });
  const pf = path.join(pd, 'extensions.json');
  let pe = []; try { pe = JSON.parse(fs.readFileSync(pf, 'utf8')); } catch { pe = []; }
  pe = pe.filter((x) => !(x.identifier?.id || '').toLowerCase().startsWith(fullId.toLowerCase()));
  pe.push({ identifier: { id: fullId }, version: pkg.version, location: { $mid: 1, path: destUri, scheme: 'file' }, relativeLocation: dirName, metadata: { installedTimestamp: Date.now(), source: 'gallery' } });
  fs.writeFileSync(pf, JSON.stringify(pe, null, 0));
  console.log('✓ 已登记到 Profile', profileLoc, '（扩展数', pe.length, '）');
}
try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
