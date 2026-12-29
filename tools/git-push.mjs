#!/usr/bin/env node
// 🌸 Sakura Git — 通用智能推送工具
//
// 解决什么问题：
//   Watt Toolkit（Steam++ / Watt 加速器）的「hosts 加速模式」会把 github.com 等域名
//   改写成 127.0.0.1，靠它自己的本地反代转发。加速器一退出或转发失效，git 就会连到
//   127.0.0.1:443 扑空 → "Connection was reset" / "Failed to connect to github.com port 443"。
//   而你可能只是拿它加速 Steam，忘了关。
//
// 本工具的设计原则：
//   1. 不修改 hosts（不影响 Steam 加速，也不需要管理员权限）
//   2. 不修改系统代理（不影响 Edge 上网）
//   3. 不修改全局 git 配置（用 `git push-safe` 显式调用时才生效）
//   4. 任何目录、任何仓库都能跑
//
// 工作方式：
//   先按原样 git push → 只在网络类错误时，用 DoH 解析 GitHub 真实 IP（绕开被污染/被改写的本地 DNS）
//   → 起一个临时 CONNECT 隧道 → 带 proxy 重试 → 完事立刻关掉。
//
// 用法（任意仓库目录下）：
//   git push-safe                    # 推当前分支到 origin
//   git push-safe --dry-run          # 演练
//   git push-safe --tunnel           # 强制走隧道
//   git push-safe --doctor           # 体检：hosts / DNS / 连通性 / 凭据
//   git push-safe --remote upstream --branch dev
//   git push-safe --tags
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NETWORK_HINTS = [
  /Could not resolve host/i, /Connection was reset/i, /Failed to connect/i,
  /Recv failure/i, /Connection timed out/i, /unable to access/i, /port 443/i,
  /ECONNREFUSED/i, /ECONNRESET/i, /TLS|SSL/i, /Operation timed out/i,
];

const DOH_ENDPOINTS = [
  'https://dns.alidns.com/resolve',
  'https://doh.pub/dns-query',
  'https://1.1.1.1/dns-query',
];

const FALLBACK_IPS = {
  'github.com': [
    '20.205.243.166', '20.27.177.113', '20.200.245.247', '20.233.83.145', '20.29.134.23',
    '20.6.7.17', '20.247.166.64', '20.175.192.147', '20.26.156.215',
    '140.82.112.3', '140.82.113.3', '140.82.114.3', '140.82.116.3', '140.82.121.3',
  ],
  'codeload.github.com': ['20.205.243.165', '140.82.112.9', '140.82.113.9', '140.82.114.9'],
  'api.github.com': ['20.205.243.168', '20.27.177.116', '140.82.112.6', '140.82.113.6'],
  'objects.githubusercontent.com': ['185.199.108.154', '185.199.109.154', '185.199.110.154', '185.199.111.154'],
};

const HOSTS_PATH = process.platform === 'win32'
  ? 'C:/Windows/System32/drivers/etc/hosts'
  : '/etc/hosts';

const GITHUB_HOST_RE = /^(api\.|codeload\.|objects\.)?github\.com$|\.githubusercontent\.com$/i;

