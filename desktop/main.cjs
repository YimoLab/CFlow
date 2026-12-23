// CFlow 桌面版主进程(Electron)。
// 职责:单实例 → 端口扫描 → 以子进程(ELECTRON_RUN_AS_NODE)
// 启动反代服务(esbuild 单文件 bundle)→ 等 /health → 打开管理界面窗口 + 托盘常驻。
// 服务与界面代码与命令行版完全同一份产物,桌面壳只做进程管理与窗口。
const { app, BrowserWindow, Tray, Menu, dialog, nativeImage, Notification, shell, ipcMain } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { createUpdater, buildStartProcessScript } = require('./updater.cjs');

const isSmoke = process.argv.includes('--smoke');
const PRODUCT = 'CFlow';

// ── 路径 ────────────────────────────────────────────────────
const dataDir = path.join(app.getPath('userData'), 'data');
const serverBundle = app.isPackaged
  ? path.join(process.resourcesPath, 'cflow.mjs')
  : path.join(__dirname, '..', 'dist', 'cflow.mjs');
const iconPath = app.isPackaged
  ? path.join(process.resourcesPath, 'icon.png')
  : path.join(__dirname, 'build', 'icon.png');

// ── 单实例 ─────────────────────────────────────────────────
if (!app.requestSingleInstanceLock()) {
  console.error('已有实例在运行');
  app.quit();
}

// ── 端口:配置首选,占用则向后扫描 ────────────────────────────
function readConfig() {
  try { return JSON.parse(readFileSync(path.join(dataDir, 'config.json'), 'utf-8')); }
  catch { /* 首启无配置 */ }
  return {};
}

function readPreferredPort() {
  const p = Number(readConfig().port);
  if (Number.isInteger(p) && p >= 1 && p <= 65535) return p;
  return 3050;
}

// 监听地址随配置(issue #2):此前无条件注入 HOST=127.0.0.1,把 config.json
// 里的 host(如 0.0.0.0/局域网 IP)整个覆盖掉,局域网设备永远访问不到。
function readPreferredHost() {
  const h = typeof readConfig().host === 'string' ? readConfig().host.trim() : '';
  return h || '127.0.0.1';
}

// 标题栏风格(仅非 macOS 生效):auto/windows → Windows 自绘(右上角按钮),
// mac → 仿 macOS 交通灯。macOS 永远使用系统原生标题栏,不读取此设置。
function resolveWindowChrome() {
  if (process.platform === 'darwin') return 'native';
  return readConfig().titlebarStyle === 'mac' ? 'mac' : 'windows';
}

// 管理窗口/探活连接用的地址:通配监听(0.0.0.0/::)含回环,连 127.0.0.1 即可;
// 绑定到具体 IP 时只能连该 IP;裸 IPv6 字面量要加方括号才能进 URL。
function uiHostOf(host) {
  if (host === '0.0.0.0' || host === '::' || host === '[::]') return '127.0.0.1';
  if (host.includes(':') && !host.startsWith('[')) return `[${host}]`;
  return host;
}

