#!/usr/bin/env node
// 生成 GitHub Release 的 latest.json 静态更新清单。
//
// 客户端的更新检查优先取 releases/latest/download/latest.json(Release 资产,
// 不经过 api.github.com,不消耗 GitHub API 配额);取不到再回退到 REST API。
// 用法: node scripts/release-manifest.mjs <tag> <artifacts-dir> [notes-file]

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MANIFEST_NAME = 'latest.json';

export function buildLatestManifest({
  tag,
  artifactsDir,
  notes = '',
  repo = 'YimoLab/CFlow',
  publishedAt = new Date().toISOString(),
}) {
  if (!tag) throw new Error('usage: node scripts/release-manifest.mjs <tag> <artifacts-dir> [notes-file]');
  const version = String(tag).trim().replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`invalid tag: ${tag}`);

  const names = readdirSync(artifactsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== MANIFEST_NAME && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();

  const assets = names.map((name) => {
    const full = join(artifactsDir, name);
    const data = readFileSync(full);
    return {
      name,
      url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`,
      size: statSync(full).size,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  });

  return {
    schemaVersion: 1,
    version,
    publishedAt,
    releaseUrl: `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`,
    notes,
    assets,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag, artifactsDir = 'artifacts', notesFile] = process.argv.slice(2);
  const notes = notesFile ? readFileSync(notesFile, 'utf8') : '';
  process.stdout.write(`${JSON.stringify(buildLatestManifest({ tag, artifactsDir, notes }), null, 2)}\n`);
}
