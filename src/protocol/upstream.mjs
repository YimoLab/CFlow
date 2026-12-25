// 派生自 MAXeaglet/commandcode-proxy(MIT,基线 9bdfafc)的单文件 proxy.mjs —— 纯移动拆分,实现与原注释逐字保留。
// 唯一适配:原模块级 let consecutiveTimeouts 被三个路由模块读写,改为导出可变对象 timeoutStats(语义不变)。
import http from 'http';
import https from 'https';
import tls from 'tls';
import { Readable } from 'stream';
import crypto from 'crypto';
import { CFG, DEFAULT_CLIENT_VERSION } from '../config.mjs';
import { slugifyProjectPath, DEVICE_PROFILE } from './fingerprint.mjs';
import { getSessionId } from './session.mjs';
import { log, summarizeUpstreamError } from '../log.mjs';
// 本代理**实际实现**的 wire 协议形状对齐 command-code@1.96.2；1.95.0 起端点改名到 /v1，
// 旧的 /alpha 前缀已废弃。clientVersion 仍可单独覆写。
const CC_PROTOCOL_VERSION = '1.96.2';
const CLIENT_VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const CC_FALLBACK_VERSION = DEFAULT_CLIENT_VERSION;
// ── CC CLI 版本：启动拉取 + 每 24 小时刷新 ─────────────
// x-command-code-version 与 lifecycle.cliVersion 跟随 npm 上 command-code 的最新版：
// 启动立即拉一次，之后按 CC_VERSION_REFRESH_MS（默认 24h）刷新。拉取失败或返回
// 非法版本时保留当前值，不阻塞启动与请求。CC_VERSION 可固定版本并关闭自动拉取。
// 协议形状仍以本仓库已对齐的 command-code@1.96.2 为基线；自动更新只改版本号，
// 若新版本带来协议变化，需要按新包复核实现。
const CC_VERSION_REFRESH_MS = (() => {
  const ms = Number.parseInt(process.env.CC_VERSION_REFRESH_MS ?? '', 10);
  return Number.isFinite(ms) && ms >= 0 ? ms : 24 * 60 * 60 * 1000; // 0 = 关闭启动拉取与定时刷新
})();
const CC_VERSION_URLS = (() => {
  const custom = (process.env.CC_VERSION_URL || '').trim();
  return custom ? [custom] : [
    'https://registry.npmjs.org/command-code/latest',
    'https://registry.npmmirror.com/command-code/latest',
  ];
})();
const CC_VERSION_PIN = (process.env.CC_VERSION || '').trim() || null;
const CC_VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
let CC_VERSION = CC_VERSION_PIN || CC_FALLBACK_VERSION;
let lastInvalidClientVersion = null;

// 1.95.0 起官方 CLI 改走 /v1，旧 /alpha 前缀已废弃（1.96.2 对齐）。
function apiUrl(path) {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${CFG.apiBase}${suffix}`;
}

function getClientVersion() {
  const raw = String(CFG.clientVersion ?? '').trim();
  if (raw && raw !== DEFAULT_CLIENT_VERSION) {
    if (CLIENT_VERSION_RE.test(raw)) return raw;
    if (raw !== lastInvalidClientVersion) {
      lastInvalidClientVersion = raw;
      log('warn', 'Invalid clientVersion, falling back to default', {
        clientVersion: raw, fallback: CC_VERSION,
      });
    }
  }
  return CC_VERSION;
}

// ── 上游 HTTP(S) 代理（issue #18）────────────────────
// 仅作用于发往 CC 上游的请求（/v1/generate、/provider/v1/models、预请求等）。
// 本地监听、/health 与 npm registry 版本检查都不经过代理。
//
// 零依赖实现：自己建立 CONNECT 隧道，再用 node:https 复用同一个 socket，
// 因此不需要 undici / https-proxy-agent，engines >=18 也能用。
// 注意 Node 原生 fetch 不读 HTTPS_PROXY/HTTP_PROXY；官方的环境变量方案需要
// Node >= 22.21 / 24.5 并设 NODE_USE_ENV_PROXY=1（README 有说明）。
const UPSTREAM_PROXY = CFG.upstreamProxy || '';
const PROXY_CONNECT_TIMEOUT_MS = 15000;

// 代理 URL 可能带 user:pass —— 任何日志/错误消息都只允许出现 host:port。
function redactProxyUrl(raw) {
  if (!raw) return '(direct)';
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.hostname}${u.port ? ':' + u.port : ''}`;
  } catch {
    return '(invalid upstreamProxy)';
  }
}

function parseProxyUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    // 不回显原串：里面可能就是口令
    throw new Error('upstreamProxy is not a valid URL (expected http://host:port)');
  }
  if (u.protocol !== 'http:') {
    throw new Error(`upstreamProxy only supports http:// (CONNECT) proxies, got ${u.protocol}//`);
  }
  const auth = u.username
    ? 'Basic ' + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64')
    : null;
  return { host: u.hostname, port: Number.parseInt(u.port || '80', 10), auth };
}

// 启动即校验：写错的代理地址应当立刻拒绝启动，而不是每个请求各 502 一次。
if (UPSTREAM_PROXY) {
  try {
    parseProxyUrl(UPSTREAM_PROXY);
  } catch (e) {
    log('error', 'Invalid upstreamProxy, refusing to start', {
      error: e.message, value: redactProxyUrl(UPSTREAM_PROXY),
    });
    process.exit(1);
  }
  log('info', 'Upstream requests will go through the configured proxy', {
    proxy: redactProxyUrl(UPSTREAM_PROXY),
  });
}

/** Response 的 headers 需要字符串值；node 的 set-cookie 是数组，展开为多行。 */
function headersToInit(raw) {
  const out = [];
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) { for (const item of v) out.push([k, String(item)]); }
    else if (v !== undefined) out.push([k, String(v)]);
  }
  return out;
}

/** 经 HTTP 代理发上游请求，返回与 fetch 兼容的 Response（.ok/.status/.text()/.body）。 */
async function proxyFetch(urlStr, options = {}) {
  const proxy = parseProxyUrl(UPSTREAM_PROXY);
  const u = new URL(urlStr);
  const isTls = u.protocol === 'https:';
  const port = Number.parseInt(u.port || (isTls ? '443' : '80'), 10);
  const target = `${u.hostname}:${port}`;
  const { signal, body } = options;
  const onAbort = (fn) => { if (signal) signal.addEventListener('abort', fn, { once: true }); };

  // 1. CONNECT 隧道 —— 代理只做裸字节转发，TLS 由本端端到端完成
  const rawSocket = await new Promise((resolve, reject) => {
    const connectReq = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: target,
      headers: { Host: target, ...(proxy.auth ? { 'Proxy-Authorization': proxy.auth } : {}) },
      timeout: PROXY_CONNECT_TIMEOUT_MS,
    });
    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`upstream proxy CONNECT ${target} failed: HTTP ${res.statusCode}`));
        return;
      }
      resolve(socket);
    });
    connectReq.on('timeout', () => connectReq.destroy(new Error('upstream proxy CONNECT timeout')));
    connectReq.on('error', reject);
    onAbort(() => { try { connectReq.destroy(); } catch {} });
    connectReq.end();
  });

  // 2. 隧道上做 TLS（证书按目标主机名校验，不做任何降级）
  let socket = rawSocket;
  if (isTls) {
    socket = tls.connect({ socket: rawSocket, servername: u.hostname });
    await new Promise((resolve, reject) => {
      socket.once('secureConnect', resolve);
      socket.once('error', reject);
      onAbort(() => { try { socket.destroy(); } catch {} });
    });
  }

  // 3. 复用隧道 socket 发请求
  return await new Promise((resolve, reject) => {
    const mod = isTls ? https : http;
    const req = mod.request({
      host: u.hostname,
      port,
      path: u.pathname + u.search,
      method: options.method || 'GET',
      headers: options.headers || {},
      createConnection: () => socket,
    }, (res) => {
      // 204/205/304 按规范不允许带 body，Response 构造器会直接抛 —— 这两个状态必须传 null，
      // 同时把连接排空，避免隧道 socket 悬着。
      const nullBodyStatus = res.statusCode === 204 || res.statusCode === 205 || res.statusCode === 304;
      if (nullBodyStatus) { try { res.resume(); } catch {} }
      resolve(new Response(nullBodyStatus ? null : Readable.toWeb(res), {
        status: res.statusCode,
        statusText: res.statusMessage,
        headers: headersToInit(res.headers),
      }));
    });
    req.on('error', reject);
    onAbort(() => { try { req.destroy(); } catch {} });
    if (body !== undefined && body !== null) req.write(body);
    req.end();
  });
}

