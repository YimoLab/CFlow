// ce5dc48：没有客户端 session header 时按请求内容派生稳定 UUID，让同一会话跨轮复用前缀缓存。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveSessionId, getSessionId, newThreadId } from '../src/protocol/session.mjs';

const body = () => ({
  params: {
    model: 'm',
    system: [{ type: 'text', text: 'You are helpful' }],
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'first question' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'answer' }] },
      { role: 'user', content: [{ type: 'text', text: 'follow-up' }] },
    ],
  },
});

test('ce5dc48 deriveSessionId：同 apiKey + 同内容稳定输出合法 UUIDv4，跨调用一致', () => {
  const a = deriveSessionId('user_a', body());
  const b = deriveSessionId('user_a', body());
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('ce5dc48 deriveSessionId：apiKey/model/system/首轮 user 文本变化会换 id，assistant 之后的轮次不影响', () => {
  const base = deriveSessionId('user_a', body());
  assert.notEqual(deriveSessionId('user_b', body()), base);
  const m = body(); m.params.model = 'other'; assert.notEqual(deriveSessionId('user_a', m), base);
  const sys = body(); sys.params.system[0].text = 'x'; assert.notEqual(deriveSessionId('user_a', sys), base);
  const text = body(); text.params.messages[0].content[0].text = 'x'; assert.notEqual(deriveSessionId('user_a', text), base);
  const late = body(); late.params.messages[2].content[0].text = 'changed'; assert.equal(deriveSessionId('user_a', late), base);
});

test('ce5dc48 getSessionId：客户端 header 优先，缺失时回退内容派生', () => {
  const fromHeader = getSessionId({ 'x-session-id': 'client-session-123' }, 'user_a', null, body());
  assert.equal(fromHeader, 'client-session-123');
  assert.equal(getSessionId({}, 'user_a', null, body()), deriveSessionId('user_a', body()));
  assert.equal(getSessionId({ 'x-session-id': 'short' }, 'user_a', null, body()), deriveSessionId('user_a', body()));
  assert.match(newThreadId(), /^[0-9a-f-]{36}$/);
});