function probePort(port, host) {
  return new Promise(resolve => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}

async function pickPort(host) {
  const base = readPreferredPort();
  for (let p = base; p < base + 20; p++) {
    if (await probePort(p, host)) return p;
  }
  throw new Error(`端口 ${base}~${base + 19} 均被占用`);
}

// ── 服务子进程 ─────────────────────────────
let serverChild = null;
let serverPort = null;

function startServer(port, host) {
  mkdirSync(dataDir, { recursive: true });
  if (!existsSync(serverBundle)) {
    throw new Error(`未找到服务文件:${serverBundle}(先在项目根执行 npm run bundle 与 npm run build:web)`);
  }
  serverChild = spawn(process.execPath, [serverBundle], {
    env: {
      ...process.env,
      // Electron 二进制以纯 Node 模式运行 bundle(内嵌 Node ≥22.5,node:sqlite 可用)
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(port),
      HOST: host, // 跟随 config.json 的 host(此前硬编码 127.0.0.1,见 issue #2)
      CCP_DATA_DIR: dataDir,
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const tag = `[server:${serverChild.pid}]`;
  serverChild.stdout.on('data', d => process.stdout.write(`${tag} ${d}`));
  serverChild.stderr.on('data', d => process.stderr.write(`${tag} ${d}`));
  serverChild.on('exit', (code) => {
    console.log(`${tag} exited code=${code}`);
    serverChild = null;
  });
}

function stopServer() {
  if (serverChild) { try { serverChild.kill(); } catch { /* 已退出 */ } serverChild = null; }
}

async function waitHealthy(uiHost, port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (serverChild === null) throw new Error('服务进程意外退出,详见日志');
    try {
      const r = await fetch(`http://${uiHost}:${port}/health`);
      if (r.ok) return true;
    } catch { /* 尚未就绪 */ }
    // 探活极廉价,高频轮询把「就绪→开窗」的空转从最长 250ms 压到 60ms
    await new Promise(r => setTimeout(r, 60));
  }
  throw new Error('服务启动超时(/health 未就绪)');
}

// ── 窗口与托盘 ─────────────────────────────────────────────
let win = null;
let tray = null;
// 启动 splash:内联 data: URL,零网络零磁盘,窗口创建即显示。
// 视觉与正式界面同底色(#f3f5f9 + teal 品牌色),服务就绪换页不跳变。
// 品牌图与 docs/logo-black/logo.svg 保持一致（内联以免 splash 额外读盘）。
const SPLASH_LOGO = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1254 1254'><rect x='45' y='55' width='1161' height='1157' rx='250' fill='#000'/><path fill='#fff' d='M864 337 C795 277 716 247 628 247 A394 392 0 1 0 628 1031 Q771 1031 874 930 L790 844 Q720 903 628 903 A262 263 0 1 1 628 377 Q710 377 770 430 Z'/><path fill='#29f6be' d='M597 435 H734 L1000 643 734 850 H597 L840 643 Z'/></svg>";
const SPLASH_URL = 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<!doctype html><meta charset="utf-8"><style>' +
  'html{background:#f3f5f9;overflow:hidden}' +
  '.wrap{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;font:500 13px -apple-system,"PingFang SC",sans-serif;color:#51607a;-webkit-app-region:drag;user-select:none}' +
  '.logo{width:52px;height:52px;border-radius:14px;display:block;box-shadow:0 8px 24px rgba(0,0,0,.22)}' +
  '.spin{width:22px;height:22px;border-radius:50%;border:2.5px solid #c9d3e2;border-top-color:#0d9488;animation:r .8s linear infinite}' +
  '@keyframes r{to{transform:rotate(360deg)}}' +
  '</style><div class="wrap">' +
  '<img class="logo" alt="" src="data:image/svg+xml,' + encodeURIComponent(SPLASH_LOGO) + '">' +
  '<div>CFlow</div><div class="spin"></div><div>服务启动中…</div>' +
  '</div>');

function createWindow() {
  const chrome = resolveWindowChrome();
  const customTitlebar = chrome !== 'native';
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#f3f5f9',
    title: PRODUCT,
    autoHideMenuBar: true,
    // macOS 保持系统原生标题栏;非 macOS 自绘整条标题栏(frame:false)并隐藏系统边框
    ...(customTitlebar ? { frame: false } : { titleBarStyle: 'default' }),
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // 桌面版专有能力(更新检查等)经 preload 暴露;纯 Web/容器部署无此桥
      preload: path.join(__dirname, 'preload.cjs'),
      // 启动时冻结本次窗口采用的标题栏风格:auto/windows|mac(非 macOS),native(macOS)
      additionalArguments: [`--cflow-window-chrome=${chrome}`],
    },
  });
  // 关窗 = 隐藏到托盘,服务保持运行(托盘「退出」才真正结束)
  win.on('close', e => {
    if (!app.isQuitting) { e.preventDefault(); win.hide(); }
  });
  // 最大化/还原时通知自绘标题栏切换按钮图标(双击拖拽区、Win+↑ 等系统手势同样生效)
  const pushWindowState = () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('cflow:window-state-changed', { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
  };
  win.on('maximize', pushWindowState);
  win.on('unmaximize', pushWindowState);
  win.on('enter-full-screen', pushWindowState);
  win.on('leave-full-screen', pushWindowState);
}

/** 打开(或复用)窗口并载入管理界面;服务未就绪时先落 splash。
 *  已载入正式页面的存活窗口只做 show/focus,不重复 loadURL(避免整页刷新)。 */
let appLoaded = false;
function showWindow(uiHost, port) {
  let fresh = false;
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
  } else {
    createWindow();
    fresh = true;
    win.loadURL(SPLASH_URL); // 新建窗口先给 splash,等调用方决定何时载入正式页面
  }
  if (fresh || !appLoaded) {
    appLoaded = true;
    win.loadURL(`http://${uiHost}:${port}/`);
  }
}

function createTray(uiHost, port) {
  if (!existsSync(iconPath)) return;
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  refreshTrayMenu();
  tray.on('click', () => showWindow(uiHost, port));
  // Windows 气泡点击 = 查看新版本 → 打开管理界面(设置页有更新卡片)
  tray.on('balloon-click', () => showWindow(uiHost, port));
}

