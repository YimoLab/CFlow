// 上游 HTTP(S) 代理：CC 上游请求走 CONNECT 隧道，本地/健康检查不走；支持认证与日志脱敏。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { setup, startProxy, closeServer } from './helpers.mjs';

const AUTH = { Authorization: 'Bearer user_test' };

async function startConnectProxy() {
  const connects = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => { res.writeHead(405); res.end(); });
  server.on('connect', (req, clientSocket, head) => {
    connects.push({ url: req.url, auth: req.headers['proxy-authorization'] || null });
    sockets.add(clientSocket);
    clientSocket.on('close', () => sockets.delete(clientSocket));
    const i = req.url.lastIndexOf(':');
    const host = req.url.slice(0, i);
    const port = Number(req.url.slice(i + 1));
    const upstream = net.connect(port, host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstream.destroy());
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return {
    url: `http://proxyuser:proxypass@127.0.0.1:${port}`,
    connects,
    async close() {
      for (const socket of sockets) socket.destroy();
      await closeServer(server);
    },
  };
}

test('upstreamProxy: CC 上游四类请求经 CONNECT 且带 Proxy-Authorization，/health 不经代理', async () => {
  const px = await startConnectProxy();
  let s;
  try {
    s = await setup({
      env: { CC_UPSTREAM_PROXY: px.url, CC_USE_PROVIDER_MODELS: 'true' },
    });
    const before = px.connects.length;
    const health = await s.proxy.get('/health');
    assert.equal(health.status, 200);
    await health.text();
    assert.equal(px.connects.length, before, '/health 不应走上游代理');

    const r = await s.proxy.post('/v1/chat/completions', {
      model: 'm', stream: true, messages: [{ role: 'user', content: 'hi' }],
    }, AUTH);
    await r.text();
    assert.equal(r.status, 200);

    const models = await s.proxy.get('/v1/models', { headers: AUTH });
    assert.equal(models.status, 200);
    await models.text();

    const urls = s.mock.seen.map(x => x.url);
    for (const p of ['/v1/fingerprint/record', '/v1/lifecycle-events', '/v1/generate']) {
      assert.ok(urls.includes(p), `应调用 ${p}`);
    }
    assert.ok(urls.some(u => u.startsWith('/provider/v1/models')), '应调用 provider 模型目录');
    assert.ok(px.connects.length >= 4, '所有上游请求都应先 CONNECT');
    assert.ok(px.connects.every(c => c.url === `127.0.0.1:${s.mock.port}`));
    assert.ok(px.connects.every(c => c.auth === 'Basic ' + Buffer.from('proxyuser:proxypass').toString('base64')));
    assert.ok(!s.proxy.logs().includes('proxypass'), '日志不得出现代理口令');
    assert.match(s.proxy.logs(), /Upstream requests will go through/);
  } finally {
    await s?.close();
    await px.close();
  }
});

test('upstreamProxy: 非法地址/非 http 协议在启动时拒绝', async () => {
  await assert.rejects(
    () => startProxy({ upstreamPort: 1, env: { CC_UPSTREAM_PROXY: 'not a url' } }),
    /Invalid upstreamProxy/,
  );
  await assert.rejects(
    () => startProxy({ upstreamPort: 1, env: { CC_UPSTREAM_PROXY: 'socks5://127.0.0.1:9' } }),
    /Invalid upstreamProxy/,
  );
});

test('upstreamProxy: 模型目录 204 无响应体走代理时不崩', async () => {
  const px = await startConnectProxy();
  let s;
  try {
    s = await setup({
      env: { CC_UPSTREAM_PROXY: px.url, CC_USE_PROVIDER_MODELS: 'true' },
      onRequest(req, res) {
        if (req.url.startsWith('/provider/v1/models')) {
          res.writeHead(204);
          res.end();
          return false;
        }
      },
    });
    const r = await s.proxy.get('/v1/models', { headers: AUTH });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.ok(Array.isArray(j.data) && j.data.length > 0, '204 时回退内置模型清单');
  } finally {
    await s?.close();
    await px.close();
  }
});