/** 上游请求入口：配了代理走隧道，否则用原生 fetch（默认路径行为完全不变）。 */
function upstreamFetch(urlStr, options) {
  return UPSTREAM_PROXY ? proxyFetch(urlStr, options) : fetch(urlStr, options);
}

// 版本状态(供 Web 界面展示):记录最近一次检查结果。
export const driftStatus = {
  lastCheckedAt: null, latestVersion: null, protocolVersion: CC_PROTOCOL_VERSION,
  clientVersion: getClientVersion(), changed: false, lastError: null,
};

async function fetchLatestCCVersion() {
  let lastError = null;
  for (const url of CC_VERSION_URLS) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const pkg = await res.json();
      const latest = typeof pkg?.version === 'string' ? pkg.version.trim() : '';
      if (!CC_VERSION_RE.test(latest)) {
        throw new Error(`invalid version: ${JSON.stringify(pkg?.version)}`);
      }
      return { latest, url };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error('no version endpoints configured');
}

function refreshCCVersion() {
  if (CC_VERSION_PIN || CC_VERSION_REFRESH_MS === 0) return Promise.resolve();
  return fetchLatestCCVersion().then(({ latest, url }) => {
    const previous = CC_VERSION;
    CC_VERSION = latest;
    driftStatus.lastCheckedAt = Date.now();
    driftStatus.latestVersion = latest;
    driftStatus.clientVersion = getClientVersion();
    driftStatus.changed = latest !== previous;
    driftStatus.lastError = null;
    if (latest !== previous) {
      log('info', 'CC CLI version updated from npm', { version: latest, previous, source: url });
    } else {
      log('info', 'CC CLI version is current', { version: latest, source: url });
    }
  }).catch((e) => {
    driftStatus.lastCheckedAt = Date.now();
    driftStatus.lastError = e?.message || String(e);
    log('warn', 'CC version fetch failed, keeping current', {
      version: CC_VERSION, error: e?.message || String(e),
    });
  });
}

if (CC_VERSION_PIN) {
  log('info', 'CC CLI version pinned by CC_VERSION', { version: CC_VERSION });
} else if (CC_VERSION_REFRESH_MS > 0) {
  refreshCCVersion(); // 启动时立即拉取（异步，不阻塞监听）
  const ccVersionTimer = setInterval(refreshCCVersion, CC_VERSION_REFRESH_MS);
  ccVersionTimer.unref?.();
}

// 连续超时计数：连续 3 次超时才提醒压缩上下文，任意成功请求后重置
const timeoutStats = { consecutive: 0 };
const TIMEOUT_REDUCE_CONTEXT_THRESHOLD = 3;
function generateTraceparent() {
  const traceId = crypto.randomBytes(16).toString('hex');
  const parentId = crypto.randomBytes(8).toString('hex');
  return `00-${traceId}-${parentId}-01`;
}
// normalize CC usage stats:
// - outputTokens=0 → zero everything (anti false billing)
function normalizeUsage(u) {
  if (!u) return;
  const ot = Number(u.outputTokens);
  if (!ot) {  // 0, null, undefined, NaN → zero input + cached (anti false billing)
    u.inputTokens = 0;
    u.cachedInputTokens = 0;
  }
}

