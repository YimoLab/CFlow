// 「软件更新」卡 · Docker 部署版:由服务端查询 GitHub Releases 最新版本,
// 只提示、不自动更新(容器里的程序不能自替换),用户按提示手动更新镜像。
import { useEffect, useState } from 'react';
import { fetchUpdateCheck, type UpdateCheckResult } from '../api';
import { Badge, Button, Card, CardBody, CardHeader, toast } from '../ui';

const UPDATE_CMD = 'docker compose pull && docker compose up -d';

export function DockerUpdateCard() {
  const [st, setSt] = useState<UpdateCheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async (force: boolean) => {
    setBusy(true); setErr('');
    try { setSt(await fetchUpdateCheck(force, 'manual')); }
    catch (e) { setErr((e as Error).message || '检查更新失败'); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    let alive = true;
    fetchUpdateCheck(false, 'manual').then(s => { if (alive) setSt(s); })
      .catch(e => { if (alive) setErr((e as Error).message || '检查更新失败'); });
    return () => { alive = false; };
  }, []);

  const copyCmd = () => {
    navigator.clipboard?.writeText(UPDATE_CMD).then(
      () => toast('ok', '已复制更新命令'),
      () => toast('err', '复制失败,请手动复制'),
    );
  };

  return (
    <Card>
      <CardHeader title="软件更新" extra={<span className="text-xs text-txt3">Docker 部署 · 手动更新镜像</span>} />
      <CardBody className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-sm">
          <span className="text-txt2">当前版本 <span className="tnum font-semibold text-txt">v{st?.currentVersion ?? '…'}</span></span>
          <span className="text-txt2">最新版本{' '}
            {busy ? <span className="text-txt3">检查中…</span>
              : st?.latestVersion ? <span className={`tnum font-semibold ${st.hasUpdate ? 'text-accent' : 'text-ok'}`}>v{st.latestVersion}</span>
                : <span className="text-txt3">{st?.error ? '—' : '尚未检查'}</span>}
          </span>
          {st && !st.error && !st.hasUpdate && <Badge kind="ok">已是最新版本</Badge>}
          {st?.hasUpdate && <Badge kind="warn">发现新版本</Badge>}
        </div>

        {st?.hasUpdate && (
          <div className="mb-3 rounded-lg border border-accent/30 bg-accent-dim px-3 py-2.5 text-xs leading-relaxed text-txt">
            <div>发现新版本 <span className="tnum font-semibold">v{st.latestVersion}</span>。Docker 部署不支持自动更新,请在宿主机 <span className="tnum">docker-compose.yml</span> 所在目录执行:</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <code className="tnum rounded bg-bg px-2 py-1 text-[11px] text-txt">{UPDATE_CMD}</code>
              <Button size="sm" onClick={copyCmd}>复制命令</Button>
              {st.releaseUrl && <Button size="sm" variant="ghost" onClick={() => window.open(st.releaseUrl!, '_blank', 'noopener,noreferrer')}>查看发布页</Button>}
            </div>
            <div className="mt-1 text-txt3">数据在 ./data,升级重建不会丢数据;源码构建请用 git pull &amp;&amp; docker compose up -d --build。</div>
          </div>
        )}

        {st?.hasUpdate && st.notes && (
          <div className="mb-3 max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg px-3 py-2.5 text-xs leading-relaxed text-txt2">
            {st.notes}
          </div>
        )}

        {(err || st?.error) && <div className="mb-3 rounded-lg border border-err/30 bg-err/10 px-3 py-2 text-xs text-err">{err || st?.error}</div>}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" loading={busy} onClick={() => void load(true)}>检查更新</Button>
          <span className="text-xs text-txt3">只提示,不会自动更新镜像。</span>
        </div>
      </CardBody>
    </Card>
  );
}
