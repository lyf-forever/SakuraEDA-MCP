#!/usr/bin/env node
// 快速查询官方 API 索引：node tools/q.mjs Class.method [Class.method ...]
// 例：node tools/q.mjs SCH_PrimitiveComponent.create PCB_Document.startAutoRouting
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const idx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'api-index.json'), 'utf8'));
const maxLen = Number(process.env.Q_MAX || 1400);
for (const q of process.argv.slice(2)) {
  const [cls, method] = q.split('.');
  const c = idx.classes[cls] || idx.interfaces[cls] || idx.enums[cls];
  if (!c) { console.log(`✗ ${cls} 不存在`); continue; }
  if (!method) {
    if (c.kind === 'enum') { console.log(`# enum ${cls}: ${Object.entries(c.values).map(([k, v]) => `${k}=${v.value}`).join(', ')}`); continue; }
    console.log(`# ${cls} (${c.kind}) ${c.summary || ''}\n  methods: ${Object.keys(c.methods || {}).join(', ')}\n  props: ${Object.keys(c.properties || {}).join(', ')}`);
    continue;
  }
  const m = c.methods?.[method];
  if (!m) { console.log(`✗ ${q} 不存在；可用: ${Object.keys(c.methods || {}).join(', ')}`); continue; }
  console.log(`\n## ${q}${m.since ? `  [${m.since}]` : ''}${m.tags.length ? `  @${m.tags.join(' @')}` : ''}`);
  console.log(`${m.signature}`);
  if (m.summary) console.log(`摘要: ${m.summary}`);
  if (m.remarks) console.log(`备注: ${m.remarks.slice(0, maxLen)}${m.remarks.length > maxLen ? ' …' : ''}`);
  if (m.params.length) console.log(`参数: ${m.params.map((p) => `${p.name}=${p.desc}`).join(' | ')}`);
  if (m.returns) console.log(`返回: ${m.returns}`);
  if (m.example) console.log(`示例:\n${m.example.slice(0, maxLen)}${m.example.length > maxLen ? '\n…' : ''}`);
}