// ── 更新(issue #11)────────────────────────────────────────
// 默认只提示不静默替换:检查/下载/重启更新由用户在界面上确认;
// 用户可在设置里显式开启「自动更新」(检查→下载→重启全自动,默认关)。
// 托盘仅展示状态与入口;自动检查失败一律静默(不打扰、不弹框)。
let updater = null;
let trayCtx = { uiHost: '127.0.0.1', port: 3050 };

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const { uiHost, port } = trayCtx;
  const st = updater?.state;
  const busy = st && ['checking', 'downloading', 'applying'].includes(st.status);
  const hasNew = st && ['available', 'downloading', 'ready'].includes(st.status);
  const verLabel = hasNew
    ? `发现新版本 v${st.latestVersion}(当前 v${st.currentVersion})`
    : `当前版本 v${st?.currentVersion ?? app.getVersion()}${st?.status === 'uptodate' ? ',已是最新' : ''}`;
  tray.setToolTip(`${PRODUCT} v${st?.currentVersion ?? app.getVersion()}${hasNew ? ' — 有新版本' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开管理界面', click: () => showWindow(uiHost, port) },
    { label: `服务地址 http://${uiHost}:${port}`, enabled: false },
    { type: 'separator' },
    ...(updater ? [
      { label: verLabel, enabled: false },
      { label: busy ? (st.status === 'downloading' ? `下载中 ${Math.round((st.progress ?? 0) * 100)}%` : '更新处理中…') : '检查更新',
        enabled: !busy, click: () => { updater.check(true).catch(() => {}); showWindow(uiHost, port); } },
    ] : []),
    { type: 'separator' },
    { label: '退出', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function broadcastUpdate(state) {
  if (win && !win.isDestroyed()) {
    try { win.webContents.send('ccp:update-state-changed', state); } catch { /* 窗口尚未加载完成 */ }
  }
  refreshTrayMenu();
}

function spawnDetached(cmd, args) {
  if (process.platform === 'win32') {
    // Windows 上不能直接 spawn(..., { detached: true }) 启动 powershell.exe:
    // detached:true 会带 DETACHED_PROCESS,powershell.exe 没有控制台就在读脚本前退出
    // (nodejs/node#51018,实测 exit 0 无日志),「重启以更新」的助手从未启动。
    // 用一次性的 PowerShell 引导 Start-Process:新进程有隐藏控制台,父进程退出后继续跑。
    const script = buildStartProcessScript(cmd, args);
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      stdio: 'ignore', windowsHide: true, timeout: 15000,
    });
    if (r.error) console.error(`[updater] 助手进程启动失败: ${r.error.message}`);
    else if (r.status !== 0) console.error(`[updater] 助手进程启动失败: 引导进程退出码 ${r.status}`);
    return null;
  }
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  // 启动失败(ENOENT 等)是异步 'error':不挂监听会变成主进程未捕获异常
  child.on('error', e => console.error(`[updater] 助手进程启动失败: ${e.message}`));
  child.unref();
  return child;
}

// 更新完成的一次性提示:广播可能早于页面加载(splash 期),先存起来,
// 界面第一次 getUpdateState 时带上;60s 后不再提
let bootUpdatedTo = null;

function setupUpdater() {
  updater = createUpdater({
    app,
    notify: broadcastUpdate,
    getLogger: () => (msg) => console.log(`[updater] ${msg}`),
    spawnDetached,
    quitApp: () => { app.isQuitting = true; stopServer(); app.quit(); },
    shellShowItem: p => shell.showItemInFolder(p),
    onUpdateAvailable: (latest, url) => {
      // 自动检查发现新版:气泡/系统通知点开即进管理界面(设置页有完整更新卡片)
      if (process.platform === 'win32' && tray && !tray.isDestroyed()) {
        tray.displayBalloon({ iconType: 'info', title: PRODUCT, content: `发现新版本 v${latest},点击查看更新说明` });
      } else if (Notification.isSupported()) {
        const n = new Notification({ title: `${PRODUCT} 有新版本`, body: `v${latest} 已发布,点击查看更新说明` });
        n.on('click', () => { if (trayCtx) showWindow(trayCtx.uiHost, trayCtx.port); });
        n.show();
      }
    },
  });
  ipcMain.handle('ccp:update-state', () => ({ ...updater.state, updatedTo: bootUpdatedTo ?? undefined }));
  ipcMain.handle('ccp:update-check', () => updater.check(true));
  ipcMain.handle('ccp:update-download', () => updater.download());
  ipcMain.handle('ccp:update-apply', () => updater.apply());
  ipcMain.handle('ccp:update-set-auto', (_e, enabled) => updater.setAutoUpdate(enabled === true));
  ipcMain.handle('ccp:update-reveal', () => updater.revealDownloaded());
  ipcMain.handle('ccp:update-open-release', () => shell.openExternal(updater.releasePage));
  updater.startAutoCheck(); // 打包后:启动 5s 首查 + 每 6h 轮询,全部静默
}

