// 发布附带 latest.json 静态更新清单:各平台的更新检查都先读它,不再受 GitHub API 限流。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLatestManifest } from '../scripts/release-manifest.mjs';

test('release-manifest: 生成 version/notes/publishedAt 与资产 url/size/sha256', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cflow-release-manifest-'));
  try {
    writeFileSync(join(dir, 'CFlow-Update-0.2.15-x64.zip'), 'zip-bytes');
    writeFileSync(join(dir, 'CFlow-Setup-0.2.15-x64.exe'), 'exe');
    writeFileSync(join(dir, 'latest.json'), '{}'); // 生成时可能已存在,不能算作资产

    const m = buildLatestManifest({
      tag: 'v0.2.15', artifactsDir: dir, notes: '更新说明\n', repo: 'YimoLab/CFlow', publishedAt: '2026-12-25T00:00:00.000Z',
    });
    assert.equal(m.schemaVersion, 1);
    assert.equal(m.version, '0.2.15');
    assert.equal(m.publishedAt, '2026-12-25T00:00:00.000Z');
    assert.equal(m.notes, '更新说明\n');
    assert.equal(m.releaseUrl, 'https://github.com/YimoLab/CFlow/releases/tag/v0.2.15');
    assert.equal(m.assets.length, 2);
    const zip = m.assets.find(a => a.name === 'CFlow-Update-0.2.15-x64.zip');
    assert.equal(zip.size, 9);
    assert.equal(zip.sha256, createHash('sha256').update('zip-bytes').digest('hex'));
    assert.equal(zip.url, 'https://github.com/YimoLab/CFlow/releases/download/v0.2.15/CFlow-Update-0.2.15-x64.zip');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