/** 远程地址是否是 HTTPS（只有 HTTPS 才能套 HTTP 代理隧道；SSH 走不通这条） */
export function isHttpsRemote(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

/** 从 git 报错里归类问题（用于给准确建议，而不是无脑推荐隧道） */
export function classifyGitError(errText) {
  const e = String(errText || '');
  // 本地仓库状态问题（与网络无关，优先判定）
  if (/src refspec .* does not match any|failed to push some refs.*does not match/i.test(e) && !/remote:/i.test(e)) {
    return { kind: 'local', hint: '本地分支还没有任何提交（或分支名不对）—— 先 git add . && git commit -m "init"，与网络无关。' };
  }
  if (/nothing to commit|no changes added to commit/i.test(e)) {
    return { kind: 'local', hint: '没有可提交的改动，与网络无关。' };
  }
  if (/Repository not found|does not appear to be a git repository|404/i.test(e)) {
    return { kind: 'notfound', hint: '仓库不存在或没有权限（检查仓库名 / 是否已登录正确账号），与加速器无关。' };
  }
  if (/Permission denied|publickey/i.test(e)) {
    return { kind: 'auth-ssh', hint: 'SSH 公钥认证失败（与网络/加速器无关）。把公钥加到 GitHub，或改用 HTTPS 远程。' };
  }
  if (/Authentication failed|could not read Username|invalid username or password|403|401/i.test(e)) {
    return { kind: 'auth-https', hint: '凭据问题（Token 过期/无权限），与加速器无关。重新登录或更新 Token。' };
  }
  if (/Could not resolve host/i.test(e)) return { kind: 'dns', hint: 'DNS 解析失败 —— 大概率是加速器/DNS 劫持；用 git push-safe 自动走隧道。' };
  if (/Connection was reset|Failed to connect|Recv failure|ECONNREFUSED|Connection timed out|port 443|unable to access/i.test(e)) {
    return { kind: 'network', hint: '网络连接问题 —— 典型是 Watt hosts 残留或 DNS 污染；用 git push-safe 自动走隧道。' };
  }
  if (/TLS|SSL|certificate/i.test(e)) return { kind: 'tls', hint: 'TLS/证书错误 —— 检查系统时间、代理或 git http.sslBackend。' };
  return { kind: 'other', hint: '未知错误，请把上面的报错原文贴出来。' };
}

/** 远程地址是否是 SSH（git@... 或 ssh://） */
export function isSshRemote(url) {
  const u = String(url || '').trim();
  return /^git@/i.test(u) || /^ssh:\/\//i.test(u);
}

/** 从远程 URL 里取出 hostname（https 或 ssh 均可） */
export function remoteHost(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const httpsMatch = u.match(/^https?:\/\/([^/:]+)/i);
  if (httpsMatch) return httpsMatch[1];
  const scpMatch = u.match(/^[^@]+@([^:]+):/);
  if (scpMatch) return scpMatch[1];
  const sshMatch = u.match(/^ssh:\/\/(?:[^@]+@)?([^/:]+)/i);
  if (sshMatch) return sshMatch[1];
  return '';
}

/** 读 hosts，找出被改写指向本机/私网地址的 GitHub 域名（Watt hosts 模式的标志） */
export function findHostsHijack() {
  let txt = '';
  try { txt = fs.readFileSync(HOSTS_PATH, 'utf8'); } catch { return []; }
  const hits = [];
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const ip = parts[0];
    for (const host of parts.slice(1)) {
      if (GITHUB_HOST_RE.test(host)) hits.push({ ip, host });
    }
  }
  return hits;
}

/** 判断 hosts 里有没有「指向本机但本机没在监听 443」的死条目 */
export function findDeadLoopback(hits) {
  return hits.filter((h) => /^127\.|^0\.0\.0\.0$|^::1$/.test(h.ip));
}

/**
 * 合并所有 DoH 端点的解析结果 + 内置兜底 IP。
 * 不要「第一个有应答就用」—— 实测 doh.pub 会返回连不上的 20.6.7.17，单一端点会直接卡死。
 */