// CC 的 inputTokens 是「总数」（含缓存命中部分），而 Anthropic 的 input_tokens 只计
// 非缓存部分 —— 官方 SDK 注释：Total input tokens in a request is the summation of
// `input_tokens`, `cache_creation_input_tokens`, and `cache_read_input_tokens`。
// 直接把 CC 的 inputTokens 当 input_tokens 转发，会让下游把两者当成互不重叠的两部分，
// 相加后约为真实输入的两倍（issue #25）。
//
// CC 实际已经算好：inputTokenDetails.noCacheTokens（实测 noCacheTokens + cacheReadTokens
// === inputTokens）。优先采用该字段；缺失时回退到减法，保证老版本上游也能得到正确值。
function anthropicInputTokens(usage, noCacheOverride) {
  const u = usage || {};
  if (typeof noCacheOverride === 'number' && noCacheOverride >= 0) return noCacheOverride;
  const noCache = u.inputTokenDetails && u.inputTokenDetails.noCacheTokens;
  if (typeof noCache === 'number' && noCache >= 0) return noCache;
  const cacheRead = u.cachedInputTokens || (u.inputTokenDetails && u.inputTokenDetails.cacheReadTokens) || 0;
  const cacheWrite = (u.inputTokenDetails && u.inputTokenDetails.cacheWriteTokens) || 0;
  return Math.max(0, (u.inputTokens || 0) - cacheRead - cacheWrite);
}

// 从 finish / finish-step 事件里取「有效的完成原因」，对齐 CLI 的读法：
//   s = rawFinishReason ?? finishReason          （command-code@1.53.1 起即如此，1.58.1 未变）
// 两条补充规则（同样来自 CLI 的 runAiSdkStream）：
//   · finishReason === 'other' 且没有 rawFinishReason → 视为「没有有效完成信号」（CLI 报 502 截断）
//   · 网络失败族(network/connection/upstream error)只会出现在 rawFinishReason 里 ——
//     只读 finishReason 会把它漏成「正常结束」，正是 issue #5「只有思考、无正文无工具调用」的根因。
// 真机抓包佐证：正常结束的 finish 事件总是同时显式携带两者
// （如 {"finishReason":"stop","rawFinishReason":"stop"} 或 tool-calls / tool_calls），
// 因此「两个字段都为空」在上游 wire 上不是合法的正常结束，按不完整处理是安全的。
function eventFinishReason(event, ctx) {
  const raw = event?.rawFinishReason;
  const fin = event?.finishReason;
  const rawEmpty = raw === undefined || raw === null || String(raw).trim() === '';
  if (rawEmpty && fin === 'other') return '';
  const v = rawEmpty ? fin : raw;
  if (v === undefined || v === null || String(v).trim() === '') {
    // issue #5 建议的原始日志：finish 宣告了完成却没说为什么，必须留痕才能与上游对账。
    // 只记标量字段 —— finish 事件可能带巨大的 providerMetadata/gateway 路由块。
    log('warn', 'Finish event without a finish reason', {
      path: ctx?.path, eventType: event?.type,
      finishReason: fin ?? null, rawFinishReason: raw ?? null,
      hasTotalUsage: !!(event?.totalUsage || event?.usage),
    });
    return '';
  }
  return String(v);
}

// 上游 finishReason → 本代理内部规范化取值。
// 对齐 CLI 的 normalizeStopReason2 / isNetworkFailureFinish（command-code@1.54.0）：
//   tool_use | tool-calls | tool_calls                    → tool_calls
//   length | max_tokens | max_output_tokens
//          | model_context_window_exceeded                → length
//   error | /^(network|connection|upstream)[-_\s]?error$/i → upstream_error
//   pause_turn                                            → pause_turn（原样保留）
// 关键点：'length' 家族**不止 'length' 一个值**。max_output_tokens 与
// model_context_window_exceeded 都是「输出被截断」，折成 stop/end_turn 等于
// 把半截回答谎报成完整回答。未知值一律原样返回，宁可让它露出来也不要静默折成 stop。
// 空值（上游宣告 finish 却没给原因）返回 null —— 折成 'stop' 正是 issue #5 反对的
// 「谎报完成」；null 会被 incompleteUpstreamDetail 判为可重试的 502，下游有机会重试。
// 入参应传 eventFinishReason(event) 的结果，而不是裸的 event.finishReason。
function mapFinishReason(reason) {
  const r = String(reason ?? '').trim().toLowerCase();
  if (!r) return null;
  if (r === 'tool-calls' || r === 'tool_calls' || r === 'tool_use') return 'tool_calls';
  if (r === 'length' || r === 'max_tokens'
      || r === 'max_output_tokens' || r === 'model_context_window_exceeded') return 'length';
  if (r === 'error' || /^(?:network|connection|upstream)[-_\s]?error$/.test(r)) return 'upstream_error';
  return r;
}

