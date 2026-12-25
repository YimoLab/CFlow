// 桌面版更新器纯函数单测(issue #11):版本比较 / 资产挑选 / digest 解析。
// updater.cjs 顶层不依赖 electron,直接以 CJS 加载。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require_ = createRequire(import.meta.url);
const { compareVersions, parseVersion, pickAsset, digestToHex, createUpdater, RELEASE_REPO, LATEST_MANIFEST, releaseFromManifest, buildStartProcessScript } = require_('../desktop/updater.cjs');

test('parseVersion:接受/拒绝的标签形态', () => {
  assert.deepEqual(parseVersion('v0.2.14'), { major: 0, minor: 2, patch: 14, pre: '' });
  assert.deepEqual(parseVersion('0.3.0-beta.1'), { major: 0, minor: 3, patch: 0, pre: 'beta.1' });
  assert.equal(parseVersion('latest'), null);
  assert.equal(parseVersion('v0.2'), null);
  assert.equal(parseVersion(''), null);
  assert.equal(parseVersion(null), null);
});

test('compareVersions:主版本/预发布语义', () => {
  assert.equal(compareVersions('v0.2.15', '0.2.14'), 1);
  assert.equal(compareVersions('0.2.14', 'v0.2.14'), 0);
  assert.equal(compareVersions('0.2.9', '0.2.10'), -1);
  assert.equal(compareVersions('1.0.0', '0.99.99'), 1);
  // 预发布 < 正式版;预发布段数字比较按数值
  assert.equal(compareVersions('0.3.0', '0.3.0-rc.1'), 1);
  assert.equal(compareVersions('0.3.0-rc.2', '0.3.0-rc.10'), -1);
  // 解析失败(上游换了命名)按「有新版」处理,宁可提示不可漏报
  assert.equal(compareVersions('weird-tag', '0.2.14'), 1);
});

const RELEASE = {
  tag_name: 'v0.2.15',
  html_url: 'https://github.com/YimoLab/CFlow/releases/tag/v0.2.15',
  body: '修复若干问题',
  assets: [
    { name: 'CFlow-Portable-0.2.15-x64.exe', size: 94_000_000, digest: 'sha256:' + 'a'.repeat(64) },
    { name: 'CFlow-Setup-0.2.15-x64.exe', size: 90_000_000, digest: 'sha256:' + 'b'.repeat(64) },
    { name: 'CFlow-Setup-0.2.15-arm64.exe', size: 88_000_000, digest: '' },
    { name: 'CFlow-Update-0.2.15-x64.zip', size: 92_000_000, digest: 'sha256:' + 'c'.repeat(64) },
    { name: 'CFlow-0.2.15-arm64-mac.zip', size: 100_000_000, digest: 'sha256:' + 'd'.repeat(64) },
    { name: 'CFlow-0.2.15-mac.zip', size: 101_000_000, digest: 'sha256:' + 'e'.repeat(64) },
  ],
};
const assetNamed = (r, name) => r.assets.find(a => a.name === name);

test('pickAsset:windows 按安装形态选包(便携=Update zip / NSIS=Setup exe)', () => {
  // 便携形态(默认):只认 Update zip —— Setup exe 会写注册表/快捷方式,破坏免安装属性
  const portable = pickAsset(RELEASE, 'win32', 'x64', 'CFlow', 'portable');
  assert.equal(portable.kind, 'update-zip');
  assert.equal(portable.name, 'CFlow-Update-0.2.15-x64.zip');
  assert.equal(portable.digest, 'c'.repeat(64));
  // NSIS 形态:首选 Setup exe
  const nsis = pickAsset(RELEASE, 'win32', 'x64', 'CFlow', 'nsis');
  assert.equal(nsis.kind, 'nsis-setup');
  assert.equal(nsis.name, 'CFlow-Setup-0.2.15-x64.exe');
  assert.equal(nsis.digest, 'b'.repeat(64));
});

