// preload 桥(issue #11):管理界面本身是反代服务的 Web 页,不跑在 Electron 的
// Node 环境里;桌面版专有能力(更新检查/下载/重启更新)经 contextBridge 暴露,
// 浏览器/容器部署下 window.ccpDesktop 不存在,界面自动退化为纯 Web 形态。
const { contextBridge, ipcRenderer } = require('electron');

// 主进程建窗时通过 additionalArguments 注入本次窗口的标题栏风格:
// 'windows' | 'mac'(Windows/非 macOS 自绘)或 'native'(macOS 保留系统原生标题栏)
const CHROME_ARG = '--cflow-window-chrome=';
const chromeArg = process.argv.find(a => a.startsWith(CHROME_ARG));
const windowChrome = chromeArg ? chromeArg.slice(CHROME_ARG.length) : 'native';

contextBridge.exposeInMainWorld('ccpDesktop', {
  isDesktop: true,
  platform: process.platform,
  windowChrome,
  windowMinimize: () => ipcRenderer.send('cflow:window-minimize'),
  windowToggleMaximize: () => ipcRenderer.send('cflow:window-toggle-maximize'),
  windowClose: () => ipcRenderer.send('cflow:window-close'),
  getWindowState: () => ipcRenderer.invoke('cflow:window-state'),
  onWindowState: cb => {
    const listener = (_e, s) => cb(s);
    ipcRenderer.on('cflow:window-state-changed', listener);
    return () => ipcRenderer.removeListener('cflow:window-state-changed', listener);
  },
  restartApp: () => ipcRenderer.invoke('cflow:app-restart'),
  getUpdateState: () => ipcRenderer.invoke('ccp:update-state'),
  checkUpdate: () => ipcRenderer.invoke('ccp:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('ccp:update-download'),
  applyUpdate: () => ipcRenderer.invoke('ccp:update-apply'),
  setAutoUpdate: enabled => ipcRenderer.invoke('ccp:update-set-auto', enabled),
  revealDownload: () => ipcRenderer.invoke('ccp:update-reveal'),
  openReleasePage: () => ipcRenderer.invoke('ccp:update-open-release'),
  onUpdateState: cb => {
    const listener = (_e, s) => cb(s);
    ipcRenderer.on('ccp:update-state-changed', listener);
    return () => ipcRenderer.removeListener('ccp:update-state-changed', listener);
  },
});
