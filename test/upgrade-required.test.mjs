// 403 upgrade_required 不能被映射成 401 authentication_error。
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';

const UPGRADE = JSON.stringify({
  success: false,
  error: { message: 'CLI version too old', code: 'upgrade_required', minVersion: '1.99.0', docs: 'https://example.test/upgrade' },
});
const AUTH = { Authorization: 'Bearer user_test' };

test('chat / messages / responses 三端点都保留 403 upgrade_required 的 code/minVersion/docs', async () => {
  const s = await setup({ status: 403, errorBody: UPGRADE });
  try {
    const chat = await s.proxy.post('/v1/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] }, AUTH);
    assert.equal(chat.status, 403);
    const cb = await chat.json();
    assert.equal(cb.error.type, 'upgrade_required');
    assert.equal(cb.error.code, 'upgrade_required');
    assert.equal(cb.error.minVersion, '1.99.0');
    assert.equal(cb.error.docs, 'https://example.test/upgrade');

    const msg = await s.proxy.post('/v1/messages', { model: 'm', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] }, AUTH);
    assert.equal(msg.status, 403);
    const mb = await msg.json();
    assert.equal(mb.error.type, 'upgrade_required');
    assert.equal(mb.error.code, 'upgrade_required');
    assert.equal(mb.error.minVersion, '1.99.0');
    assert.equal(mb.error.docs, 'https://example.test/upgrade');

    const resp = await s.proxy.post('/v1/responses', { model: 'm', input: 'hi' }, AUTH);
    assert.equal(resp.status, 403);
    const rb = await resp.json();
    assert.equal(rb.error.type, 'upgrade_required');
    assert.equal(rb.error.code, 'upgrade_required');
    assert.equal(rb.error.minVersion, '1.99.0');
    assert.equal(rb.error.docs, 'https://example.test/upgrade');
  } finally { await s.close(); }
});

test('普通 403 仍按原映射走 401 authentication_error', async () => {
  const s = await setup({ status: 403, errorBody: JSON.stringify({ error: { message: 'forbidden' } }) });
  try {
    const r = await s.proxy.post('/v1/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] }, AUTH);
    assert.equal(r.status, 401);
  } finally { await s.close(); }
});