test('pickAsset:windows arm64 不串到 x64 资产', () => {
  const portable = pickAsset(RELEASE, 'win32', 'arm64', 'CFlow', 'portable');
  assert.equal(portable, null); // 该 release 没打 arm64 的 Update zip
  const nsis = pickAsset(RELEASE, 'win32', 'arm64', 'CFlow', 'nsis');
  assert.equal(nsis.name, 'CFlow-Setup-0.2.15-arm64.exe');
  assert.equal(nsis.digest, ''); // 无 digest → 下载时跳过校验并提示
});

test('pickAsset:mac 按架构选 -mac.zip(x64 无架构后缀,arm64 有)', () => {
  assert.equal(pickAsset(RELEASE, 'darwin', 'arm64', 'CFlow').name, 'CFlow-0.2.15-arm64-mac.zip');
  assert.equal(pickAsset(RELEASE, 'darwin', 'x64', 'CFlow').name, 'CFlow-0.2.15-mac.zip');
  // arm64 机器绝不能配到无后缀的 x64 包
  const x64Only = { assets: [assetNamed(RELEASE, 'CFlow-0.2.15-mac.zip')] };
  assert.equal(pickAsset(x64Only, 'darwin', 'arm64', 'CFlow'), null);
});

test('pickAsset:缺资产/空 release/其它平台返回 null', () => {
  assert.equal(pickAsset({ assets: [] }, 'win32', 'x64', 'CFlow'), null);
  assert.equal(pickAsset(null, 'win32', 'x64', 'CFlow'), null);
  assert.equal(pickAsset(RELEASE, 'linux', 'x64', 'CFlow'), null);
  // 早期 release(如 v0.2.14)只有 Portable/Setup exe,没有 Update zip:
  // 便携形态选不出包(界面引导去发布页);NSIS 形态仍可用 Setup
  const oldStyle = { assets: [assetNamed(RELEASE, 'CFlow-Portable-0.2.15-x64.exe')] };
  assert.equal(pickAsset(oldStyle, 'win32', 'x64', 'CFlow', 'portable'), null);
  const oldNsis = pickAsset(oldStyle, 'win32', 'x64', 'CFlow', 'nsis');
  assert.equal(oldNsis, null); // 只有 Portable exe,Setup 缺席且无 zip 兜底
});

test('digestToHex:sha256 前缀剥离与非法输入', () => {
  assert.equal(digestToHex('sha256:' + 'a'.repeat(64)), 'a'.repeat(64));
  assert.equal(digestToHex('A'.repeat(64)), 'a'.repeat(64));
  assert.equal(digestToHex('sha256:short'), '');
  assert.equal(digestToHex(''), '');
  assert.equal(digestToHex(undefined), '');
});

test('buildStartProcessScript:带空格路径加引号并转义单引号(Windows 助手启动)', () => {
  const s = buildStartProcessScript('powershell.exe', ['-File', 'C:\\a b\\x.ps1', "a'b"]);
  assert.match(s, /ConvertFrom-Json/);
  assert.ok(s.includes('C:\\\\a b\\\\x.ps1'));
  assert.ok(s.includes("a''b"));
  assert.ok(s.includes('Start-Process -FilePath $f -ArgumentList $q -WindowStyle Hidden'));
  assert.ok(!s.includes("a'b"));
});

test('releaseFromManifest: latest.json 转成 Release 同形对象并保留 sha256', () => {
  const rel = releaseFromManifest(manifestFromRelease(releaseJson('0.2.15')));
  assert.equal(rel.tag_name, 'v0.2.15');
  assert.equal(rel.body, '修复若干问题');
  assert.equal(rel.assets[0].browser_download_url, 'https://example.com/' + rel.assets[0].name);
  assert.equal(rel.assets[0].digest, 'f'.repeat(64));
  assert.equal(releaseFromManifest({ version: 'bad' }), null);
});

