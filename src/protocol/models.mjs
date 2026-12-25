// 模型清单(H4):静态内置 = command-code@1.100.1 包内权威清单(115 个,含最低套餐;另按官网 Provider API 当前列表补齐 4 个,共 119 个);
// 动态 = /provider/v1/models(需 GOAT 及以上套餐,Go 套餐 403 时回落内置)。
// refreshModels 供管理界面「一键刷新」:逐把启用的上游密钥试探,成功即更新动态缓存。
import { CFG } from '../config.mjs';
import { log } from '../log.mjs';
import { getClientVersion, upstreamFetch } from './upstream.mjs';
import { listUpstreamKeys, getUpstreamKeyById } from '../store/keys.mjs';

// 由 scripts/gen-models.mjs 从 command-code@1.100.1 包内
// dist/bundled/command-code-knowledge/reference/models.md 生成(权威清单,含各模型最低套餐);
// 上游目录更新后重跑该脚本同步；2026-12-23 按官网 GET https://api.commandcode.ai/provider/v1/models 补齐 3 个仅 API 列出的模型；2026-12-25 再按同一接口补 tencent/hy4.1-flash。
const MODELS = [
  { id: "deepseek/deepseek-v4-pro", name: "DeepSeek V4 Pro", plan: "go" },
  { id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4 Flash", plan: "go" },
  { id: "deepseek/deepseek-v4-flash-vision-exp", name: "DeepSeek V4 Flash Vision", plan: "go" },
  { id: "deepseek/deepseek-v4-flash-fast", name: "DeepSeek V4 Flash Fast", plan: "go" },
  { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", plan: "go" },
  { id: "deepseek/deepseek-v4.1-flash-fast", name: "DeepSeek V4.1 Flash Fast", plan: "go" },
  { id: "deepseek/deepseek-v4.1-flash-ultrafast", name: "DeepSeek V4.1 Flash Ultrafast", plan: "goat" },
  { id: "moonshotai/Kimi-K3.1-Pro", name: "Kimi K3.1 Pro", plan: "go" },
  { id: "moonshotai/Kimi-K3", name: "Kimi K3", plan: "go" },
  { id: "moonshotai/Kimi-K2.7-Code", name: "Kimi K2.7 Code", plan: "go" },
  { id: "moonshotai/Kimi-K2.7-Code-Highspeed", name: "Kimi K2.7 Code HighSpeed", plan: "go" },
  { id: "moonshotai/Kimi-K2.6", name: "Kimi K2.6", plan: "go" },
  { id: "moonshotai/Kimi-K2.5", name: "Kimi K2.5", plan: "go" },
  { id: "z-ai/glm-5.3-flash", name: "GLM-5.3 Flash", plan: "go" },
  { id: "z-ai/glm-5.3-flashx", name: "GLM-5.3 FlashX", plan: "go" },
  { id: "zai-org/GLM-5.4", name: "GLM-5.4", plan: "goat" },
  { id: "zai-org/GLM-5.3", name: "GLM-5.3", plan: "go" },
  { id: "zai-org/GLM-5.2", name: "GLM-5.2", plan: "go" },
  { id: "zai-org/GLM-5.2-Fast", name: "GLM-5.2 Fast", plan: "go" },
  { id: "zai-org/GLM-5.1", name: "GLM-5.1", plan: "go" },
  { id: "zai-org/GLM-5", name: "GLM-5", plan: "go" },
  { id: "minimax/minimax-m4", name: "MiniMax M4", plan: "go" },
  { id: "minimax/minimax-m3.1-flash", name: "MiniMax M3.1 Flash", plan: "go" },
  { id: "MiniMaxAI/MiniMax-M3", name: "MiniMax M3", plan: "go" },
  { id: "MiniMaxAI/MiniMax-M2.7", name: "MiniMax M2.7", plan: "go" },
  { id: "MiniMaxAI/MiniMax-M2.5", name: "MiniMax M2.5", plan: "go" },
  { id: "ornith/ornith-1.5-122b", name: "Ornith 1.5 122B", plan: "go" },
  { id: "xiaomi/mimo-v2.6-pro", name: "MiMo V2.6 Pro", plan: "go" },
  { id: "xiaomi/mimo-v2.6-pro-ultraspeed", name: "MiMo V2.6 Pro UltraSpeed", plan: "goat" },
  { id: "xiaomi/mimo-v2.6-flash", name: "MiMo V2.6 Flash", plan: "go" },
  { id: "Qwen/Qwen4-Max", name: "Qwen 4 Max", plan: "go" },
  { id: "Qwen/Qwen3.8-Omni-Flash", name: "Qwen 3.8 Omni Flash", plan: "go" },
  { id: "Qwen/Qwen3.8-Max-Prime", name: "Qwen 3.8 Max Prime", plan: "goat" },
  { id: "Qwen/Qwen3.8-Max-0902", name: "Qwen 3.8 Max 0902", plan: "go" },
  { id: "Qwen/Qwen3.8-Max", name: "Qwen 3.8 Max", plan: "go" },
  { id: "Qwen/Qwen3.8-27B", name: "Qwen 3.8 27B", plan: "go" },
  { id: "Qwen/Qwen3.8-Flash", name: "Qwen 3.8 Flash", plan: "go" },
  { id: "Qwen/Qwen3.7-Max", name: "Qwen 3.7 Max", plan: "go" },
  { id: "Qwen/Qwen3.7-Plus", name: "Qwen 3.7 Plus", plan: "go" },
  { id: "Qwen/Qwen3.7-Flash", name: "Qwen 3.7 Flash", plan: "go" },
  { id: "Qwen/Qwen3.6-Max-Preview", name: "Qwen 3.6 Max Preview", plan: "go" },
  { id: "Qwen/Qwen3.6-Plus", name: "Qwen 3.6 Plus", plan: "go" },
  { id: "meituan/LongCat-2.0", name: "LongCat 2.0", plan: "go" },
  { id: "stepfun/Step-5", name: "Step 5", plan: "goat" },
  { id: "stepfun/Step-3.7-Flash", name: "Step 3.7 Flash", plan: "go" },
  { id: "stepfun/Step-3.5-Flash", name: "Step 3.5 Flash", plan: "go" },
  { id: "tencent/hy3-paid", name: "Tencent Hy3", plan: "go" },
  { id: "tencent/hy4", name: "Tencent Hy4", plan: "go" },
  { id: "tencent/hy4-flash", name: "Tencent Hy4 Flash", plan: "go" },
  { id: "tencent/hy4.1-flash", name: "Tencent Hy4.1 Flash", plan: "go" },
  { id: "tencent/hy4-preview", name: "Tencent Hy4 Preview", plan: "go" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b", name: "Nemotron 3 Ultra", plan: "go" },
  { id: "nvidia/nemotron-3.5-super-vl", name: "Nemotron 3.5 Super VL", plan: "go" },
  { id: "thinkingmachines/inkling", name: "Inkling", plan: "go" },
  { id: "thinkingmachines/inkling-small", name: "Inkling Small", plan: "go" },
  { id: "thinkingmachines/inkling-2-mini", name: "Inkling 2 Mini", plan: "go" },
  { id: "thinkingmachines/inkling-2-small", name: "Inkling 2 Small", plan: "go" },
  { id: "recursive/flint-v1.1:free", name: "Flint 1.1", plan: "go" },
  { id: "reflection/beam-contributor:free", name: "Beam 1.0 Contributor", plan: "go" },
  { id: "inclusionai/ling-3.1-flash", name: "Ling 3.1 Flash", plan: "go" },
  { id: "inclusionai/ling-3.1-flash-1019", name: "Ling 3.1 Flash 1019", plan: "go" },
  { id: "mistral/mistral-large-4", name: "Mistral Large 4", plan: "go" },
  { id: "mistral/mistral-5-flash", name: "Mistral 5 Flash", plan: "go" },
  { id: "mistral/mistral-5-nano", name: "Mistral 5 Nano", plan: "go" },
  { id: "stealth/glyph-cluster:free", name: "Glyph Cluster", plan: "go" },
  { id: "stealth/crux-alpha:free", name: "Crux Alpha", plan: "go" },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", plan: "goat" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", plan: "goat" },
  { id: "claude-sonnet-5", name: "Claude Sonnet 5", plan: "pro" },
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", plan: "pro" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", plan: "max" },
  { id: "claude-fable-5-1", name: "Claude Fable 5.1", plan: "max" },
  { id: "claude-fable-5", name: "Claude Fable 5", plan: "max" },
  { id: "claude-opus-5-6", name: "Claude Opus 5.6", plan: "max" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", plan: "max" },
  { id: "claude-opus-5", name: "Claude Opus 5", plan: "max" },
  { id: "claude-opus-4-8", name: "Claude Opus 4.8", plan: "max" },
  { id: "claude-opus-4-7", name: "Claude Opus 4.7", plan: "max" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", plan: "goat" },
  { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5", plan: "pro" },
  { id: "gpt-6-astra", name: "GPT-6 Astra", plan: "max" },
  { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", plan: "max" },
  { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", plan: "max" },
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", plan: "pro" },
  { id: "gpt-6.1-sol", name: "GPT-6.1 Sol", plan: "max" },
  { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", plan: "pro" },
  { id: "gpt-6-sol", name: "GPT-6 Sol", plan: "pro" },
  { id: "gpt-6-luna", name: "GPT-6 Luna", plan: "go" },
  { id: "gpt-5.6-sol", name: "GPT-5.6 Sol", plan: "goat" },
  { id: "gpt-5.6-terra", name: "GPT-5.6 Terra", plan: "pro" },
  { id: "gpt-5.6-luna", name: "GPT-5.6 Luna", plan: "go" },
  { id: "gpt-5.5", name: "GPT-5.5", plan: "pro" },
  { id: "gpt-5.4", name: "GPT-5.4", plan: "pro" },
  { id: "gpt-5.3-codex", name: "GPT-5.3 Codex", plan: "pro" },
  { id: "gpt-5.4-mini", name: "GPT-5.4 Mini", plan: "pro" },
  { id: "google/gemini-helium", name: "Gemini Helium", plan: "goat" },
  { id: "google/gemini-4-carbon", name: "Gemini 4 Carbon", plan: "pro" },
  { id: "google/gemini-4-neon", name: "Gemini 4 Neon", plan: "pro" },
  { id: "google/gemini-4-argon", name: "Gemini 4 Argon", plan: "pro" },
  { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", plan: "goat" },
  { id: "google/gemini-3.7-flash", name: "Gemini 3.7 Flash", plan: "goat" },
  { id: "google/gemini-3.6-flash", name: "Gemini 3.6 Flash", plan: "pro" },
  { id: "google/gemini-3.5-flash", name: "Gemini 3.5 Flash", plan: "pro" },
  { id: "google/gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite", plan: "pro" },
  { id: "google/gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite", plan: "pro" },
  { id: "sakana/fugu-ultra", name: "Fugu Ultra", plan: "max" },
  { id: "meta/muse-spark-1.1", name: "Muse Spark 1.1", plan: "pro" },
  { id: "meta/muse-spark-1.2", name: "Muse Spark 1.2", plan: "goat" },
  { id: "meta/muse-spark-1.3", name: "Muse Spark 1.3", plan: "goat" },
  { id: "meta/muse-spark-open", name: "Muse Spark Open", plan: "go" },
  { id: "meta/muse-wonder-1.0", name: "Muse Wonder", plan: "max" },
  { id: "meta/muse-ember", name: "Muse Ember", plan: "go" },
  { id: "meta/muse-ember-1.1", name: "Muse Ember 1.1", plan: "go" },
  { id: "xai/grok-4.5", name: "Grok 4.5", plan: "go" },
  { id: "xai/grok-4.6", name: "Grok 4.6", plan: "goat" },
  { id: "xai/grok-4.7", name: "Grok 4.7", plan: "goat" },
  { id: "amazon/ergo-1.0", name: "Ergo 1.0", plan: "go" },
  { id: "subquadratic/subq-savant-1.5", name: "SubQ Savant 1.5", plan: "go" },
  { id: "subquadratic/subq-savant-1.4", name: "SubQ Savant 1.4", plan: "go" },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── 动态模型列表 ────────────────────────────────────

function isPricingRow(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && typeof value.id === 'string'
    && value.availability && typeof value.availability === 'object'
    && !Array.isArray(value.availability);
}

function findPricingRows(value) {
  if (Array.isArray(value)) {
    for (const child of value) {
      const nested = findPricingRows(child);
      if (nested.length) return nested;
    }
  } else if (value && typeof value === 'object') {
    if (Array.isArray(value.rows)) {
      const rows = value.rows.filter(isPricingRow);
      if (rows.length === value.rows.length && rows.length) return rows;
    }
    for (const child of Object.values(value)) {
      const nested = findPricingRows(child);
      if (nested.length) return nested;
    }
  }
  return [];
}

function extractPricingRows(rsc) {
  for (const line of rsc.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    try {
      const rows = findPricingRows(JSON.parse(line.slice(separator + 1)));
      if (rows.length) return rows;
    } catch { /* RSC also contains non-JSON control records. */ }
  }
  return [];
}

function filterModelsByPlan(models, planId, rows) {
  if (!planId) return models;
  const modelKey = id => String(id).split('/').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
  const keysFor = item => [item.id, item.name].filter(Boolean).map(modelKey);
  const availability = new Map();
  for (const row of rows.filter(isPricingRow)) {
    for (const key of keysFor(row)) availability.set(key, row.availability);
  }
  return models.filter(model =>
    !model.hidden &&
    !keysFor(model).some(key => availability.get(key)?.[planId] === false));
}

// 套餐过滤所需的两份数据（订阅 planId、pricing 表）只缓存成功结果。
// 刷新失败先重试；重试仍失败则降级用最后一次成功的结果（即使已过期），
// 从没成功过才返回 null（调用方据此不过滤，输出全量）。失败本身不缓存，下次请求会再试。
const planFilterCache = new Map();      // apiKey → { data: planId|null, expiresAt }
const planFilterInFlight = new Map();
const pricingRowsState = { cache: null, inFlight: null };
const PLAN_FILTER_ATTEMPTS = 3;
const PLAN_FILTER_RETRY_BASE_MS = 300;

/** 不值得重试的失败（如 401/403、页面结构变了）：重试也只会得到同样结果。 */
class NonRetryableError extends Error {}

async function withRetry(load) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await load();
    } catch (e) {
      if (e instanceof NonRetryableError || attempt >= PLAN_FILTER_ATTEMPTS) throw e;
      await sleep(PLAN_FILTER_RETRY_BASE_MS * 2 ** (attempt - 1));
    }
  }
}

/**
 * 读缓存或刷新。entry 由 getEntry/setEntry 存取，并发刷新共用 inFlight。
 * 返回 { data, ok }：ok=false 表示本次刷新失败且没有任何历史成功结果。
 */
async function cachedRefresh({ what, getEntry, setEntry, getInFlight, setInFlight, load }) {
  const entry = getEntry();
  if (entry && entry.expiresAt > Date.now()) return { data: entry.data, ok: true };
  const pending = getInFlight();
  if (pending) return pending;

  const p = withRetry(load)
    .then(data => {
      setEntry({ data, expiresAt: Date.now() + CFG.modelRefreshIntervalMs });
      return { data, ok: true };
    })
    .catch(e => {
      const stale = getEntry();
      if (stale) {
        log('warn', `${what} refresh failed, using last known result`, { error: e.message });
        return { data: stale.data, ok: true };
      }
      log('warn', `${what} refresh failed, using unfiltered list`, { error: e.message });
      return { data: null, ok: false };
    })
    .finally(() => setInFlight(null));
  setInFlight(p);
  return p;
}

function httpStatusError(what, response) {
  try { response.body?.cancel?.(); } catch {}
  const msg = `${what} HTTP ${response.status}`;
  // 4xx（除 408/429）是确定性失败，不重试
  const s = response.status;
  return s >= 400 && s < 500 && s !== 408 && s !== 429 ? new NonRetryableError(msg) : new Error(msg);
}

async function fetchPlanId(apiKey) {
  const subscription = await upstreamFetch(`${CFG.apiBase}/alpha/billing/subscriptions`, {
    headers: { 'x-api-key': apiKey },
    signal: AbortSignal.timeout(10000),
  });
  if (!subscription.ok) throw httpStatusError('subscription', subscription);
  const subscriptionBody = await subscription.json();
  // 成功响应但没有 planId（如无订阅）是有效结果，照常缓存，不当失败处理
  const planId = subscriptionBody?.data?.planId;
  return typeof planId === 'string' && planId ? planId : null;
}

async function fetchPricingRowsOnce() {
  const pricing = await fetch('https://commandcode.ai/docs/resources/pricing-limits', {
    headers: { rsc: '1' },
    signal: AbortSignal.timeout(10000),
  });
  if (!pricing.ok) throw httpStatusError('pricing', pricing);
  const rows = extractPricingRows(await pricing.text());
  if (!rows.length) throw new NonRetryableError('pricing model rows not recognized');
  return rows;
}

function fetchPricingRows() {
  return cachedRefresh({
    what: 'Pricing model rows',
    getEntry: () => pricingRowsState.cache,
    setEntry: entry => { pricingRowsState.cache = entry; },
    getInFlight: () => pricingRowsState.inFlight,
    setInFlight: p => { pricingRowsState.inFlight = p; },
    load: fetchPricingRowsOnce,
  });
}

function fetchPlanIdCached(apiKey) {
  return cachedRefresh({
    what: 'Plan subscription',
    getEntry: () => planFilterCache.get(apiKey),
    setEntry: entry => planFilterCache.set(apiKey, entry),
    getInFlight: () => planFilterInFlight.get(apiKey),
    setInFlight: p => { if (p) planFilterInFlight.set(apiKey, p); else planFilterInFlight.delete(apiKey); },
    load: () => fetchPlanId(apiKey),
  });
}

async function applyPlanFilter(models, apiKey) {
  const visible = models.filter(model => !model.hidden);
  if (!CFG.useProviderModelsWithPlanFilter || !apiKey) return visible;
  const plan = await fetchPlanIdCached(apiKey);
  if (!plan.ok || !plan.data) return visible;
  const pricing = await fetchPricingRows();
  if (!pricing.ok) return visible;
  return filterModelsByPlan(visible, plan.data, pricing.data);
}

// 列表和版本始终作为同一个快照更新。刷新失败时保留旧快照和刷新时间。
let modelCatalog = null;

async function fetchModels(apiKey) {
  const cached = modelCatalog;
  if (cached && Date.now() - cached.fetchedAt < CFG.modelRefreshIntervalMs) {
    return applyPlanFilter(cached.models, apiKey);
  }
  if (!apiKey || !CFG.useProviderModels) return applyPlanFilter(MODELS, apiKey);

  // 目录接口使用匿名请求。仅当本地有对应的有效列表时才发送条件头。
  const fetchCatalog = (version) => upstreamFetch(`${CFG.apiBase}/provider/v1/models?view=client`, {
    headers: { accept: 'application/json', ...(version ? { 'if-none-match': `"${version}"` } : {}) },
    signal: AbortSignal.timeout(10000),
  });

  try {
    let response = await fetchCatalog(cached?.version);
    if (response.status === 304) {
      if (cached) {
        // 并发刷新可能已经写入另一版目录，不能让旧响应覆盖新快照。
        if (modelCatalog === cached) cached.fetchedAt = Date.now();
        return applyPlanFilter(modelCatalog.models, apiKey);
      }
      response = await fetchCatalog();
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    const version = data?.catalogVersion;
    // 版本用作带双引号的 ETag，不能含引号、空白或控制字符。
    if (typeof version !== 'string' || !/^[\x21\x23-\x7e]+$/.test(version)) {
      throw new Error('Invalid catalog version');
    }
    if (!Array.isArray(data.data) || !data.data.length ||
        data.data.some(m => typeof m?.id !== 'string' || !m.id.trim())) {
      throw new Error('Empty or invalid model list');
    }
    const models = data.data.map(m => ({ id: m.id, name: m.name || m.id, hidden: m.hidden === true }));
    if (modelCatalog !== cached) return applyPlanFilter(modelCatalog.models, apiKey);
    modelCatalog = { models, version, fetchedAt: Date.now() };
    log('info', 'Fetched models from Provider API', { count: models.length, catalogVersion: version });
    return applyPlanFilter(models, apiKey);
  } catch (e) {
    log('warn', 'Provider models fetch failed', {
      error: e.message, fallback: modelCatalog ? 'cached' : 'hardcoded',
    });
    return applyPlanFilter(modelCatalog?.models ?? MODELS, apiKey);
  }
}

/**
 * 一键刷新(管理界面):逐把启用的上游密钥试探 /provider/v1/models,
 * 首把成功即更新动态缓存。全部失败(如 Go 套餐 403)返回内置清单与原因。
 */
async function refreshModels() {
  try {
    const ups = (await listUpstreamKeys()).filter(k => k.status === 'active');
    let lastStatus = null;
    for (const k of ups) {
      const full = await getUpstreamKeyById(k.id);
      if (!full) continue;
      try {
        const response = await upstreamFetch(`${CFG.apiBase}/provider/v1/models?view=client`, {
          headers: {
            'Authorization': `Bearer ${full.api_key}`,
            'User-Agent': 'cli',
            'x-cli-environment': 'production',
            'x-cli-surface': 'cli',
            'x-command-code-version': getClientVersion(),
            'accept': 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        });
        lastStatus = response.status;
        if (response.ok) {
          const data = await response.json();
          const version = data?.catalogVersion;
          if (Array.isArray(data?.data) && data.data.length &&
              data.data.every(m => typeof m?.id === 'string' && m.id.trim()) &&
              typeof version === 'string' && /^[\x21\x23-\x7e]+$/.test(version)) {
            const models = data.data.map(m => ({ id: m.id, name: m.name || m.id, hidden: m.hidden === true }));
            const visibleCount = models.filter(model => !model.hidden).length;
            modelCatalog = { models, version, fetchedAt: Date.now() };
            log('info', 'Models refreshed from Provider API', { count: visibleCount, hidden: models.length - visibleCount, keyId: k.id, catalogVersion: version });
            return { source: 'upstream', count: visibleCount };
          }
        }
      } catch (e) {
        lastStatus = 0;
        log('warn', 'Models refresh key failed', { keyId: k.id, error: e.message });
      }
    }
    const reason = ups.length === 0
      ? '没有已启用的上游密钥,请先在密钥管理中导入'
      : `上游拒绝了动态列表请求(HTTP ${lastStatus},Go 套餐不支持),已展示内置权威清单(${MODELS.length} 个)`;
    return { source: 'builtin', count: MODELS.length, reason };
  } catch (e) {
    return { source: 'builtin', count: MODELS.length, reason: e.message };
  }
}

export { MODELS, fetchModels, refreshModels };
