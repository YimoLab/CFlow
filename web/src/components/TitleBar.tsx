// 自绘窗口标题栏(仅非 macOS 桌面端)。
// Windows 风格:左侧应用图标 + CFlow,右上角最小化/最大化/关闭;
// 仿 macOS 风格:左上角红黄绿交通灯 + 居中标题。
// 当前窗口用哪种风格由主进程启动时读 config.json 的 titlebarStyle 决定,
// 经 preload 的 desktop.windowChrome 同步告知页面;macOS 始终用系统原生标题栏。
import { useEffect, useState } from 'react';
import { desktop } from '../desktop';

export type TitlebarChrome = 'windows' | 'mac';

/** 当前窗口是否使用自绘标题栏;浏览器页面 / macOS 原生窗口返回 null(不渲染) */
export function resolveTitlebarChrome(): TitlebarChrome | null {
  if (!desktop) return null;
  // macOS 永远使用系统原生标题栏,即使配置文件里残留了别的值也忽略
  if (desktop.platform === 'darwin') return null;
  if (desktop.windowChrome === 'mac') return 'mac';
  if (desktop.windowChrome === 'windows') return 'windows';
  return null;
}

function MinimizeGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M1 6h10" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

function MaximizeGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="9" height="9" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

function RestoreGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3.5 3V1.5h7v7H9" stroke="currentColor" strokeWidth="1.1" />
      <rect x="1.5" y="3.5" width="7.5" height="7.5" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

function CloseGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

// 仿 macOS 交通灯悬停时显示的符号（与系统一致：叉 / 横线 / 对角双三角）
function MacCloseGlyph() {
  return (
    <svg className="ccp-traffic__glyph" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 2.2l5.8 5.6M7.8 2.2L2 7.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function MacMinimizeGlyph() {
  return (
    <svg className="ccp-traffic__glyph" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1.5 5h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function MacFullscreenGlyph({ exit }: { exit?: boolean }) {
  return (
    <svg className="ccp-traffic__glyph" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      {exit ? (
        <>
          <path d="M5 0.8V4.5H0.8z" fill="currentColor" />
          <path d="M9.2 5.1H5.1V9.2z" fill="currentColor" />
        </>
      ) : (
        <>
          <path d="M1 1h7L1 8z" fill="currentColor" />
          <path d="M9 9H2L9 2z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export function TitleBar({ variant }: { variant: TitlebarChrome }) {
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    let alive = true;
    desktop?.getWindowState?.().then(s => {
      if (alive) { setMaximized(!!s.maximized); setFullscreen(!!s.fullscreen); }
    }).catch(() => {});
    const off = desktop?.onWindowState?.(s => { setMaximized(!!s.maximized); setFullscreen(!!s.fullscreen); });
    return () => { alive = false; off?.(); };
  }, []);
  const isRestored = maximized || fullscreen; // 最大化或全屏时都显示「还原」双框图标

  const minimize = () => desktop?.windowMinimize();
  const toggleMaximize = () => desktop?.windowToggleMaximize();
  const close = () => desktop?.windowClose();

  if (variant === 'mac') {
    // 仿 macOS:左上角交通灯;符号平时隐藏,鼠标移入整组时显示(与 macOS 一致)
    return (
      <header className="ccp-titlebar ccp-titlebar--mac">
        <div className="ccp-traffic" role="group" aria-label="窗口控制">
          <button
            type="button" className="ccp-traffic__dot ccp-traffic__dot--close"
            aria-label="关闭" title="关闭" onClick={close}>
            <MacCloseGlyph />
          </button>
          <button
            type="button" className="ccp-traffic__dot ccp-traffic__dot--min"
            aria-label="最小化" title="最小化" onClick={minimize}>
            <MacMinimizeGlyph />
          </button>
          <button
            type="button" className="ccp-traffic__dot ccp-traffic__dot--max"
            aria-label={isRestored ? '还原' : '最大化'} title={isRestored ? '还原' : '最大化'} onClick={toggleMaximize}>
            <MacFullscreenGlyph exit={isRestored} />
          </button>
        </div>
        <span className="ccp-titlebar__title ccp-titlebar__title--center">CFlow</span>
      </header>
    );
  }

  // Windows 风格:左侧品牌,右侧最小化 / 最大化或还原 / 关闭
  return (
    <header className="ccp-titlebar ccp-titlebar--windows">
      <div className="ccp-titlebar__brand">
        <img src="/logo.svg" alt="" className="ccp-titlebar__mark" draggable={false} />
        <span className="ccp-titlebar__title">CFlow</span>
      </div>
      <div className="ccp-win-controls" role="group" aria-label="窗口控制">
        <button type="button" className="ccp-win-btn" aria-label="最小化" title="最小化" onClick={minimize}>
          <MinimizeGlyph />
        </button>
        <button
          type="button" className="ccp-win-btn"
          aria-label={isRestored ? '还原' : '最大化'} title={isRestored ? '还原' : '最大化'} onClick={toggleMaximize}>
          {isRestored ? <RestoreGlyph /> : <MaximizeGlyph />}
        </button>
        <button
          type="button" className="ccp-win-btn ccp-win-btn--close"
          aria-label="关闭" title="关闭" onClick={close}>
          <CloseGlyph />
        </button>
      </div>
    </header>
  );
}