test('状态机:检查更新优先读 latest.json,成功时不再请求 GitHub API', { skip: process.platform === 'linux' }, async () => {
  const rel = releaseJson('0.2.15');
  const urls = [];
  const h = stubUpdater({
    fetchImpl: async url => {
      urls.push(String(url));
      if (String(url) === LATEST_MANIFEST) return manifestResponse(rel);
      throw new Error('不应回退 GitHub API');
    },
  });
  try {
    const s = await h.upd.check(true);
    assert.equal(s.status, 'available');
    assert.equal(s.latestVersion, '0.2.15');
    assert.equal(s.notes, '修复若干问题');
    assert.deepEqual(urls, [LATEST_MANIFEST]);
  } finally { h.restore(); }
});

test('状态机:latest.json 缺失时回退 GitHub API', { skip: process.platform === 'linux' }, async () => {
  const rel = releaseJson('0.2.15');
  const urls = [];
  const h = stubUpdater({
    fetchImpl: async url => {
      urls.push(String(url));
      if (String(url) === LATEST_MANIFEST) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } });
    },
  });
  try {
    const s = await h.upd.check(true);
    assert.equal(s.status, 'available');
    assert.equal(urls.length, 2);
    assert.equal(urls[0], LATEST_MANIFEST);
    assert.match(urls[1], /api\.github\.com/);
  } finally { h.restore(); }
});

// ── 状态机集成(createUpdater + 桩 fetch/app)─────────────────
// 覆盖两类真实回归:① ready 状态被周期轮询推翻导致整包重下;
// ② 下载失败后状态机卡死/错误不回显。
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

const PN = 'CFlow';
const pnDot = PN.replace(/ /g, '.');

function makeReleaseAssets(version) {
  // 覆盖测试机平台:win(win32)与 mac(darwin)按 process.arch 生成
  const arch = process.arch;
  const list = [
    { name: `${pnDot}-Setup-${version}-${arch}.exe` },
    { name: `${pnDot}-Update-${version}-${arch}.zip` },
    { name: arch === 'x64' ? `${pnDot}-${version}-mac.zip` : `${pnDot}-${version}-${arch}-mac.zip` },
  ];
  return list;
}

function stubUpdater({ version = '0.2.14', latest = '0.2.15', fetchImpl, onUpdateAvailable, spawnDetached, quitApp } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'ccp-upd-test-'));
  const realFetch = globalThis.fetch;
  if (fetchImpl) globalThis.fetch = fetchImpl;
  const states = [];
  const upd = createUpdater({
    app: { getVersion: () => version, isPackaged: true, getPath: () => tmp },
    notify: s => states.push(s.status),
    onUpdateAvailable,
    spawnDetached: spawnDetached ?? (() => {}),
    quitApp: quitApp ?? (() => {}),
  });
  return {
    upd, states, tmp,
    restore() { if (fetchImpl) globalThis.fetch = realFetch; rmSync(tmp, { recursive: true, force: true }); },
  };
}

const releaseJson = latest => ({
  tag_name: `v${latest}`,
  html_url: 'https://github.com/YimoLab/CFlow/releases/tag/v' + latest,
  body: '修复若干问题',
  assets: makeReleaseAssets(latest).map(a => ({ ...a, size: 4096, browser_download_url: 'https://example.com/' + a.name, digest: 'sha256:' + 'f'.repeat(64) })),
});

const manifestFromRelease = rel => ({
  schemaVersion: 1,
  version: rel.tag_name.replace(/^v/, ''),
  publishedAt: '2026-01-01T00:00:00Z',
  releaseUrl: rel.html_url,
  notes: rel.body,
  assets: rel.assets.map(a => ({
    name: a.name,
    url: a.browser_download_url,
    size: a.size,
    sha256: String(a.digest || '').replace(/^sha256:/, ''),
  })),
});
const manifestResponse = rel => new Response(JSON.stringify(manifestFromRelease(rel)), { headers: { 'content-type': 'application/json' } });

test('状态机:自动检查失败 → 静默保持原状态,不写 error(验收:断网/限流静默跳过)', async () => {
  let calls = 0;
  const h = stubUpdater({ fetchImpl: async () => { calls++; throw new Error('rate limited'); } });
  try {
    const s1 = await h.upd.check(false);
    assert.equal(calls, 2, '先试 latest.json 再回退 GitHub API');
    assert.equal(s1.status, 'idle');
    assert.equal(s1.error, null);
  } finally { h.restore(); }
});

