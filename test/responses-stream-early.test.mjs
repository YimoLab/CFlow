// 上游返回 200 但正文迟迟不来时（真实线上首字 15~40s），/v1/responses 必须立刻把
// response.created/in_progress 发给客户端，并每 5s 发一条 SSE 注释行保活；
// 否则中间层会在首个字节前掐断连接（issue #54 的静默期问题）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { setup } from './helpers.mjs';

const AUTH = { Authorization: 'Bearer user_test' };
const DEFAULT_LINES = [
  '{"type":"text-start"}',
  '{"type":"text-delta","text":"hello"}',
  '{"type":"text-end"}',
  '{"type":"finish-step","finishReason":"stop","usage":{"inputTokens":9,"outputTokens":3}}',
  '{"type":"finish","finishReason":"stop","totalUsage":{"inputTokens":9,"outputTokens":3,"cachedInputTokens":0}}',
];

async function appendUntil(decoder, reader, acc, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate(acc)) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    const step = await Promise.race([
      reader.read().then(r => ({ r })),
      sleep(left).then(() => ({ timedOut: true })),
    ]);
    if (step.timedOut) break;
    if (step.r.done) break;
    acc += decoder.decode(step.r.value, { stream: true });
  }
  return acc;
}

test('#54 上游 200 后正文未到也先发 response.created，并每 5s 保活', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const s = await setup({
    onRequest: async (req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.flushHeaders();
      await gate; // 模拟上游迟迟不出正文
      for (const line of DEFAULT_LINES) res.write(line + '\n');
      res.end();
      return false;
    },
  });
  try {
    // 本地 forwardWithRotation 会对 200 响应做最多 PEEK_MAX_MS=3000ms 的额度错误窥探，
    // 路由层因此最早在 ~3s 后拿到 response；这里给 6s 预算，验证无需等上游正文。
    const r = await Promise.race([
      s.proxy.post('/v1/responses', { model: 'm', stream: true, input: 'hi' }, AUTH),
      sleep(6000).then(() => null),
    ]);
    assert.ok(r, '代理必须先发 200 与首个 SSE 事件，不能等上游正文');
    assert.equal(r.status, 200);
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let acc = '';
    acc = await appendUntil(decoder, reader, acc, t => t.includes('event: response.in_progress'), 1500);
    assert.ok(acc.includes('event: response.created'), '应先发 response.created');
    assert.ok(acc.includes('event: response.in_progress'), '紧随其后 response.in_progress');
    assert.ok(!acc.includes('response.output_text.delta'), '此时还不该有正文');
    acc = await appendUntil(decoder, reader, acc, t => t.includes(': keepalive'), 7000);
    assert.ok(acc.includes(': keepalive'), '静默等待期间必须发 SSE 注释行保活');
    release();
    acc = await appendUntil(decoder, reader, acc, t => t.includes('event: response.completed'), 3000);
    assert.ok(acc.includes('event: response.completed'), '上游恢复后应正常完成');
    assert.ok(acc.includes('"text":"hello"'));
    await reader.cancel();
  } finally {
    release();
    await s.close();
  }
});
