// API v1 / command-code 1.96.2 对齐后的事实回归。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setup } from './helpers.mjs';

test('overview 的协议版本与宣称版本同步到 1.96.2', async () => {
  const s = await setup();
  try {
    const j = await (await s.proxy.get('/admin/api/overview')).json();
    assert.equal(j.drift.protocolVersion, '1.96.2');
    assert.equal(j.drift.clientVersion, '1.96.2');
  } finally { await s.close(); }
});

test('/v1/models 拉 provider 目录时带 view=client，且不带 Authorization / version 头', async () => {
  const hits = [];
  const s = await setup({
    env: { CC_USE_PROVIDER_MODELS: 'true' },
    onRequest(req, res) {
      if (!req.url.startsWith('/provider/v1/models')) return;
      hits.push({ url: req.url, headers: req.headers });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ catalogVersion: 'cv-1', data: [{ id: 'test/provider-model', name: 'Provider Model' }] }));
      return false;
    },
  });
  try {
    const r = await s.proxy.get('/v1/models', { headers: { Authorization: 'Bearer user_test' } });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.deepEqual(j.data.map(m => m.id), ['test/provider-model']);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].url, '/provider/v1/models?view=client');
    assert.equal(hits[0].headers.authorization, undefined);
    assert.equal(hits[0].headers['if-none-match'], undefined);
  } finally { await s.close(); }
});

test('/v1/models 带上 if-none-match 后 304 复用上次目录', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ccp-v1-models-'));
  const seenIfNone = [];
  let s;
  try {
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ modelRefreshIntervalMs: 0 }));
    s = await setup({ cwd: dir, env: { CC_USE_PROVIDER_MODELS: 'true' }, onRequest(req, res) {
      if (req.url !== '/provider/v1/models?view=client') return;
      seenIfNone.push(req.headers['if-none-match']);
      if (seenIfNone.length === 1) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ catalogVersion: 'cv-1', data: [{ id: 'test/one' }] }));
      } else {
        res.writeHead(304); res.end();
      }
      return false;
    } });
    const get = async () => (await (await s.proxy.get('/v1/models', { headers: { Authorization: 'Bearer user_test' } })).json()).data.map(m => m.id);
    assert.deepEqual(await get(), ['test/one']);
    assert.deepEqual(await get(), ['test/one']);
    assert.deepEqual(seenIfNone, [undefined, '"cv-1"']);
  } finally { if (s) await s.close(); rmSync(dir, { recursive: true, force: true }); }
});