test('状态机:手动检查失败 → error 回显给界面(不弹系统对话框)', async () => {
  const h = stubUpdater({ fetchImpl: async () => { throw new Error('boom'); } });
  try {
    const s1 = await h.upd.check(true);
    assert.equal(s1.status, 'idle');
    assert.match(s1.error, /检查更新失败/);
  } finally { h.restore(); }
});

test('状态机:手动检查无新版 → uptodate,不报错', async () => {
  const rel = releaseJson('0.1.8');
  const h = stubUpdater({ version: '0.1.8', fetchImpl: async () => new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } }) });
  try {
    const s1 = await h.upd.check(true);
    assert.equal(s1.status, 'uptodate');
    assert.equal(s1.latestVersion, '0.1.8');
    assert.equal(s1.error, null);
  } finally { h.restore(); }
});

test('状态机:手动检查遇 GitHub API 限流 → 给出可理解的限流提示', async () => {
  const h = stubUpdater({
    fetchImpl: async () => new Response(
      JSON.stringify({ message: 'API rate limit exceeded for 31.59.133.184.' }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    ),
  });
  try {
    const s1 = await h.upd.check(true);
    assert.equal(s1.status, 'idle');
    assert.match(s1.error, /检查更新失败:GitHub API 限流/);
  } finally { h.restore(); }
});

test('状态机:发现新版 → available 且选中本机资产;回调用于托盘气泡', { skip: process.platform === 'linux' }, async () => {
  let seen = null;
  const rel = releaseJson('0.2.15');
  const h = stubUpdater({ fetchImpl: async url => new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } }), onUpdateAvailable: v => { seen = v; } });
  try {
    const s1 = await h.upd.check(false);
    assert.equal(s1.status, 'available');
    assert.equal(s1.latestVersion, '0.2.15');
    assert.ok(s1.asset && s1.asset.name.includes('0.2.15'));
    assert.equal(seen, '0.2.15');
  } finally { h.restore(); }
});

test('状态机:下载 → sha256 校验通过 → ready;同版本重复检查不推翻 ready', { skip: process.platform === 'linux' }, async () => {
  const rel = releaseJson('0.2.15');
  const payload = new Uint8Array(2048); // sha256 与资产 digest 对不上 → 先生成对的
  const hex = createHash('sha256').update(payload).digest('hex');
  for (const a of rel.assets) a.digest = `sha256:${hex}`;
  const apiBody = JSON.stringify(rel);
  const dlBody = new Response(payload, { headers: { 'content-length': String(payload.length) } });
  let dlUsed = false;
  const h = stubUpdater({
    fetchImpl: async url => {
      if (String(url) === LATEST_MANIFEST) return manifestResponse(rel);
      if (String(url).includes('api.github.com')) return new Response(apiBody, { headers: { 'content-type': 'application/json' } });
      dlUsed = true; return dlBody;
    },
  });
  try {
    await h.upd.check(true);
    const s2 = await h.upd.download();
    assert.equal(s2.status, 'ready');
    assert.equal(s2.progress, 1);
    assert.ok(dlUsed);
    // 周期轮询命中同一 release:ready 不得被推翻(否则用户要重下整个包)
    const s3 = await h.upd.check(false);
    assert.equal(s3.status, 'ready');
  } finally { h.restore(); }
});

test('状态机:下载网络失败 → 回到 available 并回显错误,不卡在 downloading', { skip: process.platform === 'linux' }, async () => {
  const rel = releaseJson('0.2.15');
  const h = stubUpdater({
    fetchImpl: async url => {
      if (String(url).includes('api.github.com')) return new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } });
      throw new Error('ETIMEDOUT');
    },
  });
  try {
    await h.upd.check(true);
    const s2 = await h.upd.download();
    assert.equal(s2.status, 'available');
    assert.match(s2.error, /下载失败/);
  } finally { h.restore(); }
});