// 上游「没有正常走完」的两种情形，CLI 都当成可重试的 502：
//   · 流里根本没有 finish 事件 —— "Stream ended unexpectedly before completion
//     (no finish event) — response was truncated"
//   · provider 报 network/connection/upstream-error —— isNetworkFailureFinish
// 返回 null 表示这次流是正常结束的。
//
// sawFinish 的口径是「上游给过任何完成信号」：终态 finish，以及本代理一直在处理的
// finish-step。（'finish-step' 在 CLI 的事件集里不存在 —— 见 proxy.mjs 各处注释 ——
// 但既然代理认它，就不能让它变成「没完成」，否则会把原本正常的响应误判成 502。
// 真正要拦的是「一个完成信号都没有就断了」。）
function incompleteUpstreamDetail(sawFinish, finishReason) {
  if (!sawFinish) return 'no finish event';
  if (finishReason === 'upstream_error') return 'provider reported an upstream connection failure';
  // finish 事件存在但没说为什么结束（两字段皆空 / 'other' 且无 raw，见 eventFinishReason）：
  // CLI 把它当成 "no finish event" 同族的截断处理；谎报 stop 会让下游拿到
  // 「只有思考、无正文无工具调用」的空回复还以为这轮正常完成（issue #5）。
  if (!finishReason) return 'finish event without a finish reason';
  return null;
}

function incompleteUpstreamError(detail) {
  return {
    status: 502,
    // retry_after 同时放在 body 里与顶层：sendJSON 只发 body，
    // 而 sendAnthropicError / sendResponsesError 需要单独的形参。
    body: {
      error: {
        message: `Upstream stream ended without a completion finish (${detail}) — response was truncated`,
        type: 'upstream_error',
      },
      retry_after: 10,
    },
    retry_after: 10,
  };
}

// 区分「传输层闪断」（可安全重试）与「语义错误」（不可重试）。
// STREAM_IDLE_TIMEOUT 是刻意发给下游的「请减少上下文」信号，绝不重试。
function isRetryableUpstreamError(e) {
  if (!e) return false;
  const blob = [e.message, e.code, e.cause?.message, e.cause?.code].filter(Boolean).join(' | ');
  if (/STREAM_IDLE_TIMEOUT/.test(blob)) return false;
  return /terminated|ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT|UND_ERR_SOCKET|socket hang up|other side closed|fetch failed/i.test(blob);
}

// ── 错误映射 ───────────────────────────────────────
const CC_STATUS_MAP = {
  400: { status: 400, type: 'invalid_request_error' },
  401: { status: 401, type: 'authentication_error' },
  402: { status: 429, type: 'rate_limit_error' },       // payment required → rate limit
  403: { status: 401, type: 'authentication_error' },
  404: { status: 404, type: 'not_found' },
  422: { status: 400, type: 'invalid_request_error' },
  429: { status: 429, type: 'rate_limit_error' },
  500: { status: 502, type: 'upstream_error' },
  502: { status: 502, type: 'upstream_error' },
  503: { status: 503, type: 'temporarily_unavailable' },
};

