// 测试工程清理：扫描规则 / 保护名单 / 备份恢复 / EDA 记录清理
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  scanTestProjects, backupToTrash, removeProjects, restoreFromTrash,
  cleanEdaRecentRecords, guessEdaDbPath, DEFAULT_TEST_PATTERNS,
} from '../src/core/project-cleanup.js';

function tmpDir(tag) {
  return path.join(os.tmpdir(), `sk-cleanup-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
}

/** 造一个假工程目录 */
function makeProject(root, name, { kind = 'folder', parts = 1 } = {}) {
  if (kind === 'folder') {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'sch', 'Schematic1'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.eprj3'), JSON.stringify({ name, format: 'folder', boards: [], pcb_count: 1 }));
    fs.writeFileSync(path.join(dir, 'sch', 'Schematic1', 'P1.esch2'), '{"type":"DOCHEAD"}||{"docType":"SCH_PAGE"}|\n'.repeat(parts));
    fs.writeFileSync(path.join(dir, 'pcb', 'PCB1.epcb2'), '{"type":"DOCHEAD"}||{"docType":"PCB"}|\n'.repeat(parts));
    return dir;
  }
  const file = path.join(root, name + '.eprj');
  fs.writeFileSync(file, 'SQLite format 3\0' + 'x'.repeat(100));
  return file;
}

test('扫描：只命中测试命名，真实工程与保护名单不动', () => {
  const root = tmpDir('scan');
  fs.mkdirSync(root, { recursive: true });
  makeProject(root, 'sakura-auto-abcd');
  makeProject(root, '电小樱实测板-2');
  makeProject(root, '最小验证-xxxx');
  makeProject(root, 'T-A');
  makeProject(root, '51核心板.eprj'.replace('.eprj', ''), { kind: 'file' });
  makeProject(root, 'GD32H757');
  makeProject(root, 'sakura-auto-zzzz');      // 也是测试命名

  const r = scanTestProjects(root);
  assert.equal(r.ok, true);
  const names = r.candidates.map((c) => c.name).sort();
  assert.deepEqual(names, ['sakura-auto-abcd', 'sakura-auto-zzzz', 'T-A', '最小验证-xxxx', '电小樱实测板-2'].sort());
  assert.ok(r.totalBytes > 0);
  // 真实工程不在候选里
  assert.ok(!names.includes('51核心板'));
  assert.ok(!names.includes('GD32H757'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('扫描：保护关键词命中则跳过', () => {
  const root = tmpDir('protect');
  fs.mkdirSync(root, { recursive: true });
  makeProject(root, 'sakura-auto-abcd');
  const r = scanTestProjects(root, { protect: ['sakura-auto'] });
  assert.equal(r.candidates.length, 0);
  assert.ok(r.skipped.some((s) => s.reason === '保护名单'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('扫描：非工程目录 / 无关文件被跳过', () => {
  const root = tmpDir('skip');
  fs.mkdirSync(path.join(root, 'T-A'), { recursive: true }); // 空目录，不是工程
  fs.writeFileSync(path.join(root, 'T-B.txt'), 'not a project');
  const r = scanTestProjects(root);
  assert.equal(r.candidates.length, 0);
  assert.ok(r.skipped.length >= 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test('备份 → 删除 → 恢复：完整往返', () => {
  const root = tmpDir('roundtrip');
  const trash = tmpDir('trash');
  fs.mkdirSync(root, { recursive: true });
  makeProject(root, 'sk-real-test');
  const scan = scanTestProjects(root);
  assert.equal(scan.candidates.length, 1);

  const backup = backupToTrash(scan.candidates, trash);
  assert.equal(backup.failed.length, 0);
  assert.equal(backup.done.length, 1);
  assert.ok(fs.existsSync(backup.done[0].backup));

  const del = removeProjects(scan.candidates);
  assert.equal(del.deleted.length, 1);
  assert.equal(del.failed.length, 0);
  assert.ok(!fs.existsSync(path.join(root, 'sk-real-test')));

  const restore = restoreFromTrash('sk-real-test', trash, root);
  assert.equal(restore.ok, true);
  assert.ok(fs.existsSync(path.join(root, 'sk-real-test', 'sk-real-test.eprj3')));
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(trash, { recursive: true, force: true });
});

test('恢复：目标已存在时拒绝覆盖', () => {
  const root = tmpDir('conflict');
  const trash = tmpDir('trash2');
  fs.mkdirSync(root, { recursive: true });
  makeProject(root, 'T-B');
  const scan = scanTestProjects(root);
  backupToTrash(scan.candidates, trash);
  const r = restoreFromTrash('T-B', trash, root);
  assert.equal(r.ok, false);
  assert.match(r.error, /已存在/);
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(trash, { recursive: true, force: true });
});

test('EDA 记录清理：删除失效条目，保留有效条目', async () => {
  const root = tmpDir('eda');
  fs.mkdirSync(path.join(root, 'database'), { recursive: true });
  const dbPath = path.join(root, 'database', 'web.db');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE db_paths (path TEXT, name TEXT, version TEXT, system INTEGER, type INTEGER, last_open_time INTEGER)');
  const alive = path.join(root, 'keep.eprj');
  fs.writeFileSync(alive, 'x');
  db.prepare('INSERT INTO db_paths (path,name) VALUES (?,?)').run(alive, 'keep');
  db.prepare('INSERT INTO db_paths (path,name) VALUES (?,?)').run(path.join(root, 'gone.eprj'), 'gone');
  db.close();

  assert.equal(guessEdaDbPath(path.join(root, 'projects')), dbPath.replace(/\\/g, '/'));
  const r = await cleanEdaRecentRecords(dbPath, {});
  assert.equal(r.ok, true);
  assert.equal(r.removed, 1);
  assert.equal(r.remaining, 1);
  assert.ok(fs.existsSync(dbPath + '.bak-cleanup'));

  const db2 = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db2.prepare('SELECT name FROM db_paths').all();
  assert.deepEqual(rows.map((x) => x.name), ['keep']);
  db2.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('默认规则覆盖已知测试命名', () => {
  const samples = ['sakura-auto-4nbx', '最小验证-52vf', '电小樱实测板', '电小樱实测板-okxh', '电小樱探测2', 'T-A', 'sk-real-test'];
  for (const s of samples) {
    assert.ok(DEFAULT_TEST_PATTERNS.some((p) => new RegExp(p).test(s)), s);
  }
  assert.ok(!DEFAULT_TEST_PATTERNS.some((p) => new RegExp(p).test('51核心板')));
  assert.ok(!DEFAULT_TEST_PATTERNS.some((p) => new RegExp(p).test('GD32H757')));
});
