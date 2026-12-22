// Docker/Web 更新的版本检查(纯函数,不发真实网络请求)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, createReleaseChecker, deploymentKind, parseVersion } from '../src/release-check.mjs';

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

test('release-check: parseVersion/compareVersions 语义', () => {
  assert.deepEqual(parseVersion('v0.1.10'), { major: 0, minor: 1, patch: 10, pre: '' });
  assert.equal(parseVersion('latest'), null);
  assert.equal(compareVersions('0.1.10', '0.1.9'), 1);
  assert.equal(compareVersions('v0.1.9', '0.1.9'), 0);
  assert.equal(compareVersions('0.1.9-beta.1', '0.1.9'), -1);
  assert.equal(compareVersions('bad', '0.1.9'), null);
});

test('release-check: 有新版本 → hasUpdate;同版本 → 已是最新;缓存与 force 生效', async () => {
  let calls = 0;
  const checker = createReleaseChecker({
    currentVersion: '0.1.9',
    now: () => 1000,
    fetchImpl: async () => { calls++; return ok({ tag_name: 'v0.1.10', html_url: 'https://github.com/YimoLab/CFlow/releases/tag/v0.1.10', body: 'notes', published_at: '2026-12-22T00:00:00Z' }); },
  });
  const r = await checker.check();
  assert.equal(r.hasUpdate, true);
  assert.equal(r.latestVersion, '0.1.10');
  assert.equal(r.notes, 'notes');
  assert.equal(r.error, null);
  await checker.check();
  assert.equal(calls, 1, '成功结果走缓存');
  await checker.check(true);
  assert.equal(calls, 2, 'force 绕过缓存');

  const same = createReleaseChecker({ currentVersion: '0.1.10', fetchImpl: async () => ok({ tag_name: 'v0.1.10' }) });
  const s = await same.check();
  assert.equal(s.hasUpdate, false);
  assert.equal(s.error, null);
});

test('release-check: 403 限流给可读提示;失败缓存 1 分钟后可重试', async () => {
  let now = 1000; let calls = 0;
  const checker = createReleaseChecker({
    currentVersion: '0.1.9', now: () => now,
    fetchImpl: async () => { calls++; return { ok: false, status: 403 }; },
  });
  const r = await checker.check();
  assert.match(r.error, /访问受限/);
  assert.equal(r.hasUpdate, false);
  await checker.check();
  assert.equal(calls, 1);
  now += 61_000;
  await checker.check();
  assert.equal(calls, 2, '错误缓存过期后可重试');
});

test('release-check: 网络异常/格式异常转成 error 而不抛出', async () => {
  const c1 = createReleaseChecker({ currentVersion: '0.1.9', fetchImpl: async () => { throw new Error('boom'); } });
  assert.match((await c1.check()).error, /boom/);
  const c2 = createReleaseChecker({ currentVersion: '0.1.9', fetchImpl: async () => ok({ tag_name: 'not-a-version' }) });
  assert.match((await c2.check()).error, /版本号格式异常/);
});

test('release-check: deploymentKind 认 CCP_DEPLOYMENT=docker', () => {
  const old = process.env.CCP_DEPLOYMENT;
  try {
    process.env.CCP_DEPLOYMENT = 'docker';
    assert.equal(deploymentKind(), 'docker');
    delete process.env.CCP_DEPLOYMENT;
    assert.ok(['node', 'docker'].includes(deploymentKind()));
  } finally {
    if (old === undefined) delete process.env.CCP_DEPLOYMENT; else process.env.CCP_DEPLOYMENT = old;
  }
});
