// 版本更新提醒：用鉴枢设计系统的 Modal 替代顶栏下方的提示条。
// 桌面版由 Electron 桥推送更新状态；Docker 部署由服务端查询 GitHub Releases。
// 提醒只负责引导，真正的下载/重启或手动升级仍在设置页的「软件更新」卡里完成。
import {
  useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowUpCircle, X } from 'lucide-react';
import { fetchUpdateCheck, type UpdateCheckResult } from '../api';
import { desktop, type DesktopUpdateState } from '../desktop';

const DISMISS_KEY = 'ccp-update-dismissed';
const DOCKER_DISMISS_KEY = 'ccp-docker-update-dismissed';
// 与鉴枢设计系统的浮层关闭节奏一致：挂 is-closing 播完退场动画后再卸载。
const CLOSE_MS = 190;

type Notice = {
  kind: 'desktop' | 'docker';
  version: string;
  currentVersion: string;
  autoUpdate: boolean;
  ready: boolean;
};

function readDismissed(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}

function storeDismissed(key: string, version: string) {
  try { localStorage.setItem(key, version); } catch { /* 私密模式等存储不可用 */ }
}

function clearDismissed(key: string) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

function UpdateDialog({ notice, closing, onDismiss, onAction }: {
  notice: Notice;
  closing: boolean;
  onDismiss: () => void;
  onAction: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const title = notice.kind === 'desktop' && notice.ready ? '更新已准备就绪' : '发现新版本';
  const desc = `CFlow v${notice.version} 已发布，当前版本为 v${notice.currentVersion}。`;

  // 焦点进入弹窗；关闭后归还给打开前的元素（鉴枢 ModalShell 约定）。
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      const target = root.querySelector<HTMLElement>('[data-autofocus]')
        ?? root.querySelector<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        ?? root;
      target.focus();
    }, 30);
    return () => {
      window.clearTimeout(timer);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onDismiss();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onDismiss]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const root = rootRef.current;
    if (!root) return;
    const list = Array.from(root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter(el => el.offsetParent !== null || el === document.activeElement);
    if (!list.length) {
      e.preventDefault();
      root.focus();
      return;
    }
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const layer = document.getElementById('overlay-layer');
  if (!layer) return null;

  const ready = notice.kind === 'desktop' && notice.ready;
  const alertTitle = notice.kind === 'docker'
    ? 'Docker 部署需手动更新镜像'
    : ready
      ? '新版本已下载完成'
      : notice.autoUpdate ? '自动更新已开启' : '前往设置确认更新';
  const alertLines = notice.kind === 'docker'
    ? ['前往设置的「软件更新」复制升级命令。', '在宿主机拉取新镜像并重建容器，已有数据会保留。']
    : ready
      ? ['前往设置确认重启，即可完成本次更新。']
      : notice.autoUpdate
        ? ['新版本会在后台下载，完成后前往设置重启即可。']
        : ['前往设置查看更新说明，确认后即可下载新版本。'];

  return createPortal(
    <>
      <div
        className={`anx-scrim${closing ? ' is-closing' : ''}`}
        data-scrim
        onClick={onDismiss}
      />
      <div
        ref={rootRef}
        className={`anx-modal anx-modal--sm${closing ? ' is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="anx-modal__head">
          <div className="anx-modal__head-text">
            <h2 id={titleId} className="anx-modal__title">{title}</h2>
            <p id={descId} className="anx-modal__desc">{desc}</p>
          </div>
          <button
            type="button"
            className="anx-iconbtn anx-modal__close"
            aria-label="关闭更新提示"
            onClick={onDismiss}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="anx-modal__body">
          <div className={`anx-alert ${ready ? 'anx-alert--ok' : 'anx-alert--info'}`}>
            <ArrowUpCircle aria-hidden="true" />
            <div className="anx-alert__body">
              <p className="anx-alert__title">{alertTitle}</p>
              {alertLines.map(line => <p key={line} className="anx-alert__text">{line}</p>)}
            </div>
          </div>
        </div>
        <div className="anx-modal__foot">
          <button type="button" className="anx-btn anx-btn--ghost" onClick={onDismiss}>暂不更新</button>
          <button type="button" className="anx-btn anx-btn--primary" data-autofocus onClick={onAction}>
            {notice.kind === 'docker' ? '查看更新方法' : '前往更新'}
          </button>
        </div>
      </div>
    </>,
    layer,
  );
}

export function UpdateNotice({ dockerDeployment = false }: { dockerDeployment?: boolean }) {
  const navigate = useNavigate();
  const [desktopState, setDesktopState] = useState<DesktopUpdateState | null>(null);
  const [dockerState, setDockerState] = useState<UpdateCheckResult | null>(null);
  const [desktopDismissed, setDesktopDismissed] = useState(() => readDismissed(DISMISS_KEY));
  const [dockerDismissed, setDockerDismissed] = useState(() => readDismissed(DOCKER_DISMISS_KEY));
  // 点击「前往更新」只在本会话隐藏，用户去设置页处理；未更新就下次启动再提醒。
  const [sessionHidden, setSessionHidden] = useState('');
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
  }, []);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    desktop.getUpdateState().then(s => { if (alive) setDesktopState(s); }).catch(() => {});
    const off = desktop.onUpdateState(s => {
      if (!alive) return;
      if (s.updatedTo) {
        clearDismissed(DISMISS_KEY);
        setDesktopDismissed('');
        setSessionHidden('');
      }
      setDesktopState(s);
    });
    return () => { alive = false; off(); };
  }, []);

  useEffect(() => {
    if (desktop || !dockerDeployment) return;
    let alive = true;
    const load = () => fetchUpdateCheck().then(s => { if (alive) setDockerState(s); }).catch(() => {});
    load();
    const timer = window.setInterval(load, 30 * 60 * 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [dockerDeployment]);

  let notice: Notice | null = null;
  if (desktop) {
    const s = desktopState;
    if (s && (s.status === 'available' || s.status === 'ready') && s.latestVersion
      && s.latestVersion !== desktopDismissed && s.latestVersion !== sessionHidden) {
      notice = {
        kind: 'desktop',
        version: s.latestVersion,
        currentVersion: s.currentVersion,
        autoUpdate: !!s.autoUpdate,
        ready: s.status === 'ready',
      };
    }
  } else if (dockerDeployment) {
    const s = dockerState;
    if (s?.hasUpdate && s.latestVersion
      && s.latestVersion !== dockerDismissed && s.latestVersion !== sessionHidden) {
      notice = {
        kind: 'docker',
        version: s.latestVersion,
        currentVersion: s.currentVersion,
        autoUpdate: false,
        ready: false,
      };
    }
  }

  const noticeRef = useRef<Notice | null>(null);
  noticeRef.current = notice;
  const noticeKey = notice ? `${notice.kind}:${notice.version}` : '';
  useEffect(() => {
    closingRef.current = false;
    setClosing(false);
  }, [noticeKey]);

  const finish = useCallback((mode: 'dismiss' | 'action') => {
    const target = noticeRef.current;
    if (!target || closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      if (mode === 'action') {
        setSessionHidden(target.version);
        navigate('/settings');
      } else {
        const key = target.kind === 'desktop' ? DISMISS_KEY : DOCKER_DISMISS_KEY;
        storeDismissed(key, target.version);
        if (target.kind === 'desktop') setDesktopDismissed(target.version);
        else setDockerDismissed(target.version);
      }
      closingRef.current = false;
      setClosing(false);
    }, CLOSE_MS);
  }, [navigate]);
  const dismiss = useCallback(() => finish('dismiss'), [finish]);
  const act = useCallback(() => finish('action'), [finish]);

  if (!notice) return null;
  return <UpdateDialog notice={notice} closing={closing} onDismiss={dismiss} onAction={act} />;
}
