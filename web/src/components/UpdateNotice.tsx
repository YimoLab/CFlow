// 版本更新提醒：用鉴枢设计系统的 Modal 替代顶栏下方的提示条。
// 桌面版由 Electron 桥推送更新状态；Docker 部署由服务端查询 GitHub Releases。
// 桌面版的「前往更新」直接启动下载/应用更新；Docker 部署去设置页看升级方法。
import {
  useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowUpCircle, X } from 'lucide-react';
import { fetchUpdateCheck, subscribeUpdateCheck, type UpdateCheckResult } from '../api';
import { desktop, type DesktopUpdateState } from '../desktop';

const DISMISS_KEY = 'ccp-update-dismissed';
const DOCKER_DISMISS_KEY = 'ccp-docker-update-dismissed';
// 与鉴枢设计系统的浮层关闭节奏一致：挂 is-closing 播完退场动画后再卸载。
const CLOSE_MS = 190;
// 启动后稍等页面稳定再自动检查；此后每 30 分钟自动检查一次。
const STARTUP_CHECK_DELAY_MS = 5_000;
const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;

type Notice = {
  kind: 'desktop' | 'docker';
  version: string;
  currentVersion: string;
  autoUpdate: boolean;
  ready: boolean;
  canSelfUpdate: boolean;
  canDownload: boolean;
  error: string;
  notes: string;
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

function NoteText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
        const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
        if (link) return <a key={i} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
        if (/^https?:\/\//.test(part)) return <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

function UpdateNotes({ notes }: { notes: string }) {
  const lines = notes.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  return (
    <section className="ccp-update-notes" aria-label="版本更新内容">
      <h3 className="ccp-update-notes__title">版本更新内容</h3>
      <div className="ccp-update-notes__body">
        {lines.map((line, i) => {
          const heading = line.match(/^#{1,6}\s+(.*)$/);
          const item = line.match(/^[-*+]\s+(.*)$/);
          if (heading) return <p key={i} className="ccp-update-notes__heading"><NoteText text={heading[1]} /></p>;
          if (item) return <p key={i} className="ccp-update-notes__item"><NoteText text={item[1]} /></p>;
          return <p key={i} className="ccp-update-notes__line"><NoteText text={line} /></p>;
        })}
      </div>
    </section>
  );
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
          {notice.kind === 'docker' && (
            <div className={`anx-alert ${ready ? 'anx-alert--ok' : 'anx-alert--info'}`}>
              <ArrowUpCircle aria-hidden="true" />
              <div className="anx-alert__body">
                <p className="anx-alert__title">{alertTitle}</p>
                {alertLines.map(line => <p key={line} className="anx-alert__text">{line}</p>)}
              </div>
            </div>
          )}
          <UpdateNotes notes={notice.notes} />
          {notice.kind === 'desktop' && notice.error && (
            <div className="anx-alert anx-alert--danger ccp-update-error" role="alert">
              <div className="anx-alert__body"><p className="anx-alert__text">{notice.error}</p></div>
            </div>
          )}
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
  // Docker 部署的「查看更新方法」仍在本会话隐藏并去设置页；桌面版直接执行更新动作。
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
    const unsubscribe = subscribeUpdateCheck((s, source) => {
      // 只有自动检查（启动 / 定时）才驱动弹窗；设置页手动「检查更新」不应弹。
      if (alive && source === 'auto') setDockerState(s);
    });
    const load = (force = false) => { void fetchUpdateCheck(force, 'auto').catch(() => {}); };
    const startup = window.setTimeout(() => load(true), STARTUP_CHECK_DELAY_MS);
    const timer = window.setInterval(() => load(false), AUTO_CHECK_INTERVAL_MS);
    return () => { alive = false; window.clearTimeout(startup); window.clearInterval(timer); unsubscribe(); };
  }, [dockerDeployment]);

  let notice: Notice | null = null;
  if (desktop) {
    const s = desktopState;
    if (s && (s.status === 'available' || s.status === 'ready') && s.latestVersion
      && !s.manualCheck
      && s.latestVersion !== desktopDismissed && s.latestVersion !== sessionHidden) {
      notice = {
        kind: 'desktop',
        version: s.latestVersion,
        currentVersion: s.currentVersion,
        autoUpdate: !!s.autoUpdate,
        ready: s.status === 'ready',
        canSelfUpdate: !!s.canSelfUpdate,
        canDownload: !!s.asset?.url,
        error: s.error ?? '',
        notes: typeof s.notes === 'string' ? s.notes : '',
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
        canSelfUpdate: false,
        canDownload: false,
        error: '',
        notes: typeof s.notes === 'string' ? s.notes : '',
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
  const act = useCallback(() => {
    const target = noticeRef.current;
    if (!target || closingRef.current) return;
    if (target.kind === 'docker') { finish('action'); return; }
    if (target.ready) {
      if (target.canSelfUpdate) void desktop?.applyUpdate();
      else void desktop?.revealDownload();
      return;
    }
    if (target.canDownload) void desktop?.downloadUpdate();
    else void desktop?.openReleasePage();
  }, [finish]);

  if (!notice) return null;
  return <UpdateDialog notice={notice} closing={closing} onDismiss={dismiss} onAction={act} />;
}
