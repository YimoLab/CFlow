// 桌面版桥接(issue #11):页面跑在反代服务上,Electron 打开时由 preload
// 注入 window.ccpDesktop(更新检查/下载/重启更新);浏览器/容器部署没有此对象,
// 一切桌面专属 UI 依 desktop 桥是否存在自行退隐。
export interface DesktopUpdateState {
  supported: boolean;
  canSelfUpdate: boolean; // Windows 打包版才支持一键「重启以更新」
  platform: string;
  currentVersion: string;
  autoUpdate: boolean;    // 可选:有新版自动下载并重启安装(默认关)
  manualCheck?: boolean;   // 最近一次检查由设置页手动触发:不弹全局更新弹窗
  status: 'idle' | 'checking' | 'uptodate' | 'available' | 'downloading' | 'ready' | 'applying';
  checkedAt: number | null;
  latestVersion: string | null;
  releaseUrl: string | null;
  notes: string | null;
  asset: { kind: string; name: string; url: string; size: number; digest: string } | null;
  progress: number | null; // 下载进度 0-1
  error: string | null;
  updatedTo?: string;      // 仅一次性广播:更新后首次健康启动
}

/** 当前窗口的标题栏方案:仅 Windows/非 macOS 自绘('windows' | 'mac');macOS 用系统原生 'native' */
export type WindowChrome = 'windows' | 'mac' | 'native';
export interface DesktopWindowState { maximized: boolean; fullscreen: boolean; }

export interface CcpDesktop {
  isDesktop: true;
  platform: string;
  windowChrome: WindowChrome;
  windowMinimize(): void;
  windowToggleMaximize(): void;
  windowClose(): void;
  getWindowState(): Promise<DesktopWindowState>;
  onWindowState(cb: (s: DesktopWindowState) => void): () => void;
  restartApp(): Promise<void>;
  getUpdateState(): Promise<DesktopUpdateState>;
  checkUpdate(): Promise<DesktopUpdateState>;
  downloadUpdate(): Promise<DesktopUpdateState>;
  applyUpdate(): Promise<boolean>;
  setAutoUpdate(enabled: boolean): Promise<DesktopUpdateState>;
  revealDownload(): Promise<void>;
  openReleasePage(): Promise<void>;
  onUpdateState(cb: (s: DesktopUpdateState) => void): () => void;
}

declare global {
  interface Window { ccpDesktop?: CcpDesktop }
}

export const desktop = typeof window !== 'undefined' ? window.ccpDesktop : undefined;