test('状态机:下载内容与 digest 不符 → 拒绝 ready', { skip: process.platform === 'linux' }, async () => {
  const rel = releaseJson('0.2.15');
  const payload = new Uint8Array(1024);
  const hex = createHash('sha256').update(payload).digest('hex');
  for (const a of rel.assets) a.digest = `sha256:${'0'.repeat(64)}`; // 恒错
  void hex;
  const h = stubUpdater({
    fetchImpl: async url => {
      if (String(url).includes('api.github.com')) return new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } });
      return new Response(payload, { headers: { 'content-length': String(payload.length) } });
    },
  });
  try {
    await h.upd.check(true);
    const s2 = await h.upd.download();
    assert.equal(s2.status, 'available');
    assert.match(s2.error, /sha256 校验失败/);
  } finally { h.restore(); }
});

test('更新源:指向当前仓库而不是旧 upstream', () => {
  assert.equal(RELEASE_REPO, 'YimoLab/CFlow');
});

test('自动更新:默认关闭；开启后 check → 自动下载 → sha256 校验 → apply → quit', { skip: process.platform !== 'win32' }, async () => {
  const rel = releaseJson('0.2.15');
  const payload = new Uint8Array(2048).fill(7);
  const hex = createHash('sha256').update(payload).digest('hex');
  for (const a of rel.assets) a.digest = `sha256:${hex}`;
  let downloads = 0, spawned = 0, quits = 0;
  const h = stubUpdater({
    fetchImpl: async url => {
      if (String(url) === LATEST_MANIFEST) return manifestResponse(rel);
      if (String(url).includes('api.github.com')) return new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } });
      downloads++;
      return new Response(payload, { headers: { 'content-length': String(payload.length) } });
    },
    spawnDetached: () => { spawned++; },
    quitApp: () => { quits++; },
  });
  try {
    assert.equal(h.upd.state.autoUpdate, false); // 默认不能静默重启
    await h.upd.check(true);
    assert.equal(h.upd.state.status, 'available');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(downloads, 0); // 未开启时只提示，不自动下载
    const s = h.upd.setAutoUpdate(true);
    assert.equal(s.autoUpdate, true);
    for (let i = 0; i < 200 && h.upd.state.status !== 'applying'; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(h.upd.state.status, 'applying');
    assert.equal(downloads, 1);
    assert.equal(spawned, 1);
    assert.equal(quits, 1);
    assert.deepEqual(JSON.parse(readFileSync(join(h.tmp, 'update', 'auto-update.json'), 'utf-8')), { enabled: true });
  } finally { h.restore(); }
});

test('自动更新:没有 sha256 digest 的资产不自动安装', { skip: process.platform !== 'win32' }, async () => {
  const rel = releaseJson('0.2.15');
  for (const a of rel.assets) a.digest = '';
  let downloads = 0, quits = 0;
  const h = stubUpdater({
    fetchImpl: async url => {
      if (String(url) === LATEST_MANIFEST) return manifestResponse(rel);
      if (String(url).includes('api.github.com')) return new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } });
      downloads++;
      return new Response(new Uint8Array(8));
    },
    quitApp: () => { quits++; },
  });
  try {
    await h.upd.check(true);
    h.upd.setAutoUpdate(true);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(downloads, 0);
    assert.equal(quits, 0);
    assert.equal(h.upd.state.status, 'available');
  } finally { h.restore(); }
});

test('状态机:手动检查标记 manualCheck,自动检查清掉它(设置页不弹全局弹窗)', async () => {
  const rel = releaseJson('0.2.15');
  const h = stubUpdater({ fetchImpl: async () => new Response(JSON.stringify(rel), { headers: { 'content-type': 'application/json' } }) });
  try {
    assert.equal(h.upd.state.manualCheck, false);
    const s1 = await h.upd.check(true);
    assert.equal(s1.status, 'available');
    assert.equal(s1.manualCheck, true);
    const s2 = await h.upd.check(false);
    assert.equal(s2.manualCheck, false);
  } finally { h.restore(); }
});
