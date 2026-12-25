// Docker / Web 部署的版本更新提示:服务端向 GitHub Releases 查询最新稳定版。
// 优先读 Release 附带的 latest.json 静态清单,读不到再回退 GitHub API。
// 容器里的程序不能自替换,这里只负责报告「有新版本」,由用户手动更新镜像。
import { existsSync } from 'node:fs';

export const RELEASE_REPO = 'YimoLab/CFlow';
export const RELEASE_PAGE = `https://github.com/${RELEASE_REPO}/releases/latest`;
export const LATEST_MANIFEST = `https://github.com/${RELEASE_REPO}/releases/latest/download/latest.json`;
const API_LATEST = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
const CACHE_TTL_MS = 30 * 60 * 1000; // 成功结果缓存 30 分钟:优先 latest.json,回退 GitHub API 未认证限额 60 次/h
const ERROR_TTL_MS = 60 * 1000; // 失败结果只缓存 1 分钟,方便用户手动重试

/** 部署形态:官方 Dockerfile 会设 CCP_DEPLOYMENT=docker;也兜底识别常见容器标记文件。 */
export function deploymentKind() {
  if (process.env.CCP_DEPLOYMENT === 'docker') return 'docker';
  try {
    if (existsSync('/.dockerenv') || existsSync('/run/.containerenv')) return 'docker';
  } catch {}
  return 'node';
}

/** 'v0.2.14' / '0.2.14-beta.1' → 可比较版本对象;解析失败返回 null。 */
export function parseVersion(tag) {
  if (typeof tag !== 'string') return null;
  const m = tag.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? '' };
}

/** 语义化比较:a>b → 1,相等 → 0,a<b → -1;解析失败返回 null(不据此报更新)。 */
export function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return null;
  for (const k of ['major', 'minor', 'patch']) {
    if (va[k] !== vb[k]) return va[k] > vb[k] ? 1 : -1;
  }
  if (va.pre === vb.pre) return 0;
  if (!va.pre) return 1;
  if (!vb.pre) return -1;
  const pa = va.pre.split('.');
  const pb = vb.pre.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i]; const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x); const yn = /^\d+$/.test(y);
    if (xn && yn) { if (+x !== +y) return +x > +y ? 1 : -1; }
    else if (xn !== yn) return xn ? -1 : 1;
    else if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/** latest.json 的字段 → release-check 的结果字段;格式不对返回 null(交给 API 回退)。 */
export function releaseFromManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  const latestVersion = String(manifest.version ?? '').trim().replace(/^v/i, '');
  if (!parseVersion(latestVersion)) return null;
  return {
    latestVersion,
    releaseUrl: typeof manifest.releaseUrl === 'string' && manifest.releaseUrl ? manifest.releaseUrl : RELEASE_PAGE,
    notes: typeof manifest.notes === 'string' ? manifest.notes.slice(0, 8000) : '',
    publishedAt: typeof manifest.publishedAt === 'string' ? manifest.publishedAt : null,
  };
}

export function createReleaseChecker({
  currentVersion,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = Date.now,
  ttlMs = CACHE_TTL_MS,
  errorTtlMs = ERROR_TTL_MS,
} = {}) {
  let cached = null;
  let inFlight = null;

  async function run() {
    const checkedAt = now();
    try {
      try {
        const manifestRes = await fetchImpl(LATEST_MANIFEST, {
          headers: { accept: 'application/json', 'user-agent': 'CFlow-version-check' },
          signal: AbortSignal.timeout(15000),
        });
        if (manifestRes.ok) {
          const m = releaseFromManifest(await manifestRes.json());
          if (m) {
            const cmp = compareVersions(m.latestVersion, currentVersion);
            return {
              currentVersion: currentVersion ?? null,
              latestVersion: m.latestVersion,
              hasUpdate: cmp !== null && cmp > 0,
              releaseUrl: m.releaseUrl,
              notes: m.notes,
              publishedAt: m.publishedAt,
              checkedAt,
              error: null,
            };
          }
        }
      } catch { /* latest.json 取不到:回退下面的 GitHub API */ }

      const res = await fetchImpl(API_LATEST, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'CFlow-version-check' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        if (res.status === 403) throw new Error('GitHub API 访问受限(可能触发了限流),请稍后再试');
        if (res.status === 404) throw new Error('未找到 GitHub 发布信息(HTTP 404)');
        throw new Error(`检查更新失败:GitHub API 返回 HTTP ${res.status}`);
      }
      const data = await res.json();
      const latestVersion = String(data?.tag_name ?? '').trim().replace(/^v/i, '');
      if (!parseVersion(latestVersion)) throw new Error('检查更新失败:最新版本号格式异常');
      const cmp = compareVersions(latestVersion, currentVersion);
      return {
        currentVersion: currentVersion ?? null,
        latestVersion,
        hasUpdate: cmp !== null && cmp > 0,
        releaseUrl: typeof data.html_url === 'string' && data.html_url ? data.html_url : RELEASE_PAGE,
        notes: typeof data.body === 'string' ? data.body.slice(0, 8000) : '',
        publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
        checkedAt,
        error: null,
      };
    } catch (e) {
      return {
        currentVersion: currentVersion ?? null,
        latestVersion: null,
        hasUpdate: false,
        releaseUrl: null,
        notes: null,
        publishedAt: null,
        checkedAt,
        error: e?.name === 'TimeoutError' ? '检查更新超时,请稍后再试' : (e?.message || '检查更新失败'),
      };
    }
  }

  async function check(force = false) {
    if (!force && cached && cached.expiresAt > now()) return cached.value;
    if (inFlight) return inFlight;
    inFlight = run().then(value => {
      cached = { value, expiresAt: now() + (value.error ? errorTtlMs : ttlMs) };
      return value;
    }).finally(() => { inFlight = null; });
    return inFlight;
  }

  return { check };
}