async function resolveViaDoh(host) {
  const found = new Set();
  const vias = [];
  let pending = DOH_ENDPOINTS.length;
  let firstAt = 0;
  let timer = null;
  let settle;
  const collected = new Promise((r) => { settle = r; });
  const maybeSettle = () => {
    if (pending === 0) return settle();
    if (firstAt && !timer) timer = setTimeout(settle, 1200);
  };

  for (const endpoint of DOH_ENDPOINTS) {
    fetch(`${endpoint}?name=${encodeURIComponent(host)}&type=A`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(6000),
    })
      .then(async (r) => {
        if (!r.ok) return;
        const j = await r.json();
        const hits = (j.Answer || []).filter((a) => a.type === 1 && /^\d+\.\d+\.\d+\.\d+$/.test(a.data)).map((a) => a.data);
        if (!hits.length) return;
        vias.push(endpoint.replace(/^https:\/\//, '').split('/')[0]);
        hits.forEach((ip) => found.add(ip));
        firstAt = Date.now();
      })
      .catch(() => { /* 该端点失败不影响其它 */ })
      .finally(() => { pending--; maybeSettle(); });
  }

  await collected;
  if (timer) clearTimeout(timer);

  const ips = [...found];
  if (!ips.length) return null;
  return { ips, via: [...new Set(vias)].join('+') || 'fallback' };
}

/**
 * 实测哪些 IP 真能跑通 GitHub 的 HTTPS。
 * 只看 TCP/TLS 握手不够 —— 有的 IP 能握手但一传数据就被 RST（git 报 HTTP2 framing）。
 * 发一个 HEAD 请求，拿到任意 HTTP 响应才算可用。全部失败时返回原列表。
 */
function verifyIps(host, ips, timeoutMs = 5000) {
  const probe = (ip) => new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (done) return; done = true; try { req.destroy(); } catch { /* ignore */ } resolve({ ip, ok }); };
    const req = https.request({
      host: ip, port: 443, path: '/', method: 'HEAD', servername: host,
      timeout: timeoutMs, rejectUnauthorized: false,
      headers: { 'user-agent': 'SakuraGit/1.0' },
    }, (res) => { res.resume(); finish(true); });
    req.on('timeout', () => finish(false));
    req.on('error', () => finish(false));
    req.end();
  });
  return Promise.all(ips.map(probe)).then((rows) => {
    const good = rows.filter((r) => r.ok).map((r) => r.ip);
    return good.length ? good : ips;
  });
}

/** 并行竞速连接候选 IP，返回第一个成功的 socket（其余全部销毁） */
function raceConnect(port, ips, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let finished = false;
    let pending = ips.length;
    const attempts = [];
    const finishOne = () => {
      if (finished) return;
      if (--pending > 0) return;
      finished = true;
      resolve({ socket: null, attempts });
    };
    for (const ip of ips) {
      const s = net.connect(port, ip);
      attempts.push(s);
      s.setTimeout(timeoutMs);
      s.once('connect', () => {
        if (finished) { try { s.destroy(); } catch { /* ignore */ } return; }
        finished = true;
        s.setTimeout(0);
        resolve({ socket: s, attempts });
      });
      s.once('timeout', () => { try { s.destroy(); } catch { /* ignore */ } finishOne(); });
      s.once('error', () => { try { s.destroy(); } catch { /* ignore */ } finishOne(); });
    }
  });
}

/** 起临时 CONNECT 隧道：hostname → 真实 IP，本地随机端口 */
export async function startTunnel(hosts = ['github.com', 'codeload.github.com', 'api.github.com', 'objects.githubusercontent.com']) {
  const map = new Map();
  const sources = {};
  for (const host of hosts) {
    const dns = await resolveViaDoh(host);
    const merged = new Set([...(dns?.ips || []), ...(FALLBACK_IPS[host] || [])]);
    const ips = await verifyIps(host, [...merged]);
    if (ips.length) { map.set(host, ips); sources[host] = dns?.via || 'fallback'; }
  }
  if (!map.size) throw new Error('所有 GitHub 域名都解析失败（DoH 与兜底 IP 均不可用）');

  const server = http.createServer((req, res) => {
    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('CONNECT-only tunnel.');
  });

  server.on('connect', async (req, clientSocket, head) => {
    const [host, portRaw] = String(req.url).split(':');
    const port = Number(portRaw) || 443;
    const candidates = map.get(host) || [];
    if (!candidates.length) { try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch { /* ignore */ } return; }

    const { socket: upstream, attempts } = await raceConnect(port, candidates);
    for (const s of attempts) if (s !== upstream) { try { s.destroy(); } catch { /* ignore */ } }
    if (!upstream) { try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch { /* ignore */ } return; }

    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head?.length) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
    // 任一端断开都要拆掉另一端，否则 git 会等 EOF 挂死
    upstream.once('close', () => { try { clientSocket.destroy(); } catch { /* ignore */ } });
    clientSocket.once('close', () => { try { upstream.destroy(); } catch { /* ignore */ } });
    upstream.once('error', () => { try { clientSocket.destroy(); } catch { /* ignore */ } });
    clientSocket.once('error', () => { try { upstream.destroy(); } catch { /* ignore */ } });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, port: server.address().port, map, sources };
}