function mapCcError(ccStatus, ccBody) {
  let mapped = CC_STATUS_MAP[ccStatus] || { status: 502, type: 'upstream_error' };
  let message = `CC API error (${ccStatus})`;
  let code = null;
  let minVersion = null;
  let docs = null;

  if (ccBody) {
    try {
      const parsed = JSON.parse(ccBody);
      message = parsed.error?.message || parsed.message || message;
      // 上游错误体：{"success":false,"error":{"code":"BAD_REQUEST"|"USAGE_EXCEEDED"|"upgrade_required",...}}
      // code 是上游的机器可读错误分类（BAD_REQUEST / USAGE_EXCEEDED / upgrade_required 等），透出来便于下游 SDK 与运维判定
      code = parsed.error?.code || parsed.code || null;
      minVersion = parsed.error?.minVersion || parsed.minVersion || null;
      docs = parsed.error?.docs || parsed.docs || null;
    } catch {
      message = ccBody.slice(0, 200) || message;
    }
  }

  // 上游 403 upgrade_required 表示 CLI 版本过低，而非 API key 鉴权失败（issue #76）：
  // 保留 403 并透出 code / minVersion / docs，避免被误映成 401 authentication_error。
  if (ccStatus === 403 && code === 'upgrade_required') {
    const extra = { code, ...(minVersion ? { minVersion } : {}), ...(docs ? { docs } : {}) };
    return {
      status: 403,
      code,
      minVersion,
      docs,
      body: { error: { message, type: 'upgrade_required', ...extra } },
    };
  }

  if (ccStatus === 401 && /this version of command code is no longer supported/i.test(message)) {
    const versionCode = 'unsupported_client_version';
    return { status: 400, code: versionCode, body: { error: { message, type: 'invalid_request_error', code: versionCode } } };
  }

  // CC 429 响应可能带 retry-after
  if (ccStatus === 429) {
    return {
      status: 429,
      code,
      body: {
        error: { message, type: 'rate_limit_error', ...(code ? { code } : {}) },
        retry_after: 30,
      },
    };
  }

  // 402（配额/计费窗口耗尽）保持 429 的退避语义，但必须在 message 里说清这不是
  // 瞬时限流 —— 只按状态码退避的下游会无限空转（issue #5 的独立观察）。
  if (ccStatus === 402) {
    return {
      status: 429,
      code,
      body: {
        error: {
          message: `${message}${code ? ` (code: ${code})` : ''} — quota or billing window exhausted (payment required upstream), not a transient rate limit; retrying the same key will not help until the window resets`,
          type: 'rate_limit_error',
          ...(code ? { code } : {}),
        },
        retry_after: 30,
      },
    };
  }

  return { status: mapped.status, code, body: { error: { message, type: mapped.type, ...(code ? { code } : {}) } } };
}

// 请求日志「错误」列的归因串:状态码 + 上游错误码/报文摘录。
// 只有 http_<status> 时(issue #14 的 http_401)看不出是 key 失效还是别的;
// 带上上游 message(如 "Invalid 'Authorization' header or token.")一眼可辨。
function upstreamErrorType(mapped) {
  const base = `http_${mapped.status}`;
  const msg = mapped.body?.error?.message;
  if (!msg) return base;
  return `${base} · ${String(msg).replace(/\s+/g, ' ').trim().slice(0, 120)}`;
}

function mapCcEventError(event) {
  const message = event.error?.message || event.message || 'Unknown CC error';
  const code = event.error?.code || event.code || null;
  const minVersion = event.error?.minVersion || event.minVersion || null;
  const docs = event.error?.docs || event.docs || null;
  // 上游 error 事件除了 message 还可能自带 statusCode / isRetryable ——
  // CLI 的 readStreamErrorEvent 读的正是这两个字段，取值链是
  //   parseEmbeddedErrorJSON(message)?.status ?? error.statusCode ?? null
  // 原实现只看 message 里的 "<NNN>" 前缀，statusCode 一律被丢掉，
  // 于是 429 / 503 这类「该退避重试」的信号在代理这一层被抹平成 502「服务端错误」：
  // 客户端不再按限流退避，监控也会把它错误归类成后端故障。
  const statusMatch = message.match(/^<(\d{3})>/);
  const reportedStatus = statusMatch
    ? Number(statusMatch[1])
    : (Number.isInteger(event.error?.statusCode) ? event.error.statusCode : null);
  const ccStatus = reportedStatus ?? 502;
  const mapped = CC_STATUS_MAP[ccStatus] || { status: 502, type: 'upstream_error' };

  if (ccStatus === 403 && code === 'upgrade_required') {
    const extra = { code, ...(minVersion ? { minVersion } : {}), ...(docs ? { docs } : {}) };
    return {
      status: 403,
      code,
      minVersion,
      docs,
      reportedStatus,
      body: { error: { message, type: 'upgrade_required', ...extra } },
    };
  }

  // 与 mapCcError 保持一致：终态为 429 时带上 retry_after，
  // 否则客户端 SDK 拿不到退避提示（402 也映射成 429，一视同仁）
  if (mapped.status === 429) {
    return {
      status: 429,
      code,
      reportedStatus,
      body: { error: { message, type: 'rate_limit_error', ...(code ? { code } : {}) }, retry_after: 30 },
    };
  }

  return { status: mapped.status, code, reportedStatus,
    body: { error: { message, type: mapped.type, ...(code ? { code } : {}) } } };
}
// ── 流式转发 ────────────────────────────────────────

