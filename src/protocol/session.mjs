// 派生自 MAXeaglet/commandcode-proxy(MIT,基线 9bdfafc)的单文件 proxy.mjs —— 纯移动拆分,实现与原注释逐字保留。
import { createHash, randomUUID } from 'crypto';

/**
 * 按请求内容派生 UUID：apiKey + model + system + 首个非 user 消息之前的连续 user 文本。
 * @param {string} apiKey 上游账号 key
 * @param {object} ccBody buildCcRequest 的返回值
 * @returns {string} UUID 字符串
 */
function deriveSessionId(apiKey, ccBody) {
  const params = (ccBody && ccBody.params) || {};
  // 逐块喂入，'\0' 分隔
  const h = createHash('sha1');
  h.update(apiKey || '').update('\0');
  h.update(params.model || '').update('\0');
  if (Array.isArray(params.system)) {
    for (const b of params.system || []) {
      if (b && typeof b.text === 'string') h.update(b.text).update('\0');
    }
  }
  for (const msg of params.messages || []) {
    if (msg.role !== 'user') break; // assistant / tool 起始后的输入不参与派生
    if (!Array.isArray(msg.content)) continue;
    for (const p of msg.content) {
      if (p.type === 'text' && typeof p.text === 'string') h.update(p.text).update('\0');
    }
  }
  const bytes = h.digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getSessionId(incomingHeaders, apiKey, promptCacheKey, ccBody) {
  // 优先从客户端传来的 session 类 header 获取
  const candidates = [
    incomingHeaders['x-session-id'],
    incomingHeaders['x-claude-code-session-id'],
    incomingHeaders['session_id'],
    promptCacheKey,
  ];
  for (const id of candidates) {
    if (id && typeof id === 'string' && id.length >= 8) return id;
  }
  // 客户端未提供会话标识时按请求内容派生
  return deriveSessionId(apiKey, ccBody);
}

// 每个请求独立 thread ID
function newThreadId() { return randomUUID(); }

export { deriveSessionId, getSessionId, newThreadId };