/** 跑 git，实时回显输出，同时收集 stderr 用于错误分类 */
function git(args, { proxyPort } = {}) {
  const full = proxyPort
    ? ['-c', `http.proxy=http://127.0.0.1:${proxyPort}`, '-c', `https.proxy=http://127.0.0.1:${proxyPort}`, ...args]
    : args;
  return new Promise((resolve) => {
    const p = spawn('git', full, { stdio: ['inherit', 'pipe', 'pipe'] });
    let err = '';
    p.stdout.on('data', (d) => { process.stdout.write(d); });
    p.stderr.on('data', (d) => { err += d; process.stderr.write(d); });
    p.on('error', (e) => resolve({ code: 127, err: e.message }));
    p.on('exit', (code) => resolve({ code: code ?? 1, err }));
  });
}

function gitCapture(args) {
  return new Promise((resolve) => {
    const p = spawn('git', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => resolve({ code: 127, out, err: e.message }));
    p.on('exit', (code) => resolve({ code: code ?? 1, out, err }));
  });
}

async function doctor() {
  console.log('\n🩺 Sakura Git · 推送环境体检\n' + '─'.repeat(52));

  const inRepo = await gitCapture(['rev-parse', '--is-inside-work-tree']);
  if (inRepo.code !== 0) {
    console.log('仓库：      ✗ 当前目录不在任何 git 仓库里');
    console.log('            → 先 cd 到你的工程目录再跑');
    return 1;
  }
  const root = (await gitCapture(['rev-parse', '--show-toplevel'])).out.trim();
  const branch = (await gitCapture(['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
  const remote = (await gitCapture(['remote', 'get-url', 'origin'])).out.trim();
  console.log(`仓库：      ${root}`);
  console.log(`分支：      ${branch}`);
  console.log(`origin：    ${remote || '（未配置）'}`);

  // hosts
  const hits = findHostsHijack();
  if (!hits.length) {
    console.log('hosts：     ✓ 没有 GitHub 改写条目');
  } else {
    console.log('hosts：     ⚠️  发现 ' + hits.length + ' 条 GitHub 改写：');
    for (const h of hits.slice(0, 6)) console.log(`              ${h.ip.padEnd(15)} ${h.host}`);
    console.log('            → Watt 的 hosts 加速模式。加速器正常时代理转发可用；');
    console.log('              加速器退出后会变成死条目，git push 就报 Connection was reset。');
  }

  // DNS
  const { lookup } = await import('node:dns/promises');
  let localIp = '解析失败';
  const t0 = Date.now();
  try { localIp = (await lookup('github.com')).address; } catch { /* ignore */ }
  console.log(`本地 DNS：  github.com → ${localIp}（${Date.now() - t0}ms）`);

  const doh = await resolveViaDoh('github.com');
  console.log(`DoH：       ${doh ? '✓ ' + doh.ips[0] + '（' + doh.via + '）' : '✗ 全部不可用'}`);

  // 直连测试
  const t1 = Date.now();
  const ls = await gitCapture(['ls-remote', '--heads', 'origin']);
  if (ls.code === 0) {
    const n = ls.out.trim().split('\n').filter(Boolean).length;
    console.log(`直连 git：  ✓ 成功（${Date.now() - t1}ms，读到 ${n} 个分支）`);
  } else {
    console.log(`直连 git：  ✗ 失败（${Date.now() - t1}ms）`);
    const firstErr = (ls.err.split('\n').find((l) => l.trim()) || '').slice(0, 120);
    console.log('            ' + firstErr);
    const c = classifyGitError(ls.err);
    console.log('            → ' + c.hint);
    if (c.kind === 'network' || c.kind === 'dns') {
      console.log('              （HTTPS 远程，可用 `git push-safe` 自动兜底）');
    }
  }

  console.log('─'.repeat(52));
  if (ls.code === 0) {
    console.log('结论：✅ 当前可以直接 git push');
  } else {
    const c = classifyGitError(ls.err);
    if (c.kind === 'network' || c.kind === 'dns') console.log('结论：⚠️  网络问题 —— 用 `git push-safe`（自动兜底）');
    else console.log('结论：⚠️  ' + c.hint);
  }
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  const has = (k) => argv.includes('--' + k);
  const val = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

  if (has('doctor')) return doctor();

  const forceTunnel = has('tunnel');
  const dryRun = has('dry-run');
  const remote = val('remote', 'origin');
  const branch = val('branch', 'HEAD');
  const pushArgs = ['push', remote, branch];
  if (dryRun) pushArgs.push('--dry-run');
  if (has('tags')) pushArgs.push('--tags');

  // 必须在一个仓库里
  const inRepo = await gitCapture(['rev-parse', '--is-inside-work-tree']);
  if (inRepo.code !== 0) {
    console.error('❌ 当前目录不是 git 仓库。请先 cd 到工程目录。');
    return 2;
  }

  // 远程类型检查：HTTP 隧道只对 HTTPS 远程有效
  const remoteUrl = (await gitCapture(['remote', 'get-url', remote])).out.trim();
  if (remoteUrl && !isHttpsRemote(remoteUrl)) {
    const isSsh = isSshRemote(remoteUrl);
    console.error(`\n❌ 远程「${remote}」不是 HTTPS 地址：${remoteUrl}`);
    console.error(isSsh
      ? '   本工具使用的是 HTTP CONNECT 隧道，对 SSH 远程无效。\n   SSH 场景请改用 ssh.github.com:443（见 README 方案 2）。'
      : '   本工具只支持 https:// 开头的 GitHub 远程。');
    return 2;
  }

  const hits = findHostsHijack();
  const dead = findDeadLoopback(hits);
  if (dead.length) {
    console.log('⚠️  hosts 里有指向本机的 GitHub 条目（Watt hosts 加速模式的残留）：');
    for (const h of dead.slice(0, 4)) console.log(`   ${h.ip.padEnd(15)} ${h.host}`);
    console.log('   → 如果 Watt 没在运行，这些条目会让 git 连到 127.0.0.1 扑空。');
  }

  if (!forceTunnel) {
    console.log(`\n🚀 直连尝试：git ${pushArgs.join(' ')}\n`);
    const first = await git(pushArgs);
    if (first.code === 0) { console.log('\n✅ 推送完成（直连）。'); return 0; }

    // 失败后按 push 自己的报错分类；凭据/仓库不存在/本地状态问题，起隧道也没用
    const cls = classifyGitError(first.err);
    if (cls.kind !== 'network' && cls.kind !== 'dns') {
      console.error('\n❌ 推送失败，但不是网络问题：');
      console.error('   → ' + cls.hint);
      console.error('   （这种情况起隧道也没用，所以不做无意义重试）');
      return first.code || 1;
    }
    console.log('\n⚠️  网络类失败，自动降级到隧道重试…');
  } else {
    console.log('\n🔧 --tunnel：跳过直连。');
  }

  let tunnel;
  try {
    tunnel = await startTunnel();
  } catch (e) {
    console.error('❌ 隧道启动失败：' + e.message);
    console.error('   → 全网（含 DoH）都不通，请检查网络。');
    return 2;
  }

  console.log(`\n🌐 临时隧道 127.0.0.1:${tunnel.port}（仅本次推送，用完即关）`);
  for (const [h, ips] of tunnel.map) console.log(`   ${h.padEnd(30)} → ${ips[0]}`);

  console.log(`\n🚀 走隧道重试：git ${pushArgs.join(' ')}\n`);
  const second = await git(pushArgs, { proxyPort: tunnel.port });
  try { tunnel.server.close(); } catch { /* ignore */ }

  if (second.code === 0) {
    console.log('\n✅ 推送成功（已自动走隧道）。');
    console.log('   全程未改 hosts / 系统代理 / git 配置 —— Steam 加速想开就开。');
    return 0;
  }
  console.error('\n❌ 隧道重试仍失败。');
  console.error('   若报 403/401 是凭据问题（与加速器无关），检查 git credential 或 SSH key。');
  return second.code || 1;
}

// 仅作为命令运行时才执行；被 import 时只暴露函数，不产生副作用
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().then((c) => process.exit(c)).catch((e) => { console.error('❌ ' + e.message); process.exit(1); });
}