async function forwardToCC(body, apiKey, incomingHeaders = {}, signal, promptCacheKey) {
  const url = apiUrl('/v1/generate');
  const traceparent = generateTraceparent();
  const sessionId = getSessionId(incomingHeaders, apiKey, promptCacheKey, body);
  // CLI 的 toWireThreadId：只有合法 UUID 才放进信封，否则整个键省略。
  // 同时按 CLI 的键顺序重排：config, memory, taste, skills, permissionMode, threadId, mode, params
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(sessionId))) {
    const ordered = {};
    for (const k of ['config', 'memory', 'taste', 'skills', 'permissionMode']) ordered[k] = body[k];
    ordered.threadId = sessionId;
    for (const k of ['mode', 'promptCache', 'params']) if (k in body) ordered[k] = body[k];
    body = ordered;
  }

  // 与 CLI 的 buildCommandAuthHeaders 对齐：没有 x-co-flag；User-Agent 固定 "cli"；
  // 声称 1.96.x 时同时带上该版本客户端必发的 x-cli-surface。
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'cli',
    'x-command-code-version': getClientVersion(),
    'x-cli-environment': 'production',
    'x-cli-surface': 'cli',
    'x-project-slug': slugifyProjectPath(DEVICE_PROFILE.projectDir),
    'x-taste-learning': 'false',
    'x-session-id': sessionId,
    'Authorization': `Bearer ${apiKey}`,
    'traceparent': traceparent,
  };

  if (CFG.zdr || incomingHeaders['x-cmd-zdr'] === '1') {
    headers['x-cmd-zdr'] = '1';
  }

  const response = await upstreamFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  return response;
}

// OpenAI 的 finish_reason 只有 stop | length | tool_calls | content_filter | function_call。
// pause_turn 没有对应值：折成 'stop' 是谎报完成（正是要修的问题），
// 折成 'length' 至少如实表达了「输出不完整」，下游的截断处理会做对的事。
// (拆分说明:原在 Anthropic 转换段,但 chat/responses 路由也调用,移入本模块避免循环依赖。)
const OPENAI_FINISH_REASONS = new Set(['stop', 'length', 'tool_calls', 'content_filter', 'function_call']);
function toOpenAIFinishReason(finishReason) {
  if (finishReason === 'pause_turn') return 'length';
  if (finishReason === 'upstream_error') return finishReason;
  if (OPENAI_FINISH_REASONS.has(finishReason)) return finishReason;
  log('warn', 'Unrecognized upstream finish reason', { reason: String(finishReason), mappedTo: 'stop' });
  return 'stop';
}

export {
  CC_PROTOCOL_VERSION, CC_VERSION, getClientVersion, apiUrl, CC_VERSION_REFRESH_MS,
  UPSTREAM_PROXY, redactProxyUrl, parseProxyUrl, proxyFetch, upstreamFetch,
  timeoutStats, TIMEOUT_REDUCE_CONTEXT_THRESHOLD,
  generateTraceparent,
  normalizeUsage, anthropicInputTokens, eventFinishReason, mapFinishReason, toOpenAIFinishReason, OPENAI_FINISH_REASONS,
  incompleteUpstreamDetail, incompleteUpstreamError, isRetryableUpstreamError,
  CC_STATUS_MAP, mapCcError, mapCcEventError, upstreamErrorType,
  forwardToCC,
};