// ── 自定义窗口标题栏(仅非 macOS) ─────────────────────────────
// 页面上的最小化/最大化/关闭按钮经 preload 发到这里;关闭沿用「隐藏到托盘」策略。
function setupWindowControls() {
  ipcMain.on('cflow:window-minimize', e => {
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  ipcMain.on('cflow:window-toggle-maximize', e => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (w.isFullScreen()) w.setFullScreen(false);
    else if (w.isMaximized()) w.unmaximize();
    else w.maximize();
  });
  ipcMain.on('cflow:window-close', e => {
    BrowserWindow.fromWebContents(e.sender)?.close(); // close 事件里按既有策略隐藏到托盘
  });
  ipcMain.handle('cflow:window-state', e => {
    const w = BrowserWindow.fromWebContents(e.sender);
    return { maximized: !!w?.isMaximized(), fullscreen: !!w?.isFullScreen() };
  });
  // 设置页切换标题栏风格后:重启应用(重新读取 config.json 的 titlebarStyle)
  ipcMain.handle('cflow:app-restart', () => {
    app.relaunch();
    app.isQuitting = true;
    stopServer();
    app.quit();
  });
}

function setupMenu() {
  // 精简菜单:保留编辑快捷键与重载,去掉默认的多余项
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: '编辑',
      submenu: [
        { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新载入' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('window-all-closed', e => e.preventDefault?.()); // 托盘常驻,不随窗口退出

// before-quit 必须先置 isQuitting:否则窗口 close 的 preventDefault(隐藏到托盘)
// 会取消整个 quit 流程,Cmd-Q / 系统退出 / SIGTERM 全部失效
app.on('before-quit', () => { app.isQuitting = true; stopServer(); });
app.on('quit', () => stopServer());
app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });

// macOS:关窗只是隐藏窗口(见 createWindow 的 close 处理);再点程序坞图标时
// Electron 发 app 的 activate 事件。没有这个监听就点了没反应,这里把窗口调回来。
app.on('activate', () => {
  if (serverPort) showWindow(trayCtx.uiHost, trayCtx.port);
  else if (win && !win.isDestroyed()) { win.show(); win.focus(); }
});

// ── 启动流程 ───────────────────────────────────────────────
// 窗口先行:whenReady 立即建窗显示内联 splash(不依赖服务),
// 服务健康后无缝换载管理界面 —— 不再让用户等完整串行链
// (服务启动 → 健康检查 → 建窗 → 加载页面)才见到窗口。
async function bootstrap() {
  if (!isSmoke) {
    setupMenu();
    createWindow();
    win.loadURL(SPLASH_URL);
  }

  const host = readPreferredHost();       // 跟随 config.json(issue #2)
  const uiHost = uiHostOf(host);          // 窗口/探活连接地址(通配 → 127.0.0.1)
  const port = await pickPort(host);
  serverPort = port;
  trayCtx = { uiHost, port };
  // 更新状态在托盘菜单里展示,先于托盘建好
  const pendingUpdate = updater ? updater.readPending() : null; // 刚做完更新?健康门见下
  startServer(port, host);
  await waitHealthy(uiHost, port);

  if (isSmoke) {
    console.log(`SMOKE-OK port=${port} host=${host} ui=${uiHost} bundle=${serverBundle}`);
    app.exit(0);
    return;
  }

  // 更新后首次启动:/health 已就绪 → 清标记/回滚备份,界面提示已更新。
  // 只有「正在运行的版本 == 目标版本」才算成功(pending 残留而版本没变
  // = 上次更新被回滚/中断,不提示)
  if (pendingUpdate) {
    const to = updater.confirmBootOk();
    if (to && to === app.getVersion()) {
      bootUpdatedTo = to;
      setTimeout(() => { bootUpdatedTo = null; }, 60_000).unref?.();
      broadcastUpdate({ ...updater.state, updatedTo: to });
    }
  }

  createTray(uiHost, port);
  // 窗口可能已被用户关掉(隐藏)甚至销毁,loadURL 前判活
  if (win && !win.isDestroyed()) { appLoaded = true; win.loadURL(`http://${uiHost}:${port}/`); }
}

app.whenReady().then(() => {
  setupWindowControls();
  setupUpdater();
  bootstrap().catch(err => {
    console.error('启动失败:', err);
    if (isSmoke) { console.error('SMOKE-FAIL', err.message); app.exit(1); return; }
    // 更新后的启动失败:回滚到备份的旧版再拉起(尽力而为,见 updater.cjs)
    const pending = updater?.readPending();
    if (pending) {
      const msg = updater.rollbackNow(pending, String(err.message || err));
      stopServer();
      if (msg === null) { app.exit(1); return; } // 回滚助手会拉起旧版
      dialog.showErrorBox('更新后启动失败', `${msg}\n\n原始错误:${err.message}`);
      app.exit(1);
      return;
    }
    dialog.showErrorBox('启动失败', String(err.message || err));
    app.exit(1);
  });
});
