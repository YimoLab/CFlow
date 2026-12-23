// GitHub Release 正文生成：直接 push 的仓库也要列出「更新了啥」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildReleaseNotes } from '../scripts/release-notes.mjs';

test('release-notes: 从上一个 tag 到当前 tag 的 commit 标题生成更新内容', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cflow-release-notes-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    writeFileSync(join(dir, 'a.txt'), '1');
    git('add', 'a.txt');
    git('commit', '-q', '-m', 'init');
    git('tag', 'v1.0.0');
    writeFileSync(join(dir, 'a.txt'), '2');
    git('commit', '-q', '-am', 'fix(web): 修复更新弹窗不显示');
    git('commit', '-q', '--allow-empty', '-m', 'chore(release): v1.0.1');
    git('tag', '-a', 'v1.0.1', '-m', 'v1.0.1');

    const notes = buildReleaseNotes('v1.0.1', { cwd: dir, repo: 'YimoLab/CFlow' });
    assert.match(notes, /^## 更新内容\n\n- fix\(web\): 修复更新弹窗不显示\n/);
    assert.doesNotMatch(notes, /chore\(release\)/);
    assert.match(notes, /https:\/\/github\.com\/YimoLab\/CFlow\/compare\/v1\.0\.0\.\.\.v1\.0\.1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
