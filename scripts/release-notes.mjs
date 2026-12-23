#!/usr/bin/env node
// 生成 GitHub Release 正文。
//
// 仓库的提交流程是直接 push 到 main，没有 PR；gh release create 的
// --generate-notes 只会收集经 PR 合并的条目，正文因此只剩一行
// Full Changelog 链接。这里改用上一个版本 tag 到当前 tag 的 commit 标题。

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function buildReleaseNotes(tag, { cwd = process.cwd(), repo = process.env.GITHUB_REPOSITORY || 'YimoLab/CFlow' } = {}) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

  if (!tag) throw new Error('usage: node scripts/release-notes.mjs <tag>');
  git('rev-parse', '--verify', '--quiet', `refs/tags/${tag}`);

  let previous = '';
  try {
    previous = git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`);
  } catch {
    // 第一个 tag：没有更早的版本可供比较。
  }

  const range = previous ? `${previous}..${tag}` : tag;
  const subjects = git('log', '--no-merges', '--format=%s', range)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^chore\(release\):/i.test(line));

  const lines = ['## 更新内容', ''];
  if (subjects.length) lines.push(...subjects.map((subject) => `- ${subject}`));
  else lines.push('- 常规维护与修复');
  lines.push('');
  lines.push(
    previous
      ? `**Full Changelog**: https://github.com/${repo}/compare/${previous}...${tag}`
      : `**Full Changelog**: https://github.com/${repo}/releases/tag/${tag}`,
  );
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(buildReleaseNotes(process.argv[2]));
}
